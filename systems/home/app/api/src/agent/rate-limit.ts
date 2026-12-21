// Limite de débit du chat, par visiteur : N questions par fenêtre glissante. En mémoire (un
// réplica) ; le budget du jour, lui, est tenu par l'agent.

export type RateLimiter = {
  /** Compte une question ; false si le visiteur a déjà atteint sa limite. */
  take(key: string): boolean;
};

export function createRateLimiter(
  limit: number,
  windowMs: number,
  now: () => number = Date.now,
): RateLimiter {
  const hits = new Map<string, number[]>();
  return {
    take(key) {
      const t = now();
      const recent = (hits.get(key) ?? []).filter((at) => t - at < windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return false;
      }
      recent.push(t);
      hits.set(key, recent);
      // Ménage : la carte ne garde que les visiteurs récents.
      if (hits.size > 10_000) {
        for (const [k, v] of hits) if (!v.some((at) => t - at < windowMs)) hits.delete(k);
      }
      return true;
    },
  };
}
