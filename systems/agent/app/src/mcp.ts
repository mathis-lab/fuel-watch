// Clients des serveurs MCP internes (mcp-fuel, legidata-mcp) : une connexion par question. Les
// deux serveurs sont sans état, une connexion coûte un aller-retour dans le cluster, et un serveur
// redémarré ou en panne ne laisse aucune session morte derrière lui.
import type { BetaRunnableTool } from "@anthropic-ai/sdk/lib/tools/BetaRunnableTool";
import { mcpTools, type MCPCallToolResultLike } from "@anthropic-ai/sdk/helpers/beta/mcp";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { McpServerConfig } from "./config.js";

export type Toolbox = {
  /** Outils prêts pour le tool runner du SDK Anthropic, un nom déjà pris par un autre serveur est ignoré. */
  tools: BetaRunnableTool<Record<string, unknown>>[];
  /** Consignes que chaque serveur publie (comment enchaîner ses outils), pour le prompt système. */
  instructions: { server: string; text: string }[];
  /** Serveurs injoignables : la question est traitée avec les outils des autres. */
  unavailable: { server: string; error: string }[];
  close(): Promise<void>;
};

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} : pas de réponse en ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function connect(server: McpServerConfig, timeoutMs: number) {
  const client = new Client({ name: "portfolio-agent", version: "1.0.0" });
  try {
    await withTimeout(
      client.connect(new StreamableHTTPClientTransport(new URL(server.url))),
      timeoutMs,
      `connexion à ${server.name}`,
    );
    const { tools } = await withTimeout(client.listTools(), timeoutMs, `outils de ${server.name}`);
    return { client, tools, instructions: client.getInstructions() };
  } catch (error) {
    await client.close().catch(() => undefined);
    throw error;
  }
}

export async function openToolbox(servers: McpServerConfig[], timeoutMs: number): Promise<Toolbox> {
  const results = await Promise.allSettled(servers.map((server) => connect(server, timeoutMs)));
  const tools: Toolbox["tools"] = [];
  const unavailable: Toolbox["unavailable"] = [];
  const instructions: Toolbox["instructions"] = [];
  const clients: Client[] = [];
  const names = new Set<string>();

  results.forEach((result, i) => {
    const server = servers[i]!;
    if (result.status === "rejected") {
      const error = result.reason instanceof Error ? result.reason.message : String(result.reason);
      unavailable.push({ server: server.name, error });
      return;
    }
    const { client, tools: listed, instructions: text } = result.value;
    clients.push(client);
    if (text) instructions.push({ server: server.name, text });
    const caller = {
      callTool: async (params: {
        name: string;
        arguments?: Record<string, unknown>;
      }): Promise<MCPCallToolResultLike> => {
        const result = await withTimeout(
          client.callTool(params),
          timeoutMs,
          `outil ${params.name}`,
        );
        const structured = result.structuredContent;
        return {
          content: result.content,
          isError: result.isError,
          structuredContent:
            typeof structured === "object" && structured !== null ? structured : undefined,
        };
      },
    };
    for (const tool of mcpTools(
      listed.filter((t) => !names.has(t.name)),
      caller,
    )) {
      names.add(tool.name);
      tools.push(tool);
    }
  });

  return {
    tools,
    instructions,
    unavailable,
    close: async () => {
      await Promise.allSettled(clients.map((client) => client.close()));
    },
  };
}
