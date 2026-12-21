// Lecture des marts Fuel Watch (base fuel-pg, schéma marts, rôle fuel_home en lecture seule).
// Une requête = une fonction typée ; les bornes des arguments sont appliquées ici, pas en SQL.
import pg from "pg";
import type { Fuel } from "../__generated__/resolvers-types.js";

// numeric → number (prix à 3 décimales : aucune perte), bigint → number (comptes).
pg.types.setTypeParser(pg.types.builtins.NUMERIC, Number);
pg.types.setTypeParser(pg.types.builtins.INT8, Number);
// date → texte AAAA-MM-JJ tel quel, sans détour par un Date à minuit UTC.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export type FuelDbConfig = {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
};

/** Carburant GraphQL ↔ libellé publié (colonne `carburant` des marts). */
export const fuelLabels: Record<Fuel, string> = {
  GAZOLE: "Gazole",
  SP95: "SP95",
  SP98: "SP98",
  E10: "E10",
  E85: "E85",
  GPLC: "GPLc",
};
const fuelByLabel = new Map(Object.entries(fuelLabels).map(([k, v]) => [v, k as Fuel]));

export function fuelOf(label: string): Fuel {
  const fuel = fuelByLabel.get(label);
  if (!fuel) throw new Error(`carburant inconnu : ${label}`);
  return fuel;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const iso = (value: Date | null) => (value ? value.toISOString() : null);
// Code SQLSTATE « relation inexistante ».
const UNDEFINED_TABLE = "42P01";

export type StatusRow = {
  lastSnapshotAt: string | null;
  lastPriceAt: string | null;
  activeStations: number;
  currentPrices: number;
  firstDay: string | null;
  historicalPrices: number;
};

export type NationalRow = {
  fuel: Fuel;
  median: number | null;
  weekAgoMedian: number | null;
  stations: number;
};

export type DayRow = {
  day: string;
  median: number;
  mean: number;
  d1: number;
  d9: number;
  stations: number;
};

export type PriceRow = {
  stationId: string;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  roadType: string | null;
  fuel: Fuel;
  price: number;
  updatedAt: string;
  outOfStock: boolean;
  localMedian: number | null;
  localGap: number | null;
  nationalGap: number | null;
  distanceKm: number | null;
};

export type MapPointRow = {
  stationId: string;
  latitude: number;
  longitude: number;
  price: number;
  nationalGap: number | null;
};

export type StationRow = {
  id: string;
  address: string | null;
  city: string | null;
  postcode: string | null;
  department: string | null;
  latitude: number | null;
  longitude: number | null;
  roadType: string | null;
  services: string[];
  open24h: boolean | null;
};

export type PointRow = { day: string; price: number };

export type ForecastRow = {
  fuel: Fuel;
  origin: string;
  model: string;
  version: string;
  points: {
    horizon: number;
    day: string;
    value: number;
    p10: number;
    p90: number;
    naive: number;
  }[];
  backtest: { horizon: number; samples: number; lightgbmMae: number; naiveMae: number }[];
};

type PriceSql = {
  pdv_id: number;
  ville: string | null;
  latitude: number | null;
  longitude: number | null;
  type_route: string | null;
  carburant: string;
  prix: number;
  maj: Date;
  en_rupture: boolean;
  mediane_locale: number | null;
  ecart_local: number | null;
  ecart_national: number | null;
  distance_km?: number | null;
};

function toPrice(row: PriceSql): PriceRow {
  return {
    stationId: String(row.pdv_id),
    city: row.ville,
    latitude: row.latitude,
    longitude: row.longitude,
    roadType: row.type_route,
    fuel: fuelOf(row.carburant),
    price: row.prix,
    updatedAt: row.maj.toISOString(),
    outOfStock: row.en_rupture,
    localMedian: row.mediane_locale,
    localGap: row.ecart_local,
    nationalGap: row.ecart_national,
    distanceKm: row.distance_km ?? null,
  };
}

const PRICE_COLUMNS = `pdv_id, ville, latitude, longitude, type_route, carburant, prix, maj,
  en_rupture, mediane_locale, ecart_local, ecart_national`;

// Distance orthodromique (km), même formule que la macro dbt distance_km.
const DISTANCE_SQL = `2 * 6371 * asin(sqrt(
    power(sin(radians(latitude - $1) / 2), 2)
    + cos(radians($1)) * cos(radians(latitude)) * power(sin(radians(longitude - $2) / 2), 2)))`;

export type FuelDb = ReturnType<typeof createFuelDb>;

export function createFuelDb(config: FuelDbConfig) {
  const pool = new pg.Pool({
    ...config,
    max: 4,
    // La home doit répondre même si la base est lente ou absente : on échoue vite.
    connectionTimeoutMillis: 3000,
    statement_timeout: 5000,
    idleTimeoutMillis: 30000,
    application_name: "portfolio-home",
  });
  // Une connexion inactive coupée côté serveur (redémarrage de fuel-pg) ne doit pas tuer le process.
  pool.on("error", () => {});

  async function rows<T extends pg.QueryResultRow>(text: string, values: unknown[] = []) {
    return (await pool.query<T>(text, values)).rows;
  }

  // Marts historiques (prix_zone_jour, prix_station_jour) : construits par le passage quotidien
  // seulement. Tant qu'ils n'existent pas (premier déploiement, reprise en cours), on répond
  // sans historique au lieu de faire échouer le champ entier.
  async function historyRows<T extends pg.QueryResultRow>(text: string, values: unknown[] = []) {
    try {
      return await rows<T>(text, values);
    } catch (e) {
      if ((e as { code?: string }).code === UNDEFINED_TABLE) return [];
      throw e;
    }
  }

  return {
    async status(): Promise<StatusRow> {
      const [row] = await rows<{
        dernier_instantane: Date | null;
        dernier_prix: Date | null;
        stations_actives: number;
        prix_en_vigueur: number;
        premier_jour: string | null;
        prix_historiques: number;
      }>("select * from marts.pipeline_etat");
      return {
        lastSnapshotAt: iso(row?.dernier_instantane ?? null),
        lastPriceAt: iso(row?.dernier_prix ?? null),
        activeStations: row?.stations_actives ?? 0,
        currentPrices: row?.prix_en_vigueur ?? 0,
        firstDay: row?.premier_jour ?? null,
        historicalPrices: row?.prix_historiques ?? 0,
      };
    },

    async national(): Promise<NationalRow[]> {
      const [found, weekAgo] = await Promise.all([
        rows<{ carburant: string; mediane: number | null; stations: number }>(
          `select carburant, max(mediane_nationale) as mediane, count(*) as stations
           from marts.prix_actuel group by carburant
           order by stations desc`,
        ),
        historyRows<{ carburant: string; prix_median: number }>(
          `select carburant, prix_median
           from marts.prix_zone_jour
           where zone = 'FR' and jour = (now() at time zone 'Europe/Paris')::date - 7`,
        ),
      ]);
      const semaine = new Map(weekAgo.map((r) => [r.carburant, r.prix_median]));
      return found.flatMap((r) => {
        if (!fuelByLabel.has(r.carburant)) return [];
        return [
          {
            fuel: fuelOf(r.carburant),
            median: r.mediane,
            weekAgoMedian: semaine.get(r.carburant) ?? null,
            stations: r.stations,
          },
        ];
      });
    },

    async trend(fuel: Fuel, zone: string, days: number): Promise<DayRow[]> {
      return historyRows<DayRow>(
        `select jour as day, prix_median as median, prix_moyen as mean, prix_d1 as d1,
                prix_d9 as d9, stations
         from marts.prix_zone_jour
         where zone = $1 and carburant = $2
           and jour >= (now() at time zone 'Europe/Paris')::date - $3::int
         order by jour`,
        [zone, fuelLabels[fuel], clamp(Math.trunc(days), 1, 7300)],
      );
    },

    async cheapestNear(
      latitude: number,
      longitude: number,
      fuel: Fuel,
      radiusKm: number,
      limit: number,
    ): Promise<PriceRow[]> {
      const radius = clamp(radiusKm, 1, 50);
      // Rectangle englobant d'abord (index-friendly), distance exacte ensuite.
      const dLat = radius / 111;
      const dLon = radius / (111 * Math.max(Math.cos((latitude * Math.PI) / 180), 0.1));
      const found = await rows<PriceSql>(
        `select ${PRICE_COLUMNS}, round((${DISTANCE_SQL})::numeric, 2) as distance_km
         from marts.prix_actuel
         where carburant = $3 and coordonnees_valides and not en_rupture
           and latitude between $1 - $5::float8 and $1 + $5::float8
           and longitude between $2 - $6::float8 and $2 + $6::float8
           and ${DISTANCE_SQL} <= $4
         order by prix, distance_km
         limit $7`,
        [latitude, longitude, fuelLabels[fuel], radius, dLat, dLon, clamp(limit, 1, 50)],
      );
      return found.map(toPrice);
    },

    async map(
      fuel: Fuel,
      south: number,
      west: number,
      north: number,
      east: number,
      limit: number,
    ): Promise<MapPointRow[]> {
      // Au-delà de la limite, un échantillon stable (ordre pseudo-aléatoire par station) plutôt
      // que les N premières : la carte de France reste couverte partout.
      const found = await rows<{
        pdv_id: number;
        latitude: number;
        longitude: number;
        prix: number;
        ecart_national: number | null;
      }>(
        `select pdv_id, latitude, longitude, prix, ecart_national
         from marts.prix_actuel
         where carburant = $1 and coordonnees_valides and not en_rupture
           and latitude between $2 and $4 and longitude between $3 and $5
         order by md5(pdv_id::text)
         limit $6`,
        [fuelLabels[fuel], south, west, north, east, clamp(limit, 1, 3000)],
      );
      return found.map((r) => ({
        stationId: String(r.pdv_id),
        latitude: r.latitude,
        longitude: r.longitude,
        price: r.prix,
        nationalGap: r.ecart_national,
      }));
    },

    async station(id: string): Promise<StationRow | null> {
      if (!/^\d{1,10}$/.test(id)) return null;
      const [row] = await rows<{
        pdv_id: number;
        adresse: string | null;
        ville: string | null;
        cp: string | null;
        departement: string | null;
        latitude: number | null;
        longitude: number | null;
        coordonnees_valides: boolean;
        type_route: string | null;
        services: string[];
        automate_24_24: boolean | null;
      }>(
        `select pdv_id, adresse, ville, cp, departement, latitude, longitude,
                coordonnees_valides, type_route, services, automate_24_24
         from marts.station where pdv_id = $1`,
        [Number(id)],
      );
      if (!row) return null;
      return {
        id: String(row.pdv_id),
        address: row.adresse,
        city: row.ville,
        postcode: row.cp,
        department: row.departement,
        latitude: row.coordonnees_valides ? row.latitude : null,
        longitude: row.coordonnees_valides ? row.longitude : null,
        roadType: row.type_route,
        services: row.services,
        open24h: row.automate_24_24,
      };
    },

    async stationPrices(id: string): Promise<PriceRow[]> {
      const found = await rows<PriceSql>(
        `select ${PRICE_COLUMNS} from marts.prix_actuel where pdv_id = $1 order by carburant`,
        [Number(id)],
      );
      return found.map(toPrice);
    },

    async history(id: string, fuel: Fuel, days: number): Promise<PointRow[]> {
      return historyRows<PointRow>(
        `select jour as day, prix as price
         from marts.prix_station_jour
         where pdv_id = $1 and carburant = $2
           and jour >= (now() at time zone 'Europe/Paris')::date - $3::int
         order by jour`,
        [Number(id), fuelLabels[fuel], clamp(Math.trunc(days), 1, 1095)],
      );
    },

    // Schéma forecast écrit par systems/fuel-forecast : absent tant que la prévision n'a pas
    // tourné, d'où le même repli que les marts historiques.
    async forecast(fuel: Fuel): Promise<ForecastRow | null> {
      const points = await historyRows<{
        origine: string;
        horizon: number;
        jour_cible: string;
        valeur: number;
        p10: number;
        p90: number;
        naif: number;
        modele: string;
        version: string;
      }>(
        `select origine, horizon, jour_cible, valeur, p10, p90, naif, modele, version
         from forecast.prediction
         where carburant = $1
           and origine = (select max(origine) from forecast.prediction where carburant = $1)
         order by horizon`,
        [fuelLabels[fuel]],
      );
      const first = points[0];
      if (!first) return null;
      const backtest = await historyRows<{
        horizon: number;
        n: number;
        mae_modele: number;
        mae_naif: number;
      }>(
        `select horizon, n, mae_modele, mae_naif from forecast.backtest
         where version = $1 and carburant = $2 order by horizon`,
        [first.version, fuelLabels[fuel]],
      );
      return {
        fuel,
        origin: first.origine,
        model: first.modele,
        version: first.version,
        points: points.map((p) => ({
          horizon: p.horizon,
          day: p.jour_cible,
          value: p.valeur,
          p10: p.p10,
          p90: p.p90,
          naive: p.naif,
        })),
        backtest: backtest.map((b) => ({
          horizon: b.horizon,
          samples: b.n,
          lightgbmMae: b.mae_modele,
          naiveMae: b.mae_naif,
        })),
      };
    },

    close: () => pool.end(),
  };
}
