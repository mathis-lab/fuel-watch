// Tokens et coût d'une question, et budget de la journée (en mémoire : un redémarrage le remet à
// zéro, d'où le plafond par question en plus ; le suivi durable est dans Prometheus, metrics.ts).
import type Anthropic from "@anthropic-ai/sdk";
import type { Prices } from "./config.js";

export type Usage = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
};

export const emptyUsage = (): Usage => ({
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
});

export function addUsage(total: Usage, usage: Anthropic.Beta.BetaUsage): Usage {
  return {
    inputTokens: total.inputTokens + usage.input_tokens,
    outputTokens: total.outputTokens + usage.output_tokens,
    cacheReadTokens: total.cacheReadTokens + (usage.cache_read_input_tokens ?? 0),
    cacheWriteTokens: total.cacheWriteTokens + (usage.cache_creation_input_tokens ?? 0),
  };
}

export function costUsd(usage: Usage, prices: Prices): number {
  return (
    (usage.inputTokens * prices.input +
      usage.outputTokens * prices.output +
      usage.cacheReadTokens * prices.cacheRead +
      usage.cacheWriteTokens * prices.cacheWrite) /
    1_000_000
  );
}

export type DailyBudget = {
  /** Reste-t-il de quoi répondre aujourd'hui ? */
  available(): boolean;
  spend(usd: number): void;
  spent(): number;
};

export function createDailyBudget(
  limitUsd: number,
  now: () => Date = () => new Date(),
): DailyBudget {
  let day = "";
  let total = 0;
  const roll = () => {
    const today = now().toISOString().slice(0, 10);
    if (today !== day) {
      day = today;
      total = 0;
    }
  };
  return {
    available() {
      roll();
      return total < limitUsd;
    },
    spend(usd) {
      roll();
      total += usd;
    },
    spent() {
      roll();
      return total;
    },
  };
}
