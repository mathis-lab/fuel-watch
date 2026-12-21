// Agent de bout en bout : vrai serveur HTTP de l'agent, vrai SDK Anthropic et vrai client MCP,
// contre un faux Claude (flux SSE scripté) et un faux serveur MCP (SDK MCP officiel).
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildHttpServer } from "../src/app.js";
import { loadConfig, parseMcpServers, type Config } from "../src/config.js";
import type { Tracing } from "../src/tracing.js";
import { createDailyBudget } from "../src/usage.js";

// ---------- fausse trace Langfuse : journal des observations ----------
const traced: string[] = [];
const fakeTracing: Tracing = {
  enabled: true,
  question: ({ question }) => {
    traced.push(`question ${question}`);
    return {
      step: (index, model) => ({
        firstToken: () => traced.push(`step ${index} first token`),
        end: (_message, usage, cost) =>
          traced.push(`step ${index} ${model} in=${usage.inputTokens} cost=${cost.toFixed(4)}`),
        fail: (error) => traced.push(`step ${index} fail ${error}`),
      }),
      tool: (name) => ({ end: (_output, isError) => traced.push(`tool ${name} error=${isError}`) }),
      end: ({ answer, stopReason }) => traced.push(`end ${stopReason} ${answer.length}`),
      fail: (error) => traced.push(`fail ${error}`),
    };
  },
  shutdown: async () => {},
};

// ---------- faux serveur MCP : un outil de prix, un outil en erreur ----------
const toolCalls: Record<string, unknown>[] = [];

function fakeMcp(): McpServer {
  const server = new McpServer(
    { name: "fuel-test", version: "1.0.0" },
    { instructions: "Prix en euros par litre." },
  );
  server.registerTool(
    "prix_median",
    {
      description: "Prix médian national d'un carburant.",
      inputSchema: z.object({ carburant: z.string() }),
    },
    ({ carburant }) => {
      toolCalls.push({ carburant });
      return { content: [{ type: "text", text: JSON.stringify({ carburant, median: 1.659 }) }] };
    },
  );
  server.registerTool(
    "en_panne",
    { description: "Toujours en erreur.", inputSchema: z.object({}) },
    () => ({ isError: true, content: [{ type: "text", text: "base injoignable" }] }),
  );
  return server;
}

// ---------- faux Claude : réponses scriptées, en SSE comme l'API ----------
type Block =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };
type Scripted = { blocks: Block[]; stop: string; usage?: { input: number; output: number } };

const requests: Record<string, unknown>[] = [];
let script: Scripted[] = [];

function sse(type: string, data: Record<string, unknown>) {
  return `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
}

function streamOf({ blocks, stop, usage }: Scripted): string {
  let out = sse("message_start", {
    message: {
      id: `msg_${requests.length}`,
      type: "message",
      role: "assistant",
      model: "claude-opus-5-5",
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: {
        input_tokens: usage?.input ?? 1000,
        output_tokens: 1,
        cache_read_input_tokens: 500,
        cache_creation_input_tokens: 0,
      },
    },
  });
  blocks.forEach((block, index) => {
    if (block.type === "text") {
      out += sse("content_block_start", { index, content_block: { type: "text", text: "" } });
      for (const part of block.text.match(/.{1,8}/gs) ?? []) {
        out += sse("content_block_delta", { index, delta: { type: "text_delta", text: part } });
      }
    } else {
      out += sse("content_block_start", {
        index,
        content_block: { type: "tool_use", id: block.id, name: block.name, input: {} },
      });
      out += sse("content_block_delta", {
        index,
        delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) },
      });
    }
    out += sse("content_block_stop", { index });
  });
  out += sse("message_delta", {
    delta: { stop_reason: stop, stop_sequence: null },
    usage: { output_tokens: usage?.output ?? 100 },
  });
  out += sse("message_stop", {});
  return out;
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
}

const paths: string[] = [];
const fakeClaude = createServer((req, res) => {
  void body(req).then((json) => {
    requests.push(json);
    paths.push(req.url ?? "");
    const next = script.shift();
    if (!next) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(
        JSON.stringify({ type: "error", error: { type: "api_error", message: "fin du script" } }),
      );
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(streamOf(next));
  });
});

// ---------- l'agent sous test ----------
let mcpHttp: Server;
let agent: Server;
let agentUrl: string;
let config: Config;
let claudeUrl: string;

const listen = (server: Server) =>
  new Promise<string>((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`),
    ),
  );

type Event = { event: string; data: Record<string, unknown> };

