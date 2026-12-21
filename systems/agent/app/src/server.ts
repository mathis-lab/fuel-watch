// Point d'entrée : lit la config, sert /ask et /healthz, s'arrête proprement sur SIGTERM.
import { buildHttpServer } from "./app.js";
import { isConfigured, loadConfig } from "./config.js";
import { createTracing } from "./tracing.js";

const config = loadConfig();
const tracing = createTracing(config.langfuse);
const server = buildHttpServer({ config, tracing });

server.listen(config.port, config.host, () => {
  console.log(
    JSON.stringify({
      level: "info",
      msg: "agent prêt",
      port: config.port,
      model: config.model,
      effort: config.effort,
      provider: config.provider,
      configured: isConfigured(config),
      tracing: tracing.enabled,
      mcp: config.mcpServers.map((s) => s.name),
    }),
  );
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  // Les traces en attente partent avant la sortie (le délai de grâce du pod couvre l'envoi).
  process.on(signal, () =>
    server.close(() => void tracing.shutdown().finally(() => process.exit(0))),
  );
}
