// État du chat : les événements de la subscription `ask` repliés en messages affichables.
import type { AskSubscription } from "@/gql/graphql";
import { formatCount } from "./format";

export type AskEvent = AskSubscription["ask"];

export type ToolCall = {
  id: string;
  name: string;
  input: string;
  result?: string;
  isError?: boolean;
};

export type ChatMessage =
  | { role: "user"; text: string }
  | {
      role: "assistant";
      text: string;
      tools: ToolCall[];
      warnings: string[];
      /** Fin de la réponse : raison d'arrêt et tokens, absente tant que l'agent écrit. */
      done?: Extract<AskEvent, { __typename: "AgentDone" }>;
      error?: string;
    };

export type AssistantMessage = Extract<ChatMessage, { role: "assistant" }>;

export const emptyAnswer = (): AssistantMessage => ({
  role: "assistant",
  text: "",
  tools: [],
  warnings: [],
});

/** Ajoute un événement à la réponse en cours. */
export function applyEvent(message: AssistantMessage, event: AskEvent): AssistantMessage {
  switch (event.__typename) {
    case "AgentText":
      return { ...message, text: message.text + event.delta };
    case "AgentToolCall":
      return {
        ...message,
        tools: [...message.tools, { id: event.id, name: event.name, input: event.input }],
      };
    case "AgentToolResult":
      return {
        ...message,
        tools: message.tools.map((t) =>
          t.id === event.id ? { ...t, result: event.content, isError: event.isError } : t,
        ),
      };
    case "AgentWarning":
      return { ...message, warnings: [...message.warnings, event.message] };
    case "AgentDone":
      return { ...message, done: event };
    case "AgentError":
      return { ...message, error: event.message };
    default:
      return message;
  }
}

/** Ce que la réponse coupée dit au visiteur, selon la raison d'arrêt. */
export const stopNotes: Partial<Record<AgentStopReason, string>> = {
  MAX_STEPS: "Réponse arrêtée : trop d'étapes pour une seule question.",
  QUESTION_BUDGET: "Réponse arrêtée : la question coûtait trop cher en appels.",
  MAX_TOKENS: "Réponse coupée : trop longue.",
  REFUSAL: "Le modèle a refusé de répondre.",
};

type AgentStopReason = Extract<AskEvent, { __typename: "AgentDone" }>["stopReason"];

/** Libellés des outils des deux serveurs MCP (systems/mcp-fuel, legidata kube/systems/mcp). */
export const toolLabels: Record<string, string> = {
  etat_fuel_watch: "Fuel Watch : fraîcheur et prix médians",
  tendance_prix: "Fuel Watch : tendance des prix",
  stations_moins_cheres: "Fuel Watch : stations les moins chères",
  fiche_station: "Fuel Watch : fiche d'une station",
  etat_base: "Legidata : contenu de la base",
  rechercher_dossiers: "Legidata : recherche de dossiers",
  lire_dossier: "Legidata : fiche d'un dossier",
  statistiques_amendements: "Legidata : statistiques des amendements",
  lister_amendements: "Legidata : liste d'amendements",
  lire_amendement: "Legidata : lecture d'un amendement",
};

export const suggestions = [
  "Où le gazole est-il le moins cher autour de Lyon ?",
  "Comment le prix du SP95-E10 a-t-il évolué ce mois-ci ?",
  "Combien d'amendements ont été adoptés sur la dernière loi de finances ?",
  "Quels textes sur l'énergie le Parlement examine-t-il en ce moment ?",
];

/** Historique renvoyé à l'agent (il ne garde rien) : les 10 derniers échanges, en texte. */
export function toHistory(messages: ChatMessage[]): { role: "USER" | "ASSISTANT"; text: string }[] {
  return messages
    .filter((m) => m.text.trim() !== "")
    .slice(-10)
    .map((m) => ({ role: m.role === "user" ? "USER" : "ASSISTANT", text: m.text.slice(0, 8000) }));
}

type DoneTokens = Pick<
  Extract<AskEvent, { __typename: "AgentDone" }>,
  "inputTokens" | "outputTokens" | "cacheReadTokens" | "cacheWriteTokens"
>;

/** Tokens de la question, boucle d'outils comprise (le cache compte : le modèle l'a lu ou écrit). */
export const totalTokens = (d: DoneTokens): number =>
  d.inputTokens + d.outputTokens + d.cacheReadTokens + d.cacheWriteTokens;

/** Détail au survol : entrée / sortie, et le cache quand il sert (jamais avec Ollama). */
export function tokensDetail(d: DoneTokens): string {
  const parts = [`entrée ${formatCount(d.inputTokens)}`, `sortie ${formatCount(d.outputTokens)}`];
  if (d.cacheReadTokens > 0) parts.push(`cache lu ${formatCount(d.cacheReadTokens)}`);
  if (d.cacheWriteTokens > 0) parts.push(`cache écrit ${formatCount(d.cacheWriteTokens)}`);
  return parts.join(" · ");
}
