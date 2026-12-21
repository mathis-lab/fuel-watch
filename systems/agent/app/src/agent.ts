// Une question = une boucle d'agent : le tool runner du SDK Anthropic appelle Claude, exécute les
// outils MCP demandés, renvoie leurs résultats, jusqu'à la réponse finale ou un plafond (étapes,
// budget de la question). Chaque étape est streamée : le texte part au fil de l'eau.
import type Anthropic from "@anthropic-ai/sdk";
import type { BetaRunnableTool } from "@anthropic-ai/sdk/lib/tools/BetaRunnableTool";
import type { Config } from "./config.js";
import { SYSTEM_PROMPT, withToday } from "./prompt.js";
import type { Toolbox } from "./mcp.js";
import { noopQuestion, type QuestionTrace, type StepTrace } from "./tracing.js";
import { addUsage, costUsd, emptyUsage, type Usage } from "./usage.js";

export type Turn = { role: "user" | "assistant"; text: string };

/** Ce que reçoit le client, dans l'ordre (un événement SSE chacun). */
export type AgentEvent =
  | { type: "text"; delta: string }
  | { type: "tool"; id: string; name: string; input: unknown }
  | { type: "tool_result"; id: string; name: string; isError: boolean; content: string }
  | { type: "warning"; message: string }
  | {
      type: "done";
      stopReason: StopReason;
      model: string;
      steps: number;
      usage: Usage;
      costUsd: number;
    };

/**
 * end_turn : réponse complète. max_steps / question_budget / max_tokens : coupée par un plafond.
 * refusal : refus du modèle (et de son repli). aborted : le client est parti. ungrounded : le
 * modèle local a chiffré sa réponse sans appeler d'outil, même relancé (cf. QUESTION_NOTE).
 */
export type StopReason =
  | "end_turn"
  | "max_steps"
  | "question_budget"
  | "max_tokens"
  | "refusal"
  | "aborted"
  | "ungrounded"
  | "other";

/**
 * Modèle local : il lui arrive de répondre de mémoire, chiffres et source inventés compris, sans
 * appeler d'outil, ou d'écrire des chiffres inventés juste avant son premier appel d'outil (relevé
 * le 29/10/2026, raisonnement actif ou non). D'où, pour lui seul :
 * - une note ajoutée à la question, qui demande l'outil avant tout chiffre ;
 * - tant qu'aucun outil n'a été appelé, le texte est retenu jusqu'à la fin de l'étape : celui d'une
 *   étape qui appelle un outil est jeté ; une réponse finale qui contient un chiffre n'est pas
 *   montrée et le modèle est relancé, deux fois au plus : d'abord avec UNGROUNDED_REMINDER à la
 *   suite de sa réponse, puis par un nouvel essai depuis la question seule. Le rappel se présente
 *   comme un message de l'application : formulé comme une remarque, le modèle le prenait pour le
 *   visiteur qui se plaint, s'excusait et redonnait un tableau inventé (trace du 29/10/2026).
 */
const QUESTION_NOTE =
  "(Note de l'application : appelle d'abord l'outil de Fuel Watch ou de Legidata qui donne la réponse ; aucun chiffre ne vient de ta mémoire. Question hors de ces deux sujets : réponds sans chiffre.)";
const UNGROUNDED_REMINDER =
  "(Message automatique de l'application, pas du visiteur : ta réponse précédente n'a pas été montrée, car elle ne s'appuie sur aucun outil. Réponds à la question du visiteur en appelant d'abord l'outil adapté de Fuel Watch ou de Legidata ; si elle ne porte sur aucun des deux, réponds sans chiffre.)";
const UNGROUNDED_FALLBACK =
  "Je n'ai pas pu vérifier ma réponse avec les outils de Legidata et de Fuel Watch. Reformule la question ou réessaie.";

/** Un résultat d'outil renvoyé au client : de quoi afficher la source, pas tout le JSON. */
const TOOL_RESULT_PREVIEW = 4000;

type ToolOutput = Awaited<ReturnType<BetaRunnableTool["run"]>>;

function resultText(content: ToolOutput): string {
  if (typeof content === "string") return content;
  return content
    .map((block) => (block.type === "text" ? block.text : `[${block.type}]`))
    .join("\n");
}

/** Enveloppe un outil MCP pour signaler au client (et à la trace) son appel et son résultat. */
function observed(
  tool: BetaRunnableTool<Record<string, unknown>>,
  emit: (event: AgentEvent) => void,
  trace: QuestionTrace,
): BetaRunnableTool<Record<string, unknown>> {
  return {
    ...tool,
    run: async (input, context) => {
      const id = context?.toolUse.id ?? "";
      emit({ type: "tool", id, name: tool.name, input });
      const traced = trace.tool(tool.name, input);
      try {
        const result = await tool.run(input, context);
        const text = resultText(result);
        traced.end(text, false);
        emit({
          type: "tool_result",
          id,
          name: tool.name,
          isError: false,
          content: text.slice(0, TOOL_RESULT_PREVIEW),
        });
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        traced.end(message, true);
        emit({ type: "tool_result", id, name: tool.name, isError: true, content: message });
        throw error;
      }
    },
  };
}

