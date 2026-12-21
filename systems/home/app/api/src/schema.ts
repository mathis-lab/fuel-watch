import { readFileSync } from "node:fs";
import { createSchema } from "graphql-yoga";
import type { Context, ServerContext } from "./context.js";
import { resolvers } from "./resolvers.js";

// schema.graphql est à la racine du paquet : un niveau au-dessus de src/ comme de dist/.
const typeDefs = readFileSync(new URL("../schema.graphql", import.meta.url), "utf8");

export const schema = createSchema<ServerContext & Context>({ typeDefs, resolvers });
