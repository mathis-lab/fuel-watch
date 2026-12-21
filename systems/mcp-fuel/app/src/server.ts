// Point d'entrée : lit la config, sert /mcp et /healthz, s'arrête proprement sur SIGTERM.
import { buildHttpServer } from "./app.js";
import { loadConfig } from "./config.js";
import { createHome } from "./home.js";

const config = loadConfig();
const server = buildHttpServer(
  createHome({ url: config.homeGraphqlUrl, timeoutMs: config.timeoutMs }),
);

server.listen(config.port, config.host, () => {
  console.log(
    JSON.stringify({
      level: "info",
      msg: "mcp-fuel prêt",
      port: config.port,
      home: config.homeGraphqlUrl,
    }),
  );
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
