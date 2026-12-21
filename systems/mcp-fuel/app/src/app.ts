// Serveur HTTP : /mcp (streamable HTTP sans état, SDK MCP officiel) et /healthz (sonde).
import { createServer as createHttpServer, type Server } from "node:http";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Home } from "./home.js";
import { createServer } from "./tools.js";

export function buildHttpServer(home: Home): Server {
  // Un McpServer par requête, rien entre deux échanges : redémarrage ou réplicas sans
  // affinité. Les clients 2025 (initialize, Mcp-Session-Id) sont servis sans état aussi.
  const mcp = toNodeHandler(
    createMcpHandler(() => createServer(home), {
      legacy: "stateless",
      onerror: (e) => console.error(JSON.stringify({ level: "error", msg: e.message })),
    }),
  );
  return createHttpServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (path === "/mcp") {
      void mcp(req, res);
      return;
    }
    if (path === "/healthz" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" }).end('{"status":"ok"}');
      return;
    }
    res.writeHead(404, { "content-type": "application/json" }).end('{"error":"not found"}');
  });
}
