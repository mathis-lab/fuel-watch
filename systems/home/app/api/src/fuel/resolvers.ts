// Resolvers du dashboard Fuel Watch : chaque champ lit les marts par src/fuel/db.ts.
import type { FuelWatchResolvers, StationResolvers } from "../__generated__/resolvers-types.js";
import type { FuelDb } from "./db.js";

/** `Query.fuelWatch` ne porte rien : la base vient du contexte. */
export type FuelWatchParent = Record<string, never>;

/** `Query.fuelWatch` vaut null sans base : ses champs ne sont résolus qu'avec elle. */
function need(fuel: FuelDb | null): FuelDb {
  if (!fuel) throw new Error("base Fuel Watch non configurée");
  return fuel;
}

export const FuelWatch: FuelWatchResolvers = {
  status: (_p, _a, { fuel }) => need(fuel).status(),
  national: (_p, _a, { fuel }) => need(fuel).national(),
  trend: (_p, { fuel: f, zone, days }, { fuel }) => need(fuel).trend(f, zone ?? "FR", days ?? 90),
  cheapestNear: (_p, { latitude, longitude, fuel: f, radiusKm, limit }, { fuel }) =>
    need(fuel).cheapestNear(latitude, longitude, f, radiusKm ?? 10, limit ?? 10),
  map: (_p, { fuel: f, south, west, north, east, limit }, { fuel }) =>
    need(fuel).map(f, south, west, north, east, limit ?? 3000),
  station: (_p, { id }, { fuel }) => need(fuel).station(id),
  forecast: (_p, { fuel: f }, { fuel }) => need(fuel).forecast(f),
};

export const Station: StationResolvers = {
  prices: (station, _a, { fuel }) => need(fuel).stationPrices(station.id),
  history: (station, { fuel: f, days }, { fuel }) => need(fuel).history(station.id, f, days ?? 90),
};
