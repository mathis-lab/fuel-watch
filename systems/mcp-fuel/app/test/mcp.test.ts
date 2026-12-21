// Serveur MCP de bout en bout (HTTP, sans état) contre une fausse API GraphQL de la home.
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildHttpServer } from "../src/app.js";
import { createHome } from "../src/home.js";

type Call = { query: string; variables: Record<string, unknown> };
const calls: Call[] = [];
let connected = true;

/** Fausse home : répond selon l'opération GraphQL demandée, et garde les appels. */
const fakeFetch: typeof fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body)) as Call;
  calls.push(body);
  const op = /query (\w+)/.exec(body.query)?.[1];
  const json = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200 });
  if (!connected) return json({ fuelWatch: null });
  switch (op) {
    case "McpFuelOverview":
      return json({
        fuelWatch: {
          status: { activeStations: 9800, currentPrices: 40000, historicalPrices: 1e8 },
          national: [{ fuel: "GAZOLE", median: 1.659, weekAgoMedian: 1.672, stations: 9500 }],
        },
      });
    case "McpFuelStation":
      return json({
        fuelWatch: { station: body.variables.id === "1000001" ? { id: "1000001" } : null },
      });
    case "McpFuelTrend":
      return json({ fuelWatch: { trend: [{ day: "2026-10-25", median: 1.66 }] } });
    default:
      return new Response(JSON.stringify({ errors: [{ message: "boom" }] }), { status: 400 });
  }
};

let server: Server;
let url: string;
let id = 0;

async function rpc(method: string, params: Record<string, unknown> = {}) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
  });
  expect(response.status).toBe(200);
  const text = await response.text();
  // Réponse JSON, ou flux SSE d'un seul message selon le mode choisi par le SDK.
  const payload = text.startsWith("{") ? text : /^data: (.*)$/m.exec(text)?.[1];
  return JSON.parse(payload ?? "null") as {
    result: { tools?: { name: string; annotations?: { readOnlyHint?: boolean } }[] } & {
      isError?: boolean;
      content?: { text: string }[];
      structuredContent?: Record<string, unknown>;
    };
  };
}

const callTool = (name: string, args: Record<string, unknown> = {}) =>
  rpc("tools/call", { name, arguments: args }).then((r) => r.result);

beforeAll(async () => {
  server = buildHttpServer(
    createHome({ url: "http://home/graphql", timeoutMs: 1000, fetch: fakeFetch }),
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("mcp-fuel", () => {
  it("répond à la sonde sans appeler la home", async () => {
    const response = await fetch(url.replace("/mcp", "/healthz"));
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("initialise une session 2025 sans état", async () => {
    const init = await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "0" },
    });
    expect(init.result).toMatchObject({ serverInfo: { name: "fuel-watch" } });
  });

  it("liste quatre outils en lecture seule", async () => {
    const { result } = await rpc("tools/list");
    expect(result.tools?.map((t) => t.name).sort()).toEqual([
      "etat_fuel_watch",
      "fiche_station",
      "stations_moins_cheres",
      "tendance_prix",
    ]);
    expect(result.tools?.every((t) => t.annotations?.readOnlyHint)).toBe(true);
  });

  it("rend l'état en JSON structuré", async () => {
    const result = await callTool("etat_fuel_watch");
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ national: [{ fuel: "GAZOLE" }] });
  });

  it("applique les défauts et transmet les arguments à la home", async () => {
    await callTool("tendance_prix", { carburant: "E10" });
    expect(calls.at(-1)?.variables).toEqual({ fuel: "E10", zone: "FR", days: 90 });
    await callTool("fiche_station", { id: "1000001" });
    expect(calls.at(-1)?.variables).toMatchObject({ withHistory: false });
  });

  it("refuse un argument hors bornes sans appeler la home", async () => {
    const before = calls.length;
    const result = await callTool("tendance_prix", { carburant: "E10", zone: "../x" });
    expect(result.isError).toBe(true);
    expect(calls.length).toBe(before);
  });

  it("explique une station inconnue, une erreur GraphQL et une base absente", async () => {
    expect((await callTool("fiche_station", { id: "42" })).content?.[0]?.text).toMatch(/inconnue/);
    const boom = await callTool("stations_moins_cheres", {
      latitude: 45.76,
      longitude: 4.84,
      carburant: "SP98",
    });
    expect(boom).toMatchObject({ isError: true, content: [{ text: "boom" }] });
    connected = false;
    expect((await callTool("etat_fuel_watch")).content?.[0]?.text).toMatch(/non branchée/);
    connected = true;
  });
});
