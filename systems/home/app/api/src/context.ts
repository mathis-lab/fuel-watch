import type { FastifyReply, FastifyRequest } from "fastify";
import type { AgentClient } from "./agent/client.js";
import type { RateLimiter } from "./agent/rate-limit.js";
import type { Config } from "./config.js";
import type { FuelDb } from "./fuel/db.js";
import type { LegidataApi } from "./legidata/api.js";

/** Contexte passé à chaque resolver. */
export type Context = {
  config: Config;
  /** Base Fuel Watch, null si elle n'est pas configurée. */
  fuel: FuelDb | null;
  /** API Legidata, null si son adresse n'est pas configurée. */
  legidata: LegidataApi | null;
  /** Service agent (chat), null si son adresse n'est pas configurée. */
  agent: AgentClient | null;
  /** Questions au chat par visiteur. */
  chatLimit: RateLimiter;
};

/** Ce que Fastify passe à Yoga pour chaque requête. */
export type ServerContext = {
  req: FastifyRequest;
  reply: FastifyReply;
};

/** Contexte vu par les resolvers : le nôtre plus la requête Fastify (adresse du visiteur). */
export type ResolverContext = Context & ServerContext;
