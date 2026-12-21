// API Fuel Watch contre une vraie base : marts minimaux de test/fixtures/fuel-marts.sql.
// FUEL_TEST_DATABASE_URL (service Postgres de la CI, ou base locale) ; suite sautée sans elle.
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import type { Config } from "../src/config.js";

const url = process.env.FUEL_TEST_DATABASE_URL;

function configFor(databaseUrl: string): Config {
  const u = new URL(databaseUrl);
  return {
    host: "127.0.0.1",
    port: 0,
    staticDir: undefined,
    legidataUrl: undefined,
    legidataApiUrl: undefined,
    agentUrl: undefined,
    chatLimit: 10,
    chatWindowMs: 600_000,
    fuelDb: {
      host: u.hostname,
      port: Number(u.port || 5432),
      database: u.pathname.slice(1),
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
    },
  };
}

describe.skipIf(!url)("Fuel Watch", () => {
  const config = configFor(url ?? "postgresql://x:x@localhost/x");
  const app = buildApp(config);

  async function gql(query: string, variables?: Record<string, unknown>) {
    const res = await app.inject({
      method: "POST",
      url: "/graphql",
      payload: { query, variables },
    });
    const body = res.json() as { data?: Record<string, unknown>; errors?: unknown[] };
    expect(body.errors).toBeUndefined();
    return body.data as Record<string, Record<string, unknown>>;
  }

  beforeAll(async () => {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    await client.query(readFileSync(new URL("fixtures/fuel-marts.sql", import.meta.url), "utf8"));
    await client.end();
  });
  afterAll(() => app.close());

  it("donne la fraîcheur du pipeline", async () => {
    const data = await gql("{ fuelWatch { status { activeStations firstDay lastSnapshotAt } } }");
    const status = data.fuelWatch!.status as Record<string, unknown>;
    expect(status.activeStations).toBe(3);
    expect(status.firstDay).toBe("2007-01-02");
    expect(status.lastSnapshotAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("donne la médiane nationale et celle d'il y a 7 jours", async () => {
    const data = await gql("{ fuelWatch { national { fuel median weekAgoMedian stations } } }");
    const gazole = (data.fuelWatch!.national as Record<string, unknown>[]).find(
      (n) => n.fuel === "GAZOLE",
    );
    expect(gazole).toEqual({ fuel: "GAZOLE", median: 1.799, weekAgoMedian: 1.797, stations: 3 });
  });

  it("donne la tendance d'une zone, bornée et dans l'ordre", async () => {
    const data = await gql(
      "{ fuelWatch { trend(fuel: GAZOLE, days: 30) { day median stations } } }",
    );
    const trend = data.fuelWatch!.trend as { day: string; median: number }[];
    expect(trend).toHaveLength(31);
    expect(trend[0]!.day < trend[30]!.day).toBe(true);
    expect(trend[30]!.median).toBe(1.79);
  });

  it("classe les stations les moins chères autour d'un point, hors ruptures", async () => {
    const data = await gql(
      `{ fuelWatch { cheapestNear(latitude: 46.205, longitude: 5.2, fuel: GAZOLE, radiusKm: 5) {
           stationId price distanceKm localGap } } }`,
    );
    const near = data.fuelWatch!.cheapestNear as { stationId: string; distanceKm: number }[];
    expect(near.map((s) => s.stationId)).toEqual(["1000001", "1000002"]);
    expect(near[0]!.distanceKm).toBeLessThan(1);

    const sp98 = await gql(
      "{ fuelWatch { cheapestNear(latitude: 46.205, longitude: 5.2, fuel: SP98) { stationId } } }",
    );
    expect(sp98.fuelWatch!.cheapestNear).toEqual([]);
  });

  it("dessine les stations d'un rectangle de carte", async () => {
    const data = await gql(
      `{ fuelWatch { map(fuel: GAZOLE, south: 41, west: -5, north: 51, east: 10) {
           stationId price } } }`,
    );
    expect((data.fuelWatch!.map as unknown[]).length).toBe(3);
    const corse = await gql(
      "{ fuelWatch { map(fuel: GAZOLE, south: 41, west: 8, north: 43, east: 10) { stationId } } }",
    );
    expect(corse.fuelWatch!.map).toEqual([{ stationId: "2000003" }]);
  });

  it("détaille une station : prix et historique", async () => {
    const data = await gql(
      `{ fuelWatch { station(id: "1000001") { city services open24h
           prices { fuel price } history(fuel: GAZOLE, days: 10) { day price } } } }`,
    );
    const station = data.fuelWatch!.station as Record<string, unknown>;
    expect(station.services).toEqual(["Lavage automatique"]);
    expect(station.prices).toEqual([
      { fuel: "E10", price: 1.759 },
      { fuel: "GAZOLE", price: 1.689 },
    ]);
    expect((station.history as unknown[]).length).toBe(11);

    const unknown = await gql('{ fuelWatch { station(id: "abc") { id } } }');
    expect(unknown.fuelWatch!.station).toBeNull();
  });

  it("donne la dernière prévision et le backtest de la version servie", async () => {
    const data = await gql(
      `{ fuelWatch { forecast(fuel: GAZOLE) { origin model version
           points { horizon day value p10 p90 naive }
           backtest { horizon samples lightgbmMae naiveMae } } } }`,
    );
    const forecast = data.fuelWatch!.forecast as {
      origin: string;
      version: string;
      model: string;
      points: { horizon: number; day: string; value: number }[];
      backtest: { horizon: number; lightgbmMae: number; naiveMae: number }[];
    };
    expect(forecast.version).toBe("2");
    expect(forecast.model).toBe("lightgbm");
    expect(forecast.points).toHaveLength(7);
    expect(forecast.points[0]).toMatchObject({ horizon: 1, value: 1.792 });
    expect(forecast.points[0]!.day > forecast.origin).toBe(true);
    expect(forecast.backtest).toHaveLength(7);
    expect(forecast.backtest[6]).toMatchObject({ horizon: 7, lightgbmMae: 0.021 });

    const none = await gql("{ fuelWatch { forecast(fuel: E85) { origin } } }");
    expect(none.fuelWatch!.forecast).toBeNull();
  });

  it("lie le dashboard depuis la carte du projet", async () => {
    const data = await gql('{ project(slug: "fuel-watch") { links { url } } }');
    expect(data.project).toEqual({ links: [{ url: "#fuel-watch" }] });
  });

  // Dernier du bloc : il retire les marts historiques (reprise pas encore terminée).
  it("répond sans les marts historiques, avec une tendance vide", async () => {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    await client.query("drop table marts.prix_zone_jour, marts.prix_station_jour");
    await client.query("drop schema forecast cascade");
    await client.end();
    const data = await gql(
      `{ fuelWatch { national { fuel weekAgoMedian } trend(fuel: GAZOLE) { day }
           forecast(fuel: GAZOLE) { origin }
           station(id: "1000001") { history(fuel: GAZOLE) { day } } } }`,
    );
    const gazole = (data.fuelWatch!.national as Record<string, unknown>[]).find(
      (n) => n.fuel === "GAZOLE",
    );
    expect(gazole).toEqual({ fuel: "GAZOLE", weekAgoMedian: null });
    expect(data.fuelWatch!.trend).toEqual([]);
    expect(data.fuelWatch!.forecast).toBeNull();
    expect(data.fuelWatch!.station).toEqual({ history: [] });
  });
});

describe("Fuel Watch sans base", () => {
  it("rend fuelWatch null au lieu d'une erreur", async () => {
    const app = buildApp({ ...configFor("postgresql://x:x@localhost/x"), fuelDb: undefined });
    const res = await app.inject({
      method: "POST",
      url: "/graphql",
      payload: { query: "{ fuelWatch { status { activeStations } } }" },
    });
    await app.close();
    expect(res.json()).toEqual({ data: { fuelWatch: null } });
  });
});