/** Consignes de l'agent puis celles des serveurs MCP, stables d'une question à l'autre. */
function systemBlocks(toolbox: Toolbox): Anthropic.Beta.BetaTextBlockParam[] {
  const notes = toolbox.instructions
    .map(({ server, text }) => `## Serveur ${server}\n\n${text}`)
    .join("\n\n");
  const text = notes
    ? `${SYSTEM_PROMPT}\n\n# Notes des serveurs d'outils\n\n${notes}`
    : SYSTEM_PROMPT;
  return [{ type: "text", text, cache_control: { type: "ephemeral" } }];
}

export type AgentDeps = {
  client: Anthropic;
  config: Config;
  toolbox: Toolbox;
  /** Trace Langfuse de la question ; sans elle, rien n'est tracé. */
  trace?: QuestionTrace;
};

export async function runQuestion(
  { client, config, toolbox, trace = noopQuestion }: AgentDeps,
  question: string,
  history: Turn[],
  emit: (event: AgentEvent) => void,
  signal: AbortSignal,
): Promise<Extract<AgentEvent, { type: "done" }>> {
  for (const { server } of toolbox.unavailable) {
    emit({ type: "warning", message: `outils ${server} indisponibles pour cette question` });
  }

  // Garde-fou du modèle local (cf. QUESTION_NOTE).
  const guarded = config.provider === "ollama";
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...history.map((turn) => ({ role: turn.role, content: turn.text })),
    {
      role: "user",
      content: guarded ? `${withToday(question)}\n\n${QUESTION_NOTE}` : withToday(question),
    },
  ];

  const runner = client.beta.messages.toolRunner(
    {
      model: config.model,
      max_tokens: config.maxTokens,
      max_iterations: config.maxSteps,
      stream: true,
      // Consignes figées en cache, puis cache automatique du dernier bloc : chaque étape de la
      // boucle relit l'historique de la précédente au prix du cache.
      system: systemBlocks(toolbox),
      cache_control: { type: "ephemeral" },
      ...(config.provider === "anthropic"
        ? {
            output_config: { effort: config.effort },
            // Repli côté serveur si le modèle refuse (classifieurs de sécurité) : le modèle de
            // repli est choisi par l'API selon la catégorie du refus. Propre à l'API Claude.
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default" as const,
          }
        : {
            // Ollama ignore les fils de messages côté serveur (`thread`) : sans ce `false`, chaque
            // étape après la première ne lui enverrait que les nouveaux messages, sans la question.
            thread: false as const,
            // Ollama : raisonnement actif par défaut (OLLAMA_THINKING, cf. config.ts).
            thinking: config.ollamaThinking
              ? { type: "enabled" as const, budget_tokens: 2048 }
              : { type: "disabled" as const },
          }),
      tools: toolbox.tools.map((tool) => observed(tool, emit, trace)),
      messages,
    },
    { signal },
  );

  let usage = emptyUsage();
  let steps = 0;
  let model = config.model;
  let stopReason: StopReason = "other";
  let step: StepTrace | undefined;
  let toolCalled = false;
  let retries = 0;

  try {
    for await (const stream of runner) {
      step = trace.step(steps + 1, config.model);
      const current = step;
      let first = true;
      const hold = guarded && !toolCalled;
      let held = "";
      stream.on("text", (delta) => {
        if (first) current.firstToken();
        first = false;
        if (hold) held += delta;
        else emit({ type: "text", delta });
      });
      const message = await stream.finalMessage();
      steps += 1;
      model = message.model;
      const stepUsage = addUsage(emptyUsage(), message.usage);
      usage = addUsage(usage, message.usage);
      step.end(message, stepUsage, costUsd(stepUsage, config.prices));
      step = undefined;
      if (message.stop_reason === "tool_use") toolCalled = true;

      if (hold && message.stop_reason !== "tool_use") {
        if (!/\d/.test(held)) {
          if (held) emit({ type: "text", delta: held });
        } else if (message.stop_reason === "end_turn" && retries < 2) {
          retries += 1;
          // Une relance ne compte pas dans le plafond d'étapes : il reste aux appels d'outils.
          runner.setMessagesParams((params) => ({
            ...params,
            max_iterations: config.maxSteps + retries,
            messages:
              retries === 1
                ? [
                    ...params.messages,
                    { role: "assistant", content: message.content },
                    { role: "user", content: UNGROUNDED_REMINDER },
                  ]
                : messages,
          }));
          continue;
        } else {
          emit({ type: "text", delta: UNGROUNDED_FALLBACK });
          stopReason = "ungrounded";
          break;
        }
      }

      if (message.stop_reason === "end_turn") stopReason = "end_turn";
      else if (message.stop_reason === "refusal") stopReason = "refusal";
      else if (message.stop_reason === "max_tokens") stopReason = "max_tokens";
      else if (message.stop_reason === "tool_use") {
        if (steps >= config.maxSteps + retries) stopReason = "max_steps";
        else if (costUsd(usage, config.prices) >= config.questionBudgetUsd) {
          stopReason = "question_budget";
          break;
        }
      } else stopReason = "other";

      // Un refus ou une réponse tronquée peut laisser un appel d'outil incomplet : on ne
      // l'exécute pas.
      if (stopReason === "refusal" || stopReason === "max_tokens") break;
    }
  } catch (error) {
    step?.fail(signal.aborted ? "aborted" : error instanceof Error ? error.message : String(error));
    if (signal.aborted) stopReason = "aborted";
    else throw error;
  }

  return {
    type: "done",
    stopReason,
    model,
    steps,
    usage,
    costUsd: costUsd(usage, config.prices),
  };
}
