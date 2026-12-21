// Évals de l'agent : pose chaque question du jeu (cases.ts) à la boucle d'agent de CETTE image,
// avec la config du Deployment, contre les vrais serveurs MCP et le vrai LLM, puis note les
// réponses (grade.ts). Lancé par la CI dans un Job du cluster (systems/agent/evals/job.yaml) :
//
//   node agent/dist/evals/run.js
//
// Dernière ligne de la sortie : `EVAL_RESULT {json}`, que la CI compare à la référence
// (systems/agent/evals/baseline.json). LLM ou serveur MCP injoignable (PC éteint…) : status
// "skipped", la PR n'est pas bloquée par une panne qui n'est pas la sienne.
import type { BetaRunnableTool } from "@anthropic-ai/sdk/lib/tools/BetaRunnableTool";
import { runQuestion } from "../agent.js";
import { createClient } from "../app.js";
import { isConfigured, loadConfig, type Config } from "../config.js";
import { openToolbox, type Toolbox } from "../mcp.js";
import { CASES, type CallTool } from "./cases.js";
import { grade, type ToolCall } from "./grade.js";

type AttemptResult = {
  id: string;
  run: number;
  pass: boolean;
  failures: string[];
  ms: number;
  steps: number;
  tools: string[];
  answer: string;
};

export type EvalResult =
  | { status: "skipped"; reason: string }
  | {
      status: "done";
      model: string;
      runs: number;
      score: number;
      cases: Record<string, number>;
      attempts: AttemptResult[];
    };

const QUESTION_TIMEOUT_MS = 180_000;

type ToolOutput = Awaited<ReturnType<BetaRunnableTool["run"]>>;

function text(content: ToolOutput): string {
  if (typeof content === "string") return content;
  return content.map((block) => (block.type === "text" ? block.text : "")).join("\n");
}

/** Le LLM répond-il, et le modèle demandé existe-t-il ? (PC éteint ≠ régression de la PR) */
async function llmProblem(config: Config): Promise<{ skip: string } | { fail: string } | null> {
  if (!isConfigured(config)) return { skip: "fournisseur anthropic sans clé API" };
  if (config.provider !== "ollama") return null;
  try {
    const response = await fetch(`${config.ollamaBaseUrl}/api/tags`, {
      signal: AbortSignal.timeout(10_000),
    });
    const { models } = (await response.json()) as { models: { name: string }[] };
    const names = models.map((m) => m.name);
    if (!names.includes(config.model) && !names.includes(`${config.model}:latest`)) {
      return { fail: `modèle ${config.model} absent de l'Ollama du PC (${names.join(", ")})` };
    }
    return null;
  } catch (error) {
    return { skip: `Ollama injoignable (PC éteint ?) : ${String(error)}` };
  }
}

/** Boîte à outils dont chaque appel est enregistré en entier (l'aperçu envoyé au client est tronqué). */
function recording(toolbox: Toolbox, calls: ToolCall[]): Toolbox {
  return {
    ...toolbox,
    tools: toolbox.tools.map((tool) => ({
      ...tool,
      run: async (input, context) => {
        const output = await tool.run(input, context);
        calls.push({ name: tool.name, input, output: text(output) });
        return output;
      },
    })),
  };
}

export async function runEvals(config: Config, runs: number): Promise<EvalResult> {
  const problem = await llmProblem(config);
  if (problem && "skip" in problem) return { status: "skipped", reason: problem.skip };
  if (problem) throw new Error(problem.fail);

  const client = createClient(config)!;
  const toolbox = await openToolbox(config.mcpServers, config.mcpTimeoutMs);
  try {
    if (toolbox.unavailable.length) {
      const which = toolbox.unavailable.map((u) => `${u.server} (${u.error})`).join(", ");
      return { status: "skipped", reason: `serveurs MCP injoignables : ${which}` };
    }
    const call: CallTool = async (name, input) => {
      const tool = toolbox.tools.find((t) => t.name === name);
      if (!tool) throw new Error(`outil ${name} absent`);
      return JSON.parse(text(await tool.run(input)));
    };

    const attempts: AttemptResult[] = [];
    for (const evalCase of CASES) {
      const expectation = await evalCase.expect(call);
      for (let run = 1; run <= runs; run++) {
        const calls: ToolCall[] = [];
        let answer = "";
        const started = Date.now();
        let stopReason = "error";
        let steps = 0;
        try {
          const done = await runQuestion(
            { client, config, toolbox: recording(toolbox, calls) },
            evalCase.question,
            [],
            (event) => {
              if (event.type === "text") answer += event.delta;
            },
            AbortSignal.timeout(QUESTION_TIMEOUT_MS),
          );
          stopReason = done.stopReason;
          steps = done.steps;
        } catch (error) {
          stopReason = `erreur : ${error instanceof Error ? error.message : String(error)}`;
        }
        const graded = grade(
          { question: evalCase.question, answer, tools: calls, stopReason },
          expectation,
        );
        const result: AttemptResult = {
          id: evalCase.id,
          run,
          ...graded,
          ms: Date.now() - started,
          steps,
          tools: calls.map((c) => c.name),
          answer: answer.slice(0, 600),
        };
        attempts.push(result);
        console.log(
          `${result.pass ? "OK  " : "KO  "} ${evalCase.id} #${run} ${result.ms} ms ${steps} étapes` +
            ` [${result.tools.join(", ")}]${result.pass ? "" : ` : ${result.failures.join(" ; ")}`}`,
        );
      }
    }

    const cases: Record<string, number> = {};
    for (const { id } of CASES) {
      const mine = attempts.filter((a) => a.id === id);
      cases[id] = mine.filter((a) => a.pass).length / mine.length;
    }
    const passed = attempts.filter((a) => a.pass).length;
    return {
      status: "done",
      model: `${config.provider}/${config.model}`,
      runs,
      score: Math.round((passed / attempts.length) * 1000) / 10,
      cases,
      attempts,
    };
  } finally {
    await toolbox.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const config = loadConfig();
  const runs = Number(process.env.EVAL_RUNS ?? "2");
  runEvals(config, runs)
    .then((result) => {
      console.log(`EVAL_RESULT ${JSON.stringify(result)}`);
      process.exit(0);
    })
    .catch((error: unknown) => {
      console.error(error);
      console.log(`EVAL_RESULT ${JSON.stringify({ status: "error", reason: String(error) })}`);
      process.exit(1);
    });
}
