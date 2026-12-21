// Chiffres Legidata : l'API de Legidata est remplacée par un faux serveur HTTP local qui
// renvoie des réponses au format de /api/stats et /api/imports (legidata_api/app.py).
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import type { Config } from "../src/config.js";
import { createLegidataApi } from "../src/legidata/api.js";

const stats = {
  dossiers: 3,
  lois: 1,
  amendements: 5,
  statuts: [
    { statut: "promulgué", n: 2 },
    { statut: "en cours", n: 1 },
  ],
  amendements_par_annee: [
    { annee: 2025, assemblee: "AN", n: 3, adoptes: 1 },
    { annee: 2025, assemblee: "Sénat", n: 2, adoptes: 2 },
  ],
};
const imports = [
  { source: "an", last_success_at: "2026-10-26T06:31:56.395498Z", failed_runs: 0 },
  { source: "dila-legi", last_success_at: null, failed_runs: 2 },
];

const config = (legidataApiUrl: string | undefined): Config => ({
  host: "127.0.0.1",
  port: 0,
  staticDir: undefined,
  legidataUrl: undefined,
  legidataApiUrl,
  agentUrl: undefined,
  chatLimit: 10,
  chatWindowMs: 600_000,
  fuelDb: undefined,
});

async function gql(c: Config, query: string) {
  const app = buildApp(c);
  const res = await app.inject({ method: "POST", url: "/graphql", payload: { query } });
  await app.close();
  return res.json() as { data?: Record<string, unknown>; errors?: { message: string }[] };
}

describe("Legidata", () => {
  const calls: string[] = [];
  let failing = false;
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    server = createServer((req, res) => {
      calls.push(req.url ?? "");
      if (failing) return res.writeHead(503).end();
      const body = req.url === "/api/stats" ? stats : req.url === "/api/imports" ? imports : null;
      if (!body) return res.writeHead(404).end();
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("vaut null sans adresse d'API", async () => {
    const { data, errors } = await gql(config(undefined), "{ legidata { dossiers } }");
    expect(errors).toBeUndefined();
    expect(data?.legidata).toBeNull();
  });

  it("traduit /api/stats et /api/imports dans le schéma", async () => {
    const { data, errors } = await gql(
      config(baseUrl),
      `{ legidata {
          dossiers laws amendments
          statuses { status count }
          amendmentsByYear { year chamber count adopted }
          imports { source lastSuccessAt failedRuns }
      } }`,
    );
    expect(errors).toBeUndefined();
    expect(data?.legidata).toEqual({
      dossiers: 3,
      laws: 1,
      amendments: 5,
      statuses: [
        { status: "promulgué", count: 2 },
        { status: "en cours", count: 1 },
      ],
      amendmentsByYear: [
        { year: 2025, chamber: "AN", count: 3, adopted: 1 },
        { year: 2025, chamber: "Sénat", count: 2, adopted: 2 },
      ],
      imports: [
        { source: "an", lastSuccessAt: "2026-10-26T06:31:56.395Z", failedRuns: 0 },
        { source: "dila-legi", lastSuccessAt: null, failedRuns: 2 },
      ],
    });
  });

  it("n'appelle que ce que la requête demande, une fois par chemin", async () => {
    calls.length = 0;
    await gql(config(baseUrl), "{ legidata { imports { source } } }");
    expect(calls).toEqual(["/api/imports"]);
    calls.length = 0;
    await gql(config(baseUrl), "{ legidata { dossiers laws amendments statuses { count } } }");
    expect(calls).toEqual(["/api/stats"]);
  });

  it("garde une réponse en cache et la ressert si l'API tombe", async () => {
    const api = createLegidataApi({ baseUrl, ttlMs: 0 });
    failing = false;
    expect((await api.stats()).dossiers).toBe(3);
    failing = true;
    expect((await api.stats()).dossiers).toBe(3);
    failing = false;

    calls.length = 0;
    const cached = createLegidataApi({ baseUrl });
    await Promise.all([cached.stats(), cached.stats()]);
    await cached.stats();
    expect(calls).toEqual(["/api/stats"]);
  });

  it("remonte une erreur GraphQL quand l'API ne répond pas et qu'il n'y a rien en cache", async () => {
    failing = true;
    const { data, errors } = await gql(config(baseUrl), "{ legidata { dossiers } }");
    failing = false;
    expect(data?.legidata).toBeNull();
    expect(errors?.length).toBe(1);
  });
});
