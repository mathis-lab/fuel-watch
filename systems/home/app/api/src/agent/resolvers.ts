// Resolvers de l'agent : statut (Query.agent) et question en streaming (Subscription.ask).
import type { ChatRole, Resolvers } from "../__generated__/resolvers-types.js";
import type { AgentEventPayload, ChatTurn } from "./client.js";

const roles: Record<ChatRole, ChatTurn["role"]> = { USER: "user", ASSISTANT: "assistant" };

/**
 * Adresse du visiteur : DERNIER saut de X-Forwarded-For, celui qu'ajoute le proxy de l'Ingress
 * (les premiers viennent du client et se falsifient), sinon la socket.
 */
export function visitor(
  headers: Record<string, string | string[] | undefined>,
  ip: string,
): string {
  const forwarded = headers["x-forwarded-for"];
  const value = Array.isArray(forwarded) ? forwarded.join(",") : forwarded;
  const last = value?.split(",").at(-1)?.trim();
  return last || ip;
}

/** Bornes de l'agent (systems/agent/app/src/app.ts) : vérifiées ici avant de compter la question. */
const MAX_QUESTION = 1000;
const MAX_HISTORY = 10;
const MAX_TURN = 8000;

export const Subscription: Resolvers["Subscription"] = {
  ask: {
    subscribe: async function* (_parent, { question, history }, { agent, chatLimit, req }) {
      if (!agent) {
        yield { __typename: "AgentError", message: "chat non branché", retryable: false };
        return;
      }
      const turns = history ?? [];
      if (
        question.trim().length === 0 ||
        question.length > MAX_QUESTION ||
        turns.length > MAX_HISTORY ||
        turns.some((t) => t.text.length > MAX_TURN)
      ) {
        yield {
          __typename: "AgentError",
          message: `question vide ou trop longue (${MAX_QUESTION} caractères au plus)`,
          retryable: false,
        };
        return;
      }
      if (!chatLimit.take(visitor(req.headers, req.ip))) {
        yield {
          __typename: "AgentError",
          message: "trop de questions d'affilée, réessayer dans quelques minutes",
          retryable: true,
        };
        return;
      }
      // Le client parti (onglet fermé), la requête vers l'agent est annulée avec lui.
      const abort = new AbortController();
      req.raw.once("close", () => abort.abort());
      yield* agent.ask(
        question,
        turns.map((t) => ({ role: roles[t.role], text: t.text })),
        abort.signal,
      );
    },
    resolve: (payload: AgentEventPayload) => payload,
  },
};

export const AgentEvent: Resolvers["AgentEvent"] = {
  __resolveType: (event) => event.__typename ?? null,
};
