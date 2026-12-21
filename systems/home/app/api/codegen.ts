// Types des resolvers générés depuis schema.graphql (schéma d'abord).
// La CI relance `npm run codegen` et échoue si le résultat diffère de ce qui est commité.
import type { CodegenConfig } from "@graphql-codegen/cli";

const config: CodegenConfig = {
  schema: "schema.graphql",
  generates: {
    "src/__generated__/resolvers-types.ts": {
      plugins: ["typescript", "typescript-resolvers"],
      config: {
        useTypeImports: true,
        enumsAsTypes: true,
        contextType: "../context.js#ResolverContext",
        mappers: {
          Project: "../content/projects.js#ProjectEntry",
          FuelWatch: "../fuel/resolvers.js#FuelWatchParent",
          Station: "../fuel/db.js#StationRow",
          Legidata: "../legidata/resolvers.js#LegidataParent",
        },
      },
    },
  },
};

export default config;
