// Traces Langfuse (OpenTelemetry) : une trace par question, avec une génération par appel au modèle
// et une observation par appel d'outil. Sans clés Langfuse (Secret langfuse-agent absent), rien
// n'est envoyé et l'agent répond comme avant : l'observabilité ne bloque jamais une réponse.
import type Anthropic from "@anthropic-ai/sdk";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { startObservation, type LangfuseAgent } from "@langfuse/tracing";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import type { Usage } from "./usage.js";

export type LangfuseConfig = { baseUrl: string; publicKey: string; secretKey: string };

export type StepTrace = {
  /** Premier token reçu : Langfuse en déduit la latence avant la réponse. */
  firstToken(): void;
  end(message: Anthropic.Beta.BetaMessage, usage: Usage, costUsd: number): void;
  fail(error: string): void;
};

export type ToolTrace = { end(output: string, isError: boolean): void };

export type QuestionTrace = {
  step(index: number, model: string): StepTrace;
  tool(name: string, input: unknown): ToolTrace;
  end(output: { answer: string; stopReason: string; steps: number; costUsd: number }): void;
  fail(error: string): void;
};

export type Tracing = {
  enabled: boolean;
  question(input: { question: string; historyTurns: number; model: string }): QuestionTrace;
  shutdown(): Promise<void>;
};

const noopStep: StepTrace = { firstToken() {}, end() {}, fail() {} };
const noopTool: ToolTrace = { end() {} };
export const noopQuestion: QuestionTrace = {
  step: () => noopStep,
  tool: () => noopTool,
  end() {},
  fail() {},
};

export const noopTracing: Tracing = {
  enabled: false,
  question: () => noopQuestion,
  shutdown: async () => {},
};

/** Détails d'usage au format Langfuse (clés reconnues par son calcul de coût). */
function usageDetails(usage: Usage): Record<string, number> {
  return {
    input: usage.inputTokens,
    output: usage.outputTokens,
    cache_read_input_tokens: usage.cacheReadTokens,
    cache_creation_input_tokens: usage.cacheWriteTokens,
  };
}

function questionTrace(root: LangfuseAgent): QuestionTrace {
  return {
    step(index, model) {
      const generation = root.startObservation(
        `claude ${index}`,
        { model },
        { asType: "generation" },
      );
      return {
        firstToken() {
          generation.update({ completionStartTime: new Date() });
        },
        end(message, usage, costUsd) {
          generation
            .update({
              model: message.model,
              output: message.content,
              usageDetails: usageDetails(usage),
              // Coût calculé avec nos prix (config.ts) : Langfuse n'a pas à connaître le modèle.
              costDetails: { total: costUsd },
              metadata: { stopReason: message.stop_reason },
            })
            .end();
        },
        fail(error) {
          generation.update({ level: "ERROR", statusMessage: error }).end();
        },
      };
    },
    tool(name, input) {
      const tool = root.startObservation(name, { input }, { asType: "tool" });
      return {
        end(output, isError) {
          tool
            .update(
              isError
                ? { output, level: "ERROR", statusMessage: output.slice(0, 200) }
                : { output },
            )
            .end();
        },
      };
    },
    end({ answer, stopReason, steps, costUsd }) {
      root
        .update({
          output: answer,
          metadata: { stopReason, steps, costUsd },
          ...(stopReason === "end_turn"
            ? {}
            : { level: "WARNING" as const, statusMessage: stopReason }),
        })
        .end();
    },
    fail(error) {
      root.update({ level: "ERROR", statusMessage: error }).end();
    },
  };
}

/** Branche l'export vers Langfuse. Appelé une fois, au démarrage. */
export function createTracing(config: LangfuseConfig | undefined): Tracing {
  if (!config) return noopTracing;
  const processor = new LangfuseSpanProcessor({
    baseUrl: config.baseUrl,
    publicKey: config.publicKey,
    secretKey: config.secretKey,
    environment: "production",
    // Les traces restent dans le cluster ; pas de médias à téléverser.
    mediaUploadEnabled: false,
  });
  const provider = new NodeTracerProvider({ spanProcessors: [processor] });
  provider.register();

  return {
    enabled: true,
    question({ question, historyTurns, model }) {
      const root = startObservation(
        "question",
        { input: question, metadata: { historyTurns, model } },
        { asType: "agent" },
      );
      return questionTrace(root);
    },
    // Envoie les traces en attente avant l'arrêt du pod.
    shutdown: () => provider.shutdown(),
  };
}
