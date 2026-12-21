// Export réel vers Langfuse (SDK @langfuse/otel) contre un faux point d'entrée OTLP : chemin,
// authentification et contenu de la trace d'une question.
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createTracing } from "../src/tracing.js";

const received: { path: string; auth: string; body: string }[] = [];
let otlp: Server;
let baseUrl: string;

beforeAll(async () => {
  otlp = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      const body =
        req.headers["content-encoding"] === "gzip" ? gunzipSync(raw).toString() : raw.toString();
      received.push({ path: req.url ?? "", auth: req.headers.authorization ?? "", body });
      res.writeHead(200, { "content-type": "application/json" }).end("{}");
    });
  });
  await new Promise<void>((resolve) => otlp.listen(0, "127.0.0.1", () => resolve()));
  baseUrl = `http://127.0.0.1:${(otlp.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => otlp.close(() => resolve())));

it("envoie la trace d'une question à Langfuse", async () => {
  const tracing = createTracing({ baseUrl, publicKey: "pk-lf-test", secretKey: "sk-lf-test" });
  expect(tracing.enabled).toBe(true);

  const trace = tracing.question({ question: "Prix du gazole ?", historyTurns: 0, model: "m" });
  const step = trace.step(1, "m");
  step.firstToken();
  step.end(
    {
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: "m",
      content: [{ type: "text", text: "1,659 €/L", citations: null }],
      stop_reason: "end_turn",
      stop_sequence: null,
      container: null,
      context_management: null,
      usage: { input_tokens: 10, output_tokens: 5 },
    } as never,
    { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    0.0002,
  );
  trace.tool("prix_median", { carburant: "GAZOLE" }).end("1.659", false);
  trace.end({ answer: "1,659 €/L", stopReason: "end_turn", steps: 1, costUsd: 0.0002 });
  await tracing.shutdown();

  expect(received.length).toBeGreaterThan(0);
  const { path, auth } = received[0]!;
  expect(path).toBe("/api/public/otel/v1/traces");
  expect(auth).toBe(`Basic ${Buffer.from("pk-lf-test:sk-lf-test").toString("base64")}`);
  const all = received.map((r) => r.body).join("\n");
  for (const name of ["question", "claude 1", "prix_median"]) expect(all).toContain(`"${name}"`);
  expect(all).toContain("Prix du gazole ?");
});
