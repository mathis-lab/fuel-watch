import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    // En dev, l'API tourne à côté (npm run dev -w systems/home/app/api) sur :4000.
    proxy: { "/graphql": "http://localhost:4000" },
  },
});
