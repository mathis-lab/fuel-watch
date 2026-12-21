// Chat de la home : le service agent est remplacé par un faux serveur HTTP local qui répond à
// /healthz et streame sur /ask des événements SSE au format de systems/agent/app/src/agent.ts.
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRateLimiter } from "../src/agent/rate-limit.js";
import { visitor } from "../src/agent/resolvers.js";
import { buildApp } from "../src/app.js";
import type { Config } from "../src/config.js";

const config = (agentUrl: string | undefined, chatLimit = 10): Config => ({
  host: "127.0.0.1",
  port: 0,
  staticDir: undefined,
  legidataUrl: undefined,
  legidataApiUrl: undefined,
  agentUrl,
  chatLimit,
  chatWindowMs: 600_000,
  fuelDb: undefined,
});

const ASK = `subscription Ask($question: String!, $history: [ChatTurnInput!]) {
  ask(question: $question, history: $history) {
    __typename
    ... on AgentText { delta }
    ... on AgentToolCall { id name input }
    ... on AgentToolResult { id name isError content }
    ... on AgentWarning { message }
    ... on AgentDone { stopReason model steps inputTokens outputTokens costUsd }
    ... on AgentError { message retryable }
  }
}`;

/** Lance la subscription en SSE (protocole de Yoga) et rend la liste des événements reçus. */
async function ask(
  c: Config,
  variables: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<Record<string, unknown>[]> {
  const app = buildApp(c);
  const res = await app.inject({
    method: "POST",
    url: "/graphql",
    headers: { accept: "text/event-stream", ...headers },
    payload: { query: ASK, variables },
  });
  await app.close();
  expect(res.statusCode).toBe(200);
  return res.body
    .split("\n\n")
    .map((block) => /^event: next\ndata: (.*)$/m.exec(block)?.[1])
    .filter((data): data is string => data !== undefined)
    .map((data) => (JSON.parse(data) as { data: { ask: Record<string, unknown> } }).data.ask);
}

const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

describe("chat de la home", () => {
  let server: Server;
  let baseUrl: string;
  let requests: { question: string; history: unknown }[];
  let reply: (res: ServerResponse) => void;

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/healthz") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ status: "ok", configured: true, model: "claude-opus-5-5" }));
        return;
      }
      let body = "";
      req.on("data", (chunk: Buffer) => (body += chunk.toString()));
      req.on("end", () => {
        requests.push(JSON.parse(body) as { question: string; history: unknown });
        reply(res);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
  beforeEach(() => {
    requests = [];
    reply = (res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(sse("tool", { id: "t1", name: "prix_median", input: { carburant: "gazole" } }));
      res.write(
        sse("tool_result", { id: "t1", name: "prix_median", isError: false, content: "1,72" }),
      );
      res.write(sse("text", { delta: "Le gazole " }));
      res.write(sse("text", { delta: "est à 1,72 €." }));
      res.end(
        sse("done", {
          stopReason: "end_turn",
          model: "claude-opus-5-5",
          steps: 2,
          usage: { inputTokens: 1200, outputTokens: 80, cacheReadTokens: 0, cacheWriteTokens: 0 },
          costUsd: 0.0064,
        }),
      );
    };
  });

  it("dit si le chat est ouvert", async () => {
    const app = buildApp(config(baseUrl));
    const res = await app.inject({
      method: "POST",
      url: "/graphql",
      payload: { query: "{ agent { available model } }" },
    });
    await app.close();
    expect(res.json()).toEqual({
      data: { agent: { available: true, model: "claude-opus-5-5" } },
    });
  });

  it("vaut null sans adresse d'agent", async () => {
    const app = buildApp(config(undefined));
    const res = await app.inject({
      method: "POST",
      url: "/graphql",
      payload: { query: "{ agent { available } }" },
    });
    await app.close();
    expect(res.json()).toEqual({ data: { agent: null } });
  });

  it("traduit le flux de l'agent en événements GraphQL", async () => {
    const events = await ask(config(baseUrl), {
      question: "Prix du gazole ?",
      history: [
        { role: "USER", text: "Bonjour" },
        { role: "ASSISTANT", text: "Bonjour !" },
      ],
    });
    expect(requests).toEqual([
      {
        question: "Prix du gazole ?",
        history: [
          { role: "user", text: "Bonjour" },
          { role: "assistant", text: "Bonjour !" },
        ],
      },
    ]);
    expect(events).toEqual([
      {
        __typename: "AgentToolCall",
        id: "t1",
        name: "prix_median",
        input: '{"carburant":"gazole"}',
      },
      {
        __typename: "AgentToolResult",
        id: "t1",
        name: "prix_median",
        isError: false,
        content: "1,72",
      },
      { __typename: "AgentText", delta: "Le gazole " },
      { __typename: "AgentText", delta: "est à 1,72 €." },
      {
        __typename: "AgentDone",
        stopReason: "END_TURN",
        model: "claude-opus-5-5",
        steps: 2,
        inputTokens: 1200,
        outputTokens: 80,
        costUsd: 0.0064,
      },
    ]);
  });

  it("relaie un refus de l'agent (budget du jour) en erreur réessayable", async () => {
    reply = (res) => {
      res.writeHead(429, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "budget du jour atteint" }));
    };
    const events = await ask(config(baseUrl), { question: "Prix ?" });
    expect(events).toEqual([
      { __typename: "AgentError", message: "budget du jour atteint", retryable: true },
    ]);
  });

  it("répond une erreur sans appeler d'agent quand le chat n'est pas branché", async () => {
    const events = await ask(config(undefined), { question: "Prix ?" });
    expect(events).toEqual([
      { __typename: "AgentError", message: "chat non branché", retryable: false },
    ]);
  });

  it("limite le nombre de questions par visiteur", async () => {
    // Même app pour les trois questions : la limite est en mémoire, par instance.
    const app = buildApp(config(baseUrl, 2));
    const asks = async (ip: string) => {
      const res = await app.inject({
        method: "POST",
        url: "/graphql",
        headers: { accept: "text/event-stream", "x-forwarded-for": `6.6.6.6, ${ip}` },
        payload: { query: ASK, variables: { question: "Prix ?" } },
      });
      return res.body;
    };
    expect(await asks("10.0.0.1")).toContain("AgentDone");
    expect(await asks("10.0.0.1")).toContain("AgentDone");
    expect(await asks("10.0.0.1")).toContain("trop de questions");
    expect(await asks("10.0.0.2")).toContain("AgentDone");
    await app.close();
    expect(requests).toHaveLength(3);
  });

  it("refuse une question vide ou trop longue", async () => {
    // Ces bornes sont aussi celles de l'agent ; la home refuse avant d'appeler.
    const app = buildApp(config(baseUrl));
    const res = await app.inject({
      method: "POST",
      url: "/graphql",
      headers: { accept: "text/event-stream" },
      payload: { query: ASK, variables: { question: "x".repeat(1001) } },
    });
    await app.close();
    expect(res.body).toContain("AgentError");
    expect(requests).toHaveLength(0);
  });
});

describe("limite de débit", () => {
  it("glisse avec le temps", () => {
    let t = 0;
    const limiter = createRateLimiter(2, 1000, () => t);
    expect(limiter.take("a")).toBe(true);
    t = 500;
    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("a")).toBe(false);
    t = 1001;
    expect(limiter.take("a")).toBe(true);
  });

  it("prend le dernier saut de X-Forwarded-For, posé par le proxy", () => {
    expect(visitor({ "x-forwarded-for": "1.2.3.4, 100.64.0.7" }, "10.0.0.9")).toBe("100.64.0.7");
    expect(visitor({}, "10.0.0.9")).toBe("10.0.0.9");
  });
});
