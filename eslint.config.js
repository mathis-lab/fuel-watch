// ESLint du monorepo (flat config) : TypeScript strict partout, règles des hooks React sur le front.
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/.venv/**",
      "**/node_modules/**",
      "**/__generated__/**",
      "**/src/gql/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  {
    files: [
      "systems/home/app/api/**/*.ts",
      "systems/home/app/web/scripts/**/*.mjs",
      "systems/mcp-fuel/app/**/*.ts",
      "systems/agent/app/**/*.ts",
      "*.js",
    ],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["systems/home/app/web/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
);
