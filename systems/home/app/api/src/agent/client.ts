// Client du service agent (systems/agent) : GET /healthz pour savoir si le chat est ouvert,
// POST /ask dont la réponse SSE est traduite en événements du schéma (union AgentEvent).
import type { AgentStopReason } from "../__generated__/resolvers-types.js";

export type AgentClientConfig = {
  /** Racine du service, sans `/` final : `http://agent:8000`. */
  baseUrl: string;
  fetch?: typeof fetch;
};

export type ChatTurn = { role: "user" | "assistant"; text: string };

/** Événements de la subscription `ask`, avec leur type GraphQL. */
export type AgentEventPayload =
  | { __typename: "AgentText"; delta: string }
  | { __typename: "AgentToolCall"; id: string; name: string; input: string }
  | { __typename: "AgentToolResult"; id: string; name: string; isError: boolean; content: string }
  | { __typename: "AgentWarning"; message: string }
  | {
      __typename: "AgentDone";
      stopReason: AgentStopReason;
      model: string;
      steps: number;
      inputTokens: number;
      outputTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
      costUsd: number;
    }
  | { __typename: "AgentError"; message: string; retryable: boolean };

export type AgentStatus = { available: boolean; model: string | null };

export type AgentClient = {
  status(): Promise<AgentStatus>;
  ask(
    question: string,
    history: ChatTurn[],
    signal: AbortSignal,
  ): AsyncGenerator<AgentEventPayload>;
};

type Raw = Record<string, unknown>;

/** Valeurs de l'enum AgentStopReason, en minuscules comme l'agent les envoie. */
const STOP_REASONS = new Set([
  "end_turn",
  "max_steps",
  "question_budget",
  "max_tokens",
  "refusal",
  "aborted",
  "other",
]);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" ? v : 0);

/** Un événement SSE de l'agent (systems/agent/app/src/agent.ts) → un événement du schéma. */
export function toPayload(event: string, data: Raw): AgentEventPayload | null {
  switch (event) {
    case "text":
      return { __typename: "AgentText", delta: str(data.delta) };
    case "tool":
      return {
        __typename: "AgentToolCall",
        id: str(data.id),
        name: str(data.name),
        input: JSON.stringify(data.input ?? {}),
      };
    case "tool_result":
      return {
        __typename: "AgentToolResult",
        id: str(data.id),
        name: str(data.name),
        isError: data.isError === true,
        content: str(data.content),
      };
    case "warning":
      return { __typename: "AgentWarning", message: str(data.message) };
    case "done": {
      const usage = (data.usage ?? {}) as Raw;
      return {
        __typename: "AgentDone",
        stopReason: STOP_REASONS.has(str(data.stopReason))
          ? (str(data.stopReason).toUpperCase() as AgentStopReason)
          : "OTHER",
        model: str(data.model),
        steps: num(data.steps),
        inputTokens: num(usage.inputTokens),
        outputTokens: num(usage.outputTokens),
        cacheReadTokens: num(usage.cacheReadTokens),
        cacheWriteTokens: num(usage.cacheWriteTokens),
        costUsd: num(data.costUsd),
      };
    }
    case "error":
      return { __typename: "AgentError", message: str(data.message), retryable: true };
    default:
      return null;
  }
}

/** Découpe un flux SSE en événements `{ event, data }` (une ligne `data:` par événement). */
async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<[string, Raw]> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let end: number;
    while ((end = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (event && data) yield [event, JSON.parse(data) as Raw];
    }
  }
}

export function createAgentClient(config: AgentClientConfig): AgentClient {
  const doFetch = config.fetch ?? fetch;

  return {
    async status() {
      try {
        const res = await doFetch(`${config.baseUrl}/healthz`, {
          signal: AbortSignal.timeout(3000),
        });
        if (!res.ok) return { available: false, model: null };
        const body = (await res.json()) as { configured?: boolean; model?: string };
        return { available: body.configured === true, model: body.model ?? null };
      } catch {
        return { available: false, model: null };
      }
    },

    async *ask(question, history, signal) {
      let res: Response;
      try {
        res = await doFetch(`${config.baseUrl}/ask`, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "text/event-stream" },
          body: JSON.stringify({ question, history }),
          signal,
        });
      } catch {
        if (signal.aborted) return;
        yield { __typename: "AgentError", message: "l'agent ne répond pas", retryable: true };
        return;
      }
      if (!res.ok || !res.body) {
        // 400 (question refusée), 429 (budget du jour, trop de questions), 503 (pas de clé).
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        yield {
          __typename: "AgentError",
          message: body.error ?? `agent : HTTP ${res.status}`,
          retryable: res.status === 429 || res.status >= 500,
        };
        return;
      }
      try {
        for await (const [event, data] of readSse(res.body)) {
          const payload = toPayload(event, data);
          if (payload) yield payload;
        }
      } catch {
        if (!signal.aborted) {
          yield { __typename: "AgentError", message: "réponse de l'agent coupée", retryable: true };
        }
      }
    },
  };
}
