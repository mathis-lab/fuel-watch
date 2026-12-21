// Configuration lue dans l'environnement (Deployment : systems/home/deployment.yaml).
import type { FuelDbConfig } from "./fuel/db.js";

export type Config = {
  host: string;
  port: number;
  /** Front buildé (web/dist) servi par l'API ; absent en dev, où Vite sert le front. */
  staticDir: string | undefined;
  /** Adresse du site Legidata (tailnet aujourd'hui, public plus tard) ; sans elle, pas de lien. */
  legidataUrl: string | undefined;
  /** API Legidata dans le cluster (chiffres live) ; sans elle, `legidata` vaut null. */
  legidataApiUrl: string | undefined;
  /** Service agent dans le cluster (chat) ; sans lui, `agent` vaut null et le chat est masqué. */
  agentUrl: string | undefined;
  /** Questions au chat par visiteur et par fenêtre de `chatWindowMs`. */
  chatLimit: number;
  chatWindowMs: number;
  /** Base Fuel Watch (marts, lecture seule) ; sans utilisateur ni mot de passe, pas de dashboard. */
  fuelDb: FuelDbConfig | undefined;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const fuelUser = env.FUEL_PG_USER;
  const fuelPassword = env.FUEL_PG_PASSWORD;
  return {
    host: env.HOST ?? "0.0.0.0",
    port: Number(env.PORT ?? 4000),
    staticDir: env.STATIC_DIR || undefined,
    legidataUrl: env.LEGIDATA_URL || undefined,
    legidataApiUrl: env.LEGIDATA_API_URL?.replace(/\/+$/, "") || undefined,
    agentUrl: env.AGENT_URL?.replace(/\/+$/, "") || undefined,
    chatLimit: Number(env.CHAT_LIMIT ?? 10),
    chatWindowMs: Number(env.CHAT_WINDOW_MINUTES ?? 10) * 60_000,
    fuelDb:
      fuelUser && fuelPassword
        ? {
            host: env.FUEL_PG_HOST ?? "localhost",
            port: Number(env.FUEL_PG_PORT ?? 5432),
            database: env.FUEL_PG_DATABASE ?? "fuelwatch",
            user: fuelUser,
            password: fuelPassword,
          }
        : undefined,
  };
}
