// Resolvers des chiffres Legidata : chaque champ lit l'API de Legidata par src/legidata/api.ts,
// et seulement l'appel dont il a besoin (`imports` seul ne déclenche pas /api/stats).
import type { LegidataResolvers } from "../__generated__/resolvers-types.js";
import type { LegidataApi } from "./api.js";

/** `Query.legidata` ne porte rien : l'API vient du contexte. */
export type LegidataParent = Record<string, never>;

/** `Query.legidata` vaut null sans API : ses champs ne sont résolus qu'avec elle. */
function need(api: LegidataApi | null): LegidataApi {
  if (!api) throw new Error("API Legidata non configurée");
  return api;
}

export const Legidata: LegidataResolvers = {
  dossiers: async (_p, _a, { legidata }) => (await need(legidata).stats()).dossiers,
  laws: async (_p, _a, { legidata }) => (await need(legidata).stats()).lois,
  amendments: async (_p, _a, { legidata }) => (await need(legidata).stats()).amendements,
  statuses: async (_p, _a, { legidata }) =>
    (await need(legidata).stats()).statuts.map((s) => ({ status: s.statut, count: s.n })),
  amendmentsByYear: async (_p, _a, { legidata }) =>
    (await need(legidata).stats()).amendements_par_annee.map((y) => ({
      year: y.annee,
      chamber: y.assemblee,
      count: y.n,
      adopted: y.adoptes,
    })),
  imports: async (_p, _a, { legidata }) =>
    (await need(legidata).imports()).map((i) => ({
      source: i.source,
      lastSuccessAt: i.last_success_at && new Date(i.last_success_at).toISOString(),
      failedRuns: i.failed_runs,
    })),
};