async function ask(payload: unknown): Promise<{ status: number; events: Event[]; json?: unknown }> {
  const response = await fetch(`${agentUrl}/ask`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await response.text();
  if (!response.headers.get("content-type")?.startsWith("text/event-stream")) {
    return { status: response.status, events: [], json: JSON.parse(text) };
  }
  const events = text
    .split("\n\n")
    .filter(Boolean)
    .map((chunk) => {
      const event = /^event: (.*)$/m.exec(chunk)?.[1] ?? "";
      const data = JSON.parse(/^data: (.*)$/m.exec(chunk)?.[1] ?? "{}") as Record<string, unknown>;
      return { event, data };
    });
  return { status: response.status, events };
}

const answer = (events: Event[]) =>
  events
    .filter((e) => e.event === "text")
    .map((e) => e.data.delta)
    .join("");

beforeAll(async () => {
  mcpHttp = createServer(toNodeHandler(createMcpHandler(() => fakeMcp(), { legacy: "stateless" })));
  const mcpUrl = await listen(mcpHttp);
  claudeUrl = await listen(fakeClaude);
  config = {
    ...loadConfig({ AGENT_PROVIDER: "anthropic" }),
    apiKey: "sk-test",
    anthropicBaseUrl: claudeUrl,
    mcpServers: [
      { name: "fuel", url: `${mcpUrl}/mcp` },
      { name: "absent", url: "http://127.0.0.1:9/mcp" },
    ],
    mcpTimeoutMs: 2000,
    maxSteps: 3,
  };
  agent = buildHttpServer({ config, tracing: fakeTracing });
  agentUrl = await listen(agent);
});

afterAll(async () => {
  for (const server of [agent, mcpHttp, fakeClaude]) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

beforeEach(() => {
  requests.length = 0;
  paths.length = 0;
  toolCalls.length = 0;
  traced.length = 0;
  script = [];
});

describe("agent", () => {
  it("répond à la sonde", async () => {
    const response = await fetch(`${agentUrl}/healthz`);
    expect(await response.json()).toEqual({
      status: "ok",
      configured: true,
      model: "claude-opus-5-5",
      provider: "anthropic",
      tracing: true,
    });
  });

  it("trace chaque étape et chaque outil, et compte dans /metrics", async () => {
    script = [
      {
        blocks: [
          { type: "text", text: "Je regarde. " },
          { type: "tool_use", id: "toolu_1", name: "prix_median", input: { carburant: "GAZOLE" } },
        ],
        stop: "tool_use",
      },
      { blocks: [{ type: "text", text: "1,659 €/L." }], stop: "end_turn" },
    ];
    await ask({ question: "Prix du gazole ?" });
    expect(traced).toEqual([
      "question Prix du gazole ?",
      "step 1 first token",
      "step 1 claude-opus-5-5 in=1000 cost=0.0061",
      "tool prix_median error=false",
      "step 2 first token",
      "step 2 claude-opus-5-5 in=1000 cost=0.0061",
      "end end_turn 22",
    ]);

    const metrics = await (await fetch(`${agentUrl}/metrics`)).text();
    expect(metrics).toMatch(/^agent_questions_total\{stop_reason="end_turn"\} [1-9]/m);
    expect(metrics).toMatch(/^agent_tool_calls_total\{tool="prix_median",outcome="ok"\} [1-9]/m);
    expect(metrics).toMatch(/^agent_tokens_total\{model="claude-opus-5-5",type="input"\} [1-9]/m);
    expect(metrics).toMatch(/^agent_cost_usd_total\{model="claude-opus-5-5"\} 0\.0/m);
    expect(metrics).toMatch(/^agent_mcp_unavailable_total\{server="absent"\} [1-9]/m);
    expect(metrics).toMatch(/^agent_daily_budget_usd 5$/m);
  });

  it("appelle l'outil MCP demandé par Claude puis streame la réponse", async () => {
    script = [
      {
        blocks: [
          { type: "text", text: "Je regarde. " },
          { type: "tool_use", id: "toolu_1", name: "prix_median", input: { carburant: "GAZOLE" } },
        ],
        stop: "tool_use",
      },
      {
        blocks: [{ type: "text", text: "Le gazole est à 1,659 €/L en médiane." }],
        stop: "end_turn",
      },
    ];
    const { status, events } = await ask({ question: "Prix du gazole ?" });
    expect(status).toBe(200);

    expect(toolCalls).toEqual([{ carburant: "GAZOLE" }]);
    expect(answer(events)).toBe("Je regarde. Le gazole est à 1,659 €/L en médiane.");
    const types = events.map((e) => e.event);
    expect(types).toEqual(expect.arrayContaining(["warning", "tool", "tool_result", "done"]));
    expect(types.indexOf("tool")).toBeLessThan(types.indexOf("tool_result"));
    expect(events.find((e) => e.event === "tool_result")?.data).toMatchObject({
      name: "prix_median",
      isError: false,
      content: expect.stringContaining("1.659"),
    });

    const done = events.at(-1)!;
    expect(done.event).toBe("done");
    expect(done.data).toMatchObject({
      stopReason: "end_turn",
      steps: 2,
      usage: { inputTokens: 2000, outputTokens: 200, cacheReadTokens: 1000, cacheWriteTokens: 0 },
    });
    // 2000 × 4 + 200 × 20 + 1000 × 0,2 = 12 200 $ par million de tokens
    expect(done.data.costUsd).toBeCloseTo(0.0122, 6);

    // Requête envoyée à Claude : consignes en cache (+ notes des serveurs), repli, outils MCP,
    // date du jour dans la question, résultat de l'outil renvoyé à la 2e étape.
    const first = requests[0]!;
    expect(first.model).toBe("claude-opus-5-5");
    expect(first.fallbacks).toBe("default");
    expect(first.output_config).toEqual({ effort: "medium" });
    const system = first.system as { text: string; cache_control: unknown }[];
    expect(system[0]!.cache_control).toEqual({ type: "ephemeral" });
    expect(system[0]!.text).toContain("Prix en euros par litre.");
    expect((first.tools as { name: string }[]).map((t) => t.name).sort()).toEqual([
      "en_panne",
      "prix_median",
    ]);
    const messages = first.messages as { role: string; content: string }[];
    expect(messages[0]!.content).toMatch(/^\(Nous sommes le .*\)\n\nPrix du gazole \?$/);
    expect(JSON.stringify(requests[1]!.messages)).toContain('"tool_use_id":"toolu_1"');
  });

  it("signale une erreur d'outil sans arrêter la boucle", async () => {
    script = [
      {
        blocks: [{ type: "tool_use", id: "toolu_2", name: "en_panne", input: {} }],
        stop: "tool_use",
      },
      { blocks: [{ type: "text", text: "Données indisponibles." }], stop: "end_turn" },
    ];
    const { events } = await ask({ question: "Et le SP98 ?" });
    expect(events.find((e) => e.event === "tool_result")?.data).toMatchObject({
      isError: true,
      content: expect.stringContaining("base injoignable"),
    });
    expect(JSON.stringify(requests[1]!.messages)).toContain('"is_error":true');
    expect(events.at(-1)!.data.stopReason).toBe("end_turn");
  });

  it("s'arrête au plafond d'étapes", async () => {
    const loop: Scripted = {
      blocks: [
        { type: "tool_use", id: "toolu_x", name: "prix_median", input: { carburant: "E10" } },
      ],
      stop: "tool_use",
    };
    script = [loop, loop, loop, loop];
    const { events } = await ask({ question: "Boucle ?" });
    expect(requests).toHaveLength(3);
    expect(events.at(-1)!.data).toMatchObject({ stopReason: "max_steps", steps: 3 });
  });

  it("s'arrête au budget de la question", async () => {
    // 100 000 tokens d'entrée à 4 $ le million = 0,40 $ ; deux étapes dépassent 0,50 $.
    const big: Scripted = {
      blocks: [
        { type: "tool_use", id: "toolu_b", name: "prix_median", input: { carburant: "E85" } },
      ],
      stop: "tool_use",
      usage: { input: 100_000, output: 10 },
    };
    script = [big, big, big];
    const { events } = await ask({ question: "Gros contexte ?" });
    expect(requests).toHaveLength(2);
    expect(events.at(-1)!.data.stopReason).toBe("question_budget");
  });

  it("garde l'historique de la conversation", async () => {
    script = [{ blocks: [{ type: "text", text: "Oui." }], stop: "end_turn" }];
    await ask({
      question: "Et en Bretagne ?",
      history: [
        { role: "user", text: "Prix du gazole ?" },
        { role: "assistant", text: "1,659 €/L." },
      ],
    });
    const messages = requests[0]!.messages as { role: string; content: string }[];
    expect(messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(messages[1]!.content).toBe("1,659 €/L.");
  });

  it("refuse une requête invalide", async () => {
    expect((await ask({ question: "" })).status).toBe(400);
    expect((await ask({ question: "x".repeat(1001) })).status).toBe(400);
    expect((await ask({ question: "ok", history: [{ role: "system", text: "x" }] })).status).toBe(
      400,
    );
    expect(requests).toHaveLength(0);
  });

  it("répond une erreur propre si l'API Claude échoue", async () => {
    script = [];
    const { events } = await ask({ question: "Panne ?" });
    expect(events.at(-1)).toMatchObject({ event: "error" });
  });
});

describe("Ollama (LLM local, API compatible Anthropic)", () => {
  const ollama = (): Config => ({
    ...config,
    ...loadConfig({}),
    apiKey: undefined,
    ollamaBaseUrl: claudeUrl,
    mcpServers: config.mcpServers,
    mcpTimeoutMs: config.mcpTimeoutMs,
    maxSteps: config.maxSteps,
  });

  it("est le fournisseur par défaut, sans clé, gratuit", () => {
    const local = loadConfig({});
    expect(local.provider).toBe("ollama");
    expect(local.model).toBe("portfolio-agent");
    expect(local.ollamaThinking).toBe(true);
    expect(loadConfig({ OLLAMA_THINKING: "false" }).ollamaThinking).toBe(false);
    expect(local.ollamaBaseUrl).toBe("http://ollama-pc-http.ollama.svc.cluster.local:11434");
    expect(local.prices).toEqual({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  });

  it("répond par /v1/messages sans les options propres à l'API Claude", async () => {
    const server = buildHttpServer({ config: ollama() });
    const url = await listen(server);
    script = [
      {
        blocks: [
          { type: "tool_use", id: "toolu_1", name: "prix_median", input: { carburant: "GAZOLE" } },
        ],
        stop: "tool_use",
      },
      { blocks: [{ type: "text", text: "1,659 €/L." }], stop: "end_turn" },
    ];
    const response = await fetch(`${url}/ask`, {
      method: "POST",
      body: JSON.stringify({ question: "Prix du gazole ?" }),
    });
    const text = await response.text();
    const deltas = [...text.matchAll(/"delta":"([^"]*)"/g)].map((m) => m[1]).join("");
    expect(deltas).toBe("1,659 €/L.");
    expect(text).toContain('"costUsd":0');
    expect(paths[0]).toMatch(/^\/v1\/messages/);
    const first = requests[0]!;
    expect(first.model).toBe("portfolio-agent");
    expect(first).not.toHaveProperty("fallbacks");
    expect(first).not.toHaveProperty("output_config");
    expect(first.thinking).toEqual({ type: "enabled", budget_tokens: 2048 });
    expect(first).not.toHaveProperty("thread");
    // Le résultat de l'outil part avec la question et l'appel : Ollama n'a pas de fil côté serveur.
    expect(requests[1]!.messages).toHaveLength(3);
    expect(toolCalls).toEqual([{ carburant: "GAZOLE" }]);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  async function askOllama(question: string) {
    const server = buildHttpServer({ config: ollama() });
    const url = await listen(server);
    const response = await fetch(`${url}/ask`, {
      method: "POST",
      body: JSON.stringify({ question }),
    });
    const text = await response.text();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const deltas = [...text.matchAll(/"delta":"([^"]*)"/g)].map((m) => m[1]).join("");
    return { text, deltas };
  }

  it("ne montre pas un chiffre donné sans outil et relance le modèle", async () => {
    script = [
      { blocks: [{ type: "text", text: "Le gazole est à 1,537 €/L." }], stop: "end_turn" },
      {
        blocks: [
          { type: "tool_use", id: "toolu_1", name: "prix_median", input: { carburant: "GAZOLE" } },
        ],
        stop: "tool_use",
      },
      { blocks: [{ type: "text", text: "1,659 €/L." }], stop: "end_turn" },
    ];
    const { text, deltas } = await askOllama("Prix du gazole ?");
    expect(deltas).toBe("1,659 €/L.");
    expect(text).toContain('"stopReason":"end_turn"');
    const retry = requests[1]!.messages as { role: string; content: unknown }[];
    // Historique complet à chaque étape : Ollama ne garde pas de fil côté serveur.
    expect(requests[1]).not.toHaveProperty("thread");
    expect(retry).toHaveLength(3);
    expect(retry.at(-2)).toMatchObject({ role: "assistant" });
    expect(retry.at(-1)).toMatchObject({ role: "user" });
    expect(JSON.stringify(retry.at(-1))).toContain("pas du visiteur");
    expect(toolCalls).toEqual([{ carburant: "GAZOLE" }]);
  });

  it("ajoute à la question la note qui demande les outils", async () => {
    script = [{ blocks: [{ type: "text", text: "Bonjour." }], stop: "end_turn" }];
    await askOllama("Prix du gazole ?");
    const [question] = requests[0]!.messages as { content: string }[];
    expect(question!.content).toMatch(/Prix du gazole \?\n\n\(Note de l'application/);
  });

  it("refait un essai depuis la question si le rappel n'a pas suffi", async () => {
    script = [
      { blocks: [{ type: "text", text: "1,537 €/L." }], stop: "end_turn" },
      { blocks: [{ type: "text", text: "Pardon : 1,537 €/L." }], stop: "end_turn" },
      {
        blocks: [
          { type: "tool_use", id: "toolu_1", name: "prix_median", input: { carburant: "GAZOLE" } },
        ],
        stop: "tool_use",
      },
      { blocks: [{ type: "text", text: "1,659 €/L." }], stop: "end_turn" },
    ];
    const { text, deltas } = await askOllama("Prix du gazole ?");
    expect(deltas).toBe("1,659 €/L.");
    expect(text).toContain('"stopReason":"end_turn"');
    // Nouvel essai : la question seule, sans la réponse inventée ni le rappel.
    expect(requests[2]!.messages).toEqual(requests[0]!.messages);
    expect(requests[3]!.messages).toHaveLength(3);
  });

  it("jette les chiffres écrits avant le premier appel d'outil", async () => {
    script = [
      {
        blocks: [
          { type: "text", text: "Environ 1,58 €/L, je vérifie." },
          { type: "tool_use", id: "toolu_1", name: "prix_median", input: { carburant: "GAZOLE" } },
        ],
        stop: "tool_use",
      },
      { blocks: [{ type: "text", text: "1,659 €/L." }], stop: "end_turn" },
    ];
    const { deltas } = await askOllama("Prix du gazole ?");
    expect(deltas).toBe("1,659 €/L.");
    expect(requests).toHaveLength(2);
  });

  it("répond un message d'échec si le modèle chiffre encore sans outil", async () => {
    script = [
      { blocks: [{ type: "text", text: "1,537 €/L." }], stop: "end_turn" },
      { blocks: [{ type: "text", text: "Toujours 1,537 €/L." }], stop: "end_turn" },
      { blocks: [{ type: "text", text: "Encore 1,537 €/L." }], stop: "end_turn" },
    ];
    const { text, deltas } = await askOllama("Prix du gazole ?");
    expect(deltas).not.toContain("1,537");
    expect(deltas).toContain("pas pu vérifier");
    expect(text).toContain('"stopReason":"ungrounded"');
    expect(requests).toHaveLength(3);
  });

  it("laisse passer une réponse sans chiffre ni outil", async () => {
    script = [
      {
        blocks: [{ type: "text", text: "Je ne parle que de Legidata et de Fuel Watch." }],
        stop: "end_turn",
      },
    ];
    const { deltas } = await askOllama("Quel temps fait-il ?");
    expect(deltas).toBe("Je ne parle que de Legidata et de Fuel Watch.");
    expect(requests).toHaveLength(1);
  });

  it("dit que le PC est éteint quand Ollama est injoignable", async () => {
    const server = buildHttpServer({
      config: { ...ollama(), ollamaBaseUrl: "http://127.0.0.1:9" },
    });
    const url = await listen(server);
    const response = await fetch(`${url}/ask`, {
      method: "POST",
      body: JSON.stringify({ question: "Bonjour" }),
    });
    expect(await response.text()).toContain("PC éteint");
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
});

describe("garde-fous", () => {
  it("503 sans clé API", async () => {
    const server = buildHttpServer({ config: { ...config, apiKey: undefined } });
    const url = await listen(server);
    const response = await fetch(`${url}/ask`, {
      method: "POST",
      body: JSON.stringify({ question: "Bonjour" }),
    });
    expect(response.status).toBe(503);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("429 une fois le budget du jour dépensé", async () => {
    const budget = createDailyBudget(1);
    budget.spend(1);
    const server = buildHttpServer({ config, budget });
    const url = await listen(server);
    const response = await fetch(`${url}/ask`, {
      method: "POST",
      body: JSON.stringify({ question: "Bonjour" }),
    });
    expect(response.status).toBe(429);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("le budget du jour repart à zéro le lendemain", () => {
    let now = new Date("2026-10-27T23:00:00Z");
    const budget = createDailyBudget(1, () => now);
    budget.spend(2);
    expect(budget.available()).toBe(false);
    now = new Date("2026-10-28T00:01:00Z");
    expect(budget.available()).toBe(true);
  });

  it("lit la liste des serveurs MCP", () => {
    expect(parseMcpServers("fuel=http://mcp-fuel:8000/mcp, legidata=http://l:8000/mcp")).toEqual([
      { name: "fuel", url: "http://mcp-fuel:8000/mcp" },
      { name: "legidata", url: "http://l:8000/mcp" },
    ]);
    expect(() => parseMcpServers("http://sans-nom")).toThrow();
  });
});
