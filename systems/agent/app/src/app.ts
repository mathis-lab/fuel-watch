// Serveur HTTP de l'agent (interne, sans Ingress) : POST /ask répond en SSE, GET /healthz pour
// les sondes. Le seul client prévu est l'API GraphQL de la home, qui porte le rate limit par IP.
import { createServer, type IncomingMessage, type Server } from "node:http";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { runQuestion, type AgentEvent } from "./agent.js";
import { isConfigured, type Config } from "./config.js";
import { openToolbox } from "./mcp.js";
import { createMetrics, type Metrics } from "./metrics.js";
import { noopTracing, type Tracing } from "./tracing.js";
import { createDailyBudget, type DailyBudget } from "./usage.js";

const AskBody = z.object({
  question: z.string().trim().min(1).max(1000),
  /** Échanges précédents de la conversation, texte seul (le client les garde, pas l'agent). */
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(8000) }))
    .max(10)
    .default([]),
});

const MAX_BODY = 64 * 1024;

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new Error("corps trop gros");
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function log(level: "info" | "error", msg: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level, msg, ...fields }));
}

/**
 * Client du SDK Anthropic : l'API Claude, ou Ollama par son API compatible (/v1/messages, qui
 * ignore la clé). Sans clé pour Claude, pas de client : /ask répond 503.
 */
export function createClient(config: Config): Anthropic | undefined {
  if (!isConfigured(config)) return undefined;
  return config.provider === "ollama"
    ? new Anthropic({ apiKey: "ollama", baseURL: config.ollamaBaseUrl, maxRetries: 0 })
    : new Anthropic({ apiKey: config.apiKey, baseURL: config.anthropicBaseUrl ?? null });
}

export type AppDeps = {
  config: Config;
  /** Remplaçable par les tests (faux serveur Claude). */
  client?: Anthropic;
  budget?: DailyBudget;
  tracing?: Tracing;
  metrics?: Metrics;
};

export function buildHttpServer({
  config,
  client,
  budget,
  tracing = noopTracing,
  metrics: givenMetrics,
}: AppDeps): Server {
  const anthropic = client ?? createClient(config);
  const daily = budget ?? createDailyBudget(config.dailyBudgetUsd);
  const metrics = givenMetrics ?? createMetrics(config.dailyBudgetUsd);
  let running = 0;

  return createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    const json = (status: number, body: unknown) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));

    if (path === "/healthz" && req.method === "GET") {
      json(200, {
        status: "ok",
        configured: anthropic !== undefined,
        provider: config.provider,
        model: config.model,
        tracing: tracing.enabled,
      });
      return;
    }
    if (path === "/metrics" && req.method === "GET") {
      metrics.refreshDaily(daily.spent());
      void metrics.registry
        .metrics()
        .then((text) =>
          res.writeHead(200, { "content-type": metrics.registry.contentType }).end(text),
        );
      return;
    }
    if (path !== "/ask") {
      json(404, { error: "not found" });
      return;
    }
    if (req.method !== "POST") {
      json(405, { error: "POST attendu" });
      return;
    }

    void (async () => {
      let body: z.infer<typeof AskBody>;
      try {
        const parsed = AskBody.safeParse(await readJson(req));
        if (!parsed.success) {
          metrics.rejected("invalid");
          json(400, { error: "requête invalide", issues: parsed.error.issues });
          return;
        }
        body = parsed.data;
      } catch {
        metrics.rejected("invalid");
        json(400, { error: "JSON invalide" });
        return;
      }
      if (!anthropic) {
        metrics.rejected("unconfigured");
        json(503, { error: "agent non configuré (clé API Claude absente)" });
        return;
      }
      if (!daily.available()) {
        metrics.rejected("daily_budget");
        json(429, { error: "budget du jour atteint, réessayer demain" });
        return;
      }
      if (running >= config.maxConcurrent) {
        metrics.rejected("concurrency");
        json(429, { error: "trop de questions en cours, réessayer dans un instant" });
        return;
      }

      running += 1;
      metrics.inFlight.inc();
      const started = Date.now();
      const abort = new AbortController();
      res.on("close", () => {
        if (!res.writableFinished) abort.abort();
      });
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      });
      const send = (event: AgentEvent | { type: "error"; message: string }) => {
        if (!res.writableEnded)
          res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      };

      const toolbox = await openToolbox(config.mcpServers, config.mcpTimeoutMs);
      for (const { server } of toolbox.unavailable) metrics.unavailable(server);
      const trace = tracing.question({
        question: body.question,
        historyTurns: body.history.length,
        model: config.model,
      });
      const tools: string[] = [];
      let answer = "";
      try {
        const done = await runQuestion(
          { client: anthropic, config, toolbox, trace },
          body.question,
          body.history,
          (event) => {
            if (event.type === "tool") tools.push(event.name);
            if (event.type === "tool_result") metrics.tool(event.name, event.isError);
            if (event.type === "text") answer += event.delta;
            send(event);
          },
          abort.signal,
        );
        daily.spend(done.costUsd);
        send(done);
        trace.end({
          answer,
          stopReason: done.stopReason,
          steps: done.steps,
          costUsd: done.costUsd,
        });
        metrics.question({
          ...done,
          seconds: (Date.now() - started) / 1000,
          dailySpentUsd: daily.spent(),
        });
        log("info", "question", {
          // Pas le texte de la question : il ira dans les traces (Langfuse), pas dans les logs.
          questionChars: body.question.length,
          historyTurns: body.history.length,
          stopReason: done.stopReason,
          model: done.model,
          steps: done.steps,
          tools,
          usage: done.usage,
          costUsd: Number(done.costUsd.toFixed(5)),
          dailyUsd: Number(daily.spent().toFixed(4)),
          unavailable: toolbox.unavailable,
          ms: Date.now() - started,
        });
      } catch (error) {
        const message =
          error instanceof Anthropic.APIError
            ? `API ${config.provider} : ${error.status ?? "réseau"} ${error.message}`
            : error instanceof Error
              ? error.message
              : String(error);
        log("error", "question en échec", { error: message, ms: Date.now() - started });
        trace.fail(message);
        metrics.failed((Date.now() - started) / 1000);
        // Le LLM local tourne sur un PC qui peut être éteint : le dire plutôt qu'une erreur vague.
        const offline =
          config.provider === "ollama" && error instanceof Anthropic.APIConnectionError;
        send({
          type: "error",
          message: offline
            ? "le modèle local est injoignable (PC éteint ?), réessayer plus tard"
            : "l'agent n'a pas pu répondre, réessayer plus tard",
        });
      } finally {
        running -= 1;
        metrics.inFlight.dec();
        await toolbox.close();
        res.end();
      }
    })();
  });
}
