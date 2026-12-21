// Lecture de l'API Legidata (FastAPI, ns legidata) : /api/stats et /api/imports, en JSON.
// La base de Legidata ne change qu'une fois par nuit (dbt à 9 h 30) : chaque réponse est gardée
// 10 min, et la dernière bonne réponse sert encore si l'API tombe entre-temps.

/** /api/stats, tel que publié (legidata_api/app.py, modèle Stats). */
export type StatsPayload = {
  dossiers: number;
  lois: number;
  amendements: number;
  statuts: { statut: string; n: number }[];
  amendements_par_annee: { annee: number; assemblee: string; n: number; adoptes: number }[];
};

/** /api/imports (modèle ImportStatus). */
export type ImportPayload = { source: string; last_success_at: string | null; failed_runs: number };

export type LegidataApiConfig = {
  /** Racine de l'API, sans `/` final : `http://legidata-api.legidata.svc.cluster.local`. */
  baseUrl: string;
  ttlMs?: number;
  timeoutMs?: number;
  fetch?: typeof fetch;
};

export type LegidataApi = {
  stats(): Promise<StatsPayload>;
  imports(): Promise<ImportPayload[]>;
};

type Entry = { value: unknown; expiresAt: number };

export function createLegidataApi(config: LegidataApiConfig): LegidataApi {
  const ttl = config.ttlMs ?? 600_000;
  const timeout = config.timeoutMs ?? 5_000;
  const doFetch = config.fetch ?? fetch;
  const cache = new Map<string, Entry>();
  // Une seule requête en vol par chemin : dix visiteurs simultanés ne font qu'un appel.
  const inflight = new Map<string, Promise<unknown>>();

  async function load(path: string): Promise<unknown> {
    const res = await doFetch(`${config.baseUrl}${path}`, {
      signal: AbortSignal.timeout(timeout),
      headers: { accept: "application/json" },
    });
    if (!res.ok) throw new Error(`API Legidata ${path} : HTTP ${res.status}`);
    const value: unknown = await res.json();
    cache.set(path, { value, expiresAt: Date.now() + ttl });
    return value;
  }

  async function get<T>(path: string): Promise<T> {
    const hit = cache.get(path);
    if (hit && hit.expiresAt > Date.now()) return hit.value as T;
    let pending = inflight.get(path);
    if (!pending) {
      pending = load(path).finally(() => inflight.delete(path));
      inflight.set(path, pending);
    }
    try {
      return (await pending) as T;
    } catch (error) {
      if (hit) return hit.value as T;
      throw error;
    }
  }

  return {
    stats: () => get<StatsPayload>("/api/stats"),
    imports: () => get<ImportPayload[]>("/api/imports"),
  };
}
