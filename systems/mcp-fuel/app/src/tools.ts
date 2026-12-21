// Outils MCP de Fuel Watch : chacun lit l'API GraphQL de la home (prix des carburants en
// France, open data prix-carburants), en lecture seule. Un serveur par requête (transport sans
// état) : createServer est la fabrique passée à createMcpHandler.
import { McpServer, type CallToolResult, type ToolAnnotations } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Fuel } from "./gql/graphql.js";
import { HomeError, type Home } from "./home.js";
import { CheapestQuery, OverviewQuery, StationQuery, TrendQuery } from "./queries.js";

const INSTRUCTIONS = `Fuel Watch : prix des carburants des ~9 000 stations françaises (open data
prix-carburants.gouv.fr, flux instantané toutes les 10 min, historique depuis 2007), lus dans les
marts dbt du projet. Prix en euros par litre. etat_fuel_watch donne la fraîcheur et les prix
médians nationaux ; tendance_prix l'évolution d'une zone ; stations_moins_cheres les stations
autour d'un point (latitude / longitude : celles de la ville demandée) ; fiche_station le détail
d'une station et son historique. Écarts : négatif = moins cher que la médiane.`;

const LECTURE: ToolAnnotations = { readOnlyHint: true, openWorldHint: false, idempotentHint: true };

const fuels = ["GAZOLE", "SP95", "SP98", "E10", "E85", "GPLC"] as const satisfies readonly Fuel[];
const carburant = z.enum(fuels).describe("Carburant : GAZOLE, SP95, SP98, E10, E85 ou GPLC");

/** Résultat d'outil : le JSON en texte (tous les clients) et en structuredContent. */
function ok(data: Record<string, unknown>): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data };
}

/** Erreur attendue (home injoignable, base non branchée, station inconnue) : lisible par le modèle. */
function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

async function guard(run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof HomeError) return fail(e.message);
    throw e;
  }
}

const NOT_CONNECTED = "base Fuel Watch non branchée sur la home (Secret fuel-pg-home absent)";

export function createServer(home: Home): McpServer {
  const server = new McpServer(
    { name: "fuel-watch", title: "Fuel Watch", version: "1.0.0" },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    "etat_fuel_watch",
    {
      title: "État de Fuel Watch",
      description:
        "Fraîcheur du pipeline (dernier flux, stations actives, profondeur de l'historique) et " +
        "prix médian national de chaque carburant, maintenant et il y a 7 jours.",
      annotations: LECTURE,
    },
    () =>
      guard(async () => {
        const { fuelWatch } = await home(OverviewQuery, {});
        if (!fuelWatch) return fail(NOT_CONNECTED);
        return ok({ etat: fuelWatch.status, national: fuelWatch.national });
      }),
  );

  server.registerTool(
    "tendance_prix",
    {
      title: "Tendance des prix",
      description:
        "Série quotidienne d'un carburant dans une zone (France ou département) : médiane, " +
        "moyenne, déciles 1 et 9, nombre de stations. Du plus ancien au plus récent.",
      inputSchema: z.object({
        carburant,
        zone: z
          .string()
          .regex(/^(FR|\d{2,3}|2A|2B)$/)
          .default("FR")
          .describe("FR, ou code de département (75, 2A, 974…)"),
        jours: z.number().int().min(1).max(7300).default(90).describe("Profondeur, en jours"),
      }),
      annotations: LECTURE,
    },
    ({ carburant: fuel, zone, jours }) =>
      guard(async () => {
        const { fuelWatch } = await home(TrendQuery, { fuel, zone, days: jours });
        if (!fuelWatch) return fail(NOT_CONNECTED);
        return ok({ carburant: fuel, zone, jours: fuelWatch.trend });
      }),
  );

  server.registerTool(
    "stations_moins_cheres",
    {
      title: "Stations les moins chères",
      description:
        "Stations les moins chères autour d'un point pour un carburant (ruptures exclues), " +
        "du moins cher au plus cher, avec la distance, la médiane locale (10 km) et les écarts.",
      inputSchema: z.object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        carburant,
        rayon_km: z.number().min(1).max(50).default(10),
        limite: z.number().int().min(1).max(50).default(10),
      }),
      annotations: LECTURE,
    },
    ({ latitude, longitude, carburant: fuel, rayon_km, limite }) =>
      guard(async () => {
        const { fuelWatch } = await home(CheapestQuery, {
          fuel,
          latitude,
          longitude,
          radiusKm: rayon_km,
          limit: limite,
        });
        if (!fuelWatch) return fail(NOT_CONNECTED);
        return ok({ stations: fuelWatch.cheapestNear });
      }),
  );

  server.registerTool(
    "fiche_station",
    {
      title: "Fiche d'une station",
      description:
        "Adresse, services, prix en vigueur de chaque carburant d'une station (identifiant " +
        "donné par stations_moins_cheres) ; avec `carburant`, son prix jour par jour en plus.",
      inputSchema: z.object({
        id: z
          .string()
          .regex(/^\d{1,10}$/)
          .describe("Identifiant de la station"),
        carburant: carburant.optional().describe("Carburant dont lire l'historique"),
        jours: z.number().int().min(1).max(1095).default(90).describe("Profondeur de l'historique"),
      }),
      annotations: LECTURE,
    },
    ({ id, carburant: fuel, jours }) =>
      guard(async () => {
        const { fuelWatch } = await home(StationQuery, {
          id,
          fuel: fuel ?? "GAZOLE",
          days: jours,
          withHistory: fuel !== undefined,
        });
        if (!fuelWatch) return fail(NOT_CONNECTED);
        if (!fuelWatch.station) return fail(`station inconnue : ${id}`);
        return ok({ station: fuelWatch.station });
      }),
  );

  return server;
}
