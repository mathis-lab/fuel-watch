// Configuration lue dans l'environnement (Deployment : systems/agent/deployment.yaml).

import type { LangfuseConfig } from "./tracing.js";

export type McpServerConfig = { name: string; url: string };

/** Prix en dollars par million de tokens (grille publique de l'API Claude). */
export type Prices = { input: number; output: number; cacheRead: number; cacheWrite: number };

/**
 * ollama : le LLM local du PC de Mathis (GPU), joint par la passerelle ollama-pc-http du cluster,
 * via son API compatible Anthropic (/v1/messages) : même SDK, même boucle d'outils.
 * anthropic : l'API Claude, si la clé est fournie.
 */
export type Provider = "ollama" | "anthropic";

export type Config = {
  host: string;
  port: number;
  provider: Provider;
  /** Clé API Claude (Secret anthropic-api, optionnel). Sans elle, le fournisseur anthropic répond 503. */
  apiKey: string | undefined;
  /** URL de l'API Claude ; seuls les tests la changent (faux serveur local). */
  anthropicBaseUrl: string | undefined;
  /** URL d'Ollama (sans /v1) pour le fournisseur ollama. */
  ollamaBaseUrl: string;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  /**
   * Raisonnement du modèle local avant de répondre (OLLAMA_THINKING, actif sauf « false »). Le 9B
   * tient sur le GPU : quelques secondes par étape avec raisonnement. Sans, il répond plus
   * souvent de mémoire au lieu d'appeler ses outils. Ignoré pour Claude.
   */
  ollamaThinking: boolean;
  /** Plafond de tokens d'une réponse du modèle (une étape). */
  maxTokens: number;
  /** Nombre maximal d'appels au modèle pour une question (boucle outils comprise). */
  maxSteps: number;
  /** Une question s'arrête dès que son coût dépasse ce montant (USD). */
  questionBudgetUsd: number;
  /** Plus de nouvelle question une fois ce montant dépensé dans la journée (UTC, USD). */
  dailyBudgetUsd: number;
  /** Questions traitées en même temps ; au-delà, 429. */
  maxConcurrent: number;
  prices: Prices;
  /** Serveurs MCP internes dont l'agent utilise les outils. */
  mcpServers: McpServerConfig[];
  /** Délai de connexion à un serveur MCP et d'un appel d'outil. */
  mcpTimeoutMs: number;
  /** Export des traces vers Langfuse ; absent sans les clés (Secret langfuse-agent). */
  langfuse: LangfuseConfig | undefined;
};

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
const PROVIDERS = ["ollama", "anthropic"] as const;

/** Modèle et prix par défaut de chaque fournisseur ; le local ne coûte rien à l'appel. */
const DEFAULTS: Record<Provider, { model: string; prices: Prices }> = {
  ollama: {
    // Modèle dérivé de qwen3.5:9b, contexte fixé à 32K (repo ollama-lab, models/).
    model: "portfolio-agent",
    prices: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  },
  // Claude Opus 5.5 (écriture du cache à 5 min = 1,25 × l'entrée).
  anthropic: {
    model: "claude-opus-5-5",
    prices: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  },
};

/** Le client du SDK Anthropic peut-il être construit ? (clé présente pour l'API Claude) */
export const isConfigured = (config: Config): boolean =>
  config.provider === "ollama" || config.apiKey !== undefined;

/** `fuel=http://mcp-fuel:8000/mcp,legidata=http://…` */
export function parseMcpServers(value: string): McpServerConfig[] {
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const at = entry.indexOf("=");
      if (at <= 0) throw new Error(`MCP_SERVERS : « ${entry} » n'est pas de la forme nom=url`);
      return { name: entry.slice(0, at), url: new URL(entry.slice(at + 1)).toString() };
    });
}

function number(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0)
    throw new Error(`${key} : nombre attendu, reçu « ${raw} »`);
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const effort = env.AGENT_EFFORT ?? "medium";
  if (!(EFFORTS as readonly string[]).includes(effort)) {
    throw new Error(`AGENT_EFFORT : une valeur parmi ${EFFORTS.join(", ")}`);
  }
  const provider = env.AGENT_PROVIDER ?? "ollama";
  if (!(PROVIDERS as readonly string[]).includes(provider)) {
    throw new Error(`AGENT_PROVIDER : une valeur parmi ${PROVIDERS.join(", ")}`);
  }
  const defaults = DEFAULTS[provider as Provider];
  return {
    host: env.HOST ?? "0.0.0.0",
    port: number(env, "PORT", 8000),
    provider: provider as Provider,
    apiKey: env.ANTHROPIC_API_KEY || undefined,
    anthropicBaseUrl: env.ANTHROPIC_BASE_URL || undefined,
    ollamaBaseUrl: new URL(
      env.OLLAMA_BASE_URL ?? "http://ollama-pc-http.ollama.svc.cluster.local:11434",
    )
      .toString()
      .replace(/\/$/, ""),
    model: env.AGENT_MODEL || defaults.model,
    effort: effort as Config["effort"],
    ollamaThinking: env.OLLAMA_THINKING !== "false",
    maxTokens: number(env, "AGENT_MAX_TOKENS", 8000),
    maxSteps: number(env, "AGENT_MAX_STEPS", 8),
    questionBudgetUsd: number(env, "AGENT_QUESTION_BUDGET_USD", 0.5),
    dailyBudgetUsd: number(env, "AGENT_DAILY_BUDGET_USD", 5),
    maxConcurrent: number(env, "AGENT_MAX_CONCURRENT", 4),
    prices: {
      input: number(env, "PRICE_INPUT_PER_MTOK", defaults.prices.input),
      output: number(env, "PRICE_OUTPUT_PER_MTOK", defaults.prices.output),
      cacheRead: number(env, "PRICE_CACHE_READ_PER_MTOK", defaults.prices.cacheRead),
      cacheWrite: number(env, "PRICE_CACHE_WRITE_PER_MTOK", defaults.prices.cacheWrite),
    },
    mcpServers: parseMcpServers(
      env.MCP_SERVERS ??
        "fuel=http://mcp-fuel:8000/mcp,legidata=http://legidata-mcp.legidata.svc.cluster.local:8000/mcp",
    ),
    mcpTimeoutMs: number(env, "MCP_TIMEOUT_MS", 15000),
    langfuse:
      env.LANGFUSE_PUBLIC_KEY && env.LANGFUSE_SECRET_KEY
        ? {
            baseUrl: env.LANGFUSE_BASE_URL ?? "http://langfuse-web.langfuse.svc.cluster.local:3000",
            publicKey: env.LANGFUSE_PUBLIC_KEY,
            secretKey: env.LANGFUSE_SECRET_KEY,
          }
        : undefined,
  };
}
