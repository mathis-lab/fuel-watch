// Documents typés du serveur MCP, générés depuis le schéma de la home (source de vérité :
// ../../home/app/api/schema.graphql) et des requêtes écrites dans src/ avec graphql(`...`).
// La CI relance `npm run codegen` et échoue si le résultat diffère de ce qui est commité.
import type { CodegenConfig } from "@graphql-codegen/cli";

const config: CodegenConfig = {
  schema: "../../home/app/api/schema.graphql",
  documents: ["src/**/*.ts", "!src/gql/**"],
  ignoreNoDocuments: true,
  // Imports en `.js` dans le code généré : exigés par la résolution NodeNext.
  emitLegacyCommonJSImports: false,
  generates: {
    "src/gql/": {
      preset: "client",
      config: { useTypeImports: true, enumsAsTypes: true },
      presetConfig: { fragmentMasking: false },
    },
  },
};

export default config;
