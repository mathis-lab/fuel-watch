// Métriques Prometheus de l'agent (GET /metrics, scrapé par le PodMonitor de systems/agent) :
// questions, tokens, coût, outils, refus. Le dashboard Grafana et les alertes de coût
// (grafana-dashboard.yaml, prometheusrule.yaml) ne lisent que ces séries.
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from "prom-client";
import type { Usage } from "./usage.js";

export type Metrics = ReturnType<typeof createMetrics>;

export function createMetrics(dailyBudgetUsd: number) {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry });

  const questions = new Counter({
    name: "agent_questions_total",
    help: "Questions traitées, par raison d'arrêt (end_turn, max_steps, question_budget, max_tokens, refusal, aborted, ungrounded, other, error).",
    labelNames: ["stop_reason"],
    registers: [registry],
  });
  const rejected = new Counter({
    name: "agent_questions_rejected_total",
    help: "Questions refusées avant d'appeler Claude (unconfigured, daily_budget, concurrency, invalid).",
    labelNames: ["reason"],
    registers: [registry],
  });
  const tokens = new Counter({
    name: "agent_tokens_total",
    help: "Tokens facturés par l'API Claude, par modèle et type (input, output, cache_read, cache_write).",
    labelNames: ["model", "type"],
    registers: [registry],
  });
  const cost = new Counter({
    name: "agent_cost_usd_total",
    help: "Coût estimé des appels à Claude, en dollars (prix de config.ts).",
    labelNames: ["model"],
    registers: [registry],
  });
  const toolCalls = new Counter({
    name: "agent_tool_calls_total",
    help: "Appels d'outils MCP, par outil et résultat (ok, error).",
    labelNames: ["tool", "outcome"],
    registers: [registry],
  });
  const mcpUnavailable = new Counter({
    name: "agent_mcp_unavailable_total",
    help: "Questions traitées sans les outils d'un serveur MCP injoignable.",
    labelNames: ["server"],
    registers: [registry],
  });
  const duration = new Histogram({
    name: "agent_question_duration_seconds",
    help: "Durée d'une question, de la requête à la fin de la réponse.",
    buckets: [1, 2.5, 5, 10, 20, 30, 60, 120],
    registers: [registry],
  });
  const steps = new Histogram({
    name: "agent_question_steps",
    help: "Appels au modèle par question (boucle d'outils comprise).",
    buckets: [1, 2, 3, 4, 6, 8, 12],
    registers: [registry],
  });
  const inFlight = new Gauge({
    name: "agent_questions_in_flight",
    help: "Questions en cours.",
    registers: [registry],
  });
  const dailySpent = new Gauge({
    name: "agent_daily_spent_usd",
    help: "Dépensé depuis minuit UTC (en mémoire : remis à zéro au redémarrage).",
    registers: [registry],
  });
  new Gauge({
    name: "agent_daily_budget_usd",
    help: "Budget du jour (AGENT_DAILY_BUDGET_USD).",
    registers: [registry],
  }).set(dailyBudgetUsd);

  return {
    registry,
    inFlight,
    rejected(reason: "unconfigured" | "daily_budget" | "concurrency" | "invalid") {
      rejected.inc({ reason });
    },
    tool(name: string, isError: boolean) {
      toolCalls.inc({ tool: name, outcome: isError ? "error" : "ok" });
    },
    unavailable(server: string) {
      mcpUnavailable.inc({ server });
    },
    question(done: {
      stopReason: string;
      model: string;
      steps: number;
      usage: Usage;
      costUsd: number;
      seconds: number;
      dailySpentUsd: number;
    }) {
      questions.inc({ stop_reason: done.stopReason });
      const model = done.model;
      tokens.inc({ model, type: "input" }, done.usage.inputTokens);
      tokens.inc({ model, type: "output" }, done.usage.outputTokens);
      tokens.inc({ model, type: "cache_read" }, done.usage.cacheReadTokens);
      tokens.inc({ model, type: "cache_write" }, done.usage.cacheWriteTokens);
      cost.inc({ model }, done.costUsd);
      steps.observe(done.steps);
      duration.observe(done.seconds);
      dailySpent.set(done.dailySpentUsd);
    },
    failed(seconds: number) {
      questions.inc({ stop_reason: "error" });
      duration.observe(seconds);
    },
    /** Remet la jauge du jour à jour avant chaque scrape (passage de minuit sans question). */
    refreshDaily(spentUsd: number) {
      dailySpent.set(spentUsd);
    },
  };
}
