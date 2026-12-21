import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import { createYoga } from "graphql-yoga";
import { createAgentClient } from "./agent/client.js";
import { createRateLimiter } from "./agent/rate-limit.js";
import type { Config } from "./config.js";
import type { Context, ServerContext } from "./context.js";
import { createFuelDb } from "./fuel/db.js";
import { createLegidataApi } from "./legidata/api.js";
import { schema } from "./schema.js";
import { useQueryLimit } from "./security/query-limit.js";
import { headersFor } from "./security/headers.js";

const NOT_FOUND_PAGE = `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="noindex" />
    <title>Page introuvable — Mathis Garcia</title>
  </head>
  <body style="font-family: system-ui, sans-serif; max-width: 40rem; margin: 4rem auto; padding: 0 1rem">
    <h1>Page introuvable</h1>
    <p>Cette adresse n'existe pas. <a href="/">Retour au portfolio</a></p>
  </body>
</html>
`;

/** Un seul process : l'API GraphQL (/graphql), les sondes et le front buildé. */
export function buildApp(config: Config): FastifyInstance {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? "info" } });
  const fuel = config.fuelDb ? createFuelDb(config.fuelDb) : null;
  if (fuel) app.addHook("onClose", () => fuel.close());
  const legidata = config.legidataApiUrl
    ? createLegidataApi({ baseUrl: config.legidataApiUrl })
    : null;
  const agent = config.agentUrl ? createAgentClient({ baseUrl: config.agentUrl }) : null;
  const chatLimit = createRateLimiter(config.chatLimit, config.chatWindowMs);

  const yoga = createYoga<ServerContext, Context>({
    schema,
    context: () => ({ config, fuel, legidata, agent, chatLimit }),
    graphqlEndpoint: "/graphql",
    // GraphiQL sur GET /graphql : l'API fait partie de ce que la home montre.
    graphiql: { title: "Portfolio — API GraphQL" },
    plugins: [useQueryLimit()],
  });

  app.addHook("onSend", async (req, reply) => {
    reply.headers(headersFor(req.url));
  });

  // Intégration Fastify documentée par Yoga : Yoga répond, Fastify recopie la réponse.
  app.route({
    url: yoga.graphqlEndpoint,
    method: ["GET", "POST", "OPTIONS"],
    handler: async (req, reply) => {
      const response = await yoga.handleNodeRequestAndResponse(req, reply, { req, reply });
      response.headers.forEach((value, key) => {
        reply.header(key, value);
      });
      reply.status(response.status);
      reply.send(response.body);
      return reply;
    },
  });

  // liveness et readiness : la home ne dépend de rien d'extérieur pour répondre (une base
  // Fuel Watch absente ne vide que sa section). Pas de log par appel : sondes toutes les 10 s.
  app.get("/healthz", { logLevel: "warn" }, async () => ({ status: "ok" }));
  app.get("/readyz", { logLevel: "warn" }, async () => ({ status: "ok" }));

  if (config.staticDir) {
    app.register(fastifyStatic, { root: config.staticDir, wildcard: false });
    // La home est une seule page (ancres #…) : une autre adresse est une vraie 404.
    app.setNotFoundHandler((req, reply) => {
      if (req.method === "GET" && req.headers.accept?.includes("text/html")) {
        return reply.status(404).type("text/html; charset=utf-8").send(NOT_FOUND_PAGE);
      }
      return reply.status(404).send({ error: "not found" });
    });
  }

  return app;
}
