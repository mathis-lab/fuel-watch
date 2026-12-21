// Configuration lue dans l'environnement (Deployment : systems/mcp-fuel/deployment.yaml).

export type Config = {
  host: string;
  port: number;
  /** API GraphQL de la home : seule source du serveur MCP (aucun accès direct à la base). */
  homeGraphqlUrl: string;
  /** Délai d'un appel à la home : une requête de marts répond en moins d'une seconde. */
  timeoutMs: number;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    host: env.HOST ?? "0.0.0.0",
    port: Number(env.PORT ?? 8000),
    homeGraphqlUrl: env.HOME_GRAPHQL_URL ?? "http://home/graphql",
    timeoutMs: Number(env.HOME_TIMEOUT_MS ?? 10000),
  };
}
