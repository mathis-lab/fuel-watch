// Documents typés du front, générés depuis le schéma de l'API (../api/schema.graphql) et des
// requêtes écrites dans src/ avec graphql(`...`). Jamais de fetch à la main vers /graphql.
// La CI relance `npm run codegen` et échoue si le résultat diffère de ce qui est commité.
import type { CodegenConfig } from "@graphql-codegen/cli";

const config: CodegenConfig = {
  schema: "../api/schema.graphql",
  documents: ["src/**/*.{ts,tsx}", "!src/gql/**"],
  ignoreNoDocuments: true,
  generates: {
    "src/gql/": {
      preset: "client",
      config: { useTypeImports: true, enumsAsTypes: true },
      presetConfig: { fragmentMasking: false },
    },
  },
};

export default config;
