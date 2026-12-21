import { getIntrospectionQuery } from "graphql";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import type { Config } from "../src/config.js";

const baseConfig: Config = {
  host: "127.0.0.1",
  port: 0,
  staticDir: undefined,
  legidataUrl: undefined,
  legidataApiUrl: undefined,
  agentUrl: undefined,
  chatLimit: 10,
  chatWindowMs: 600_000,
  fuelDb: undefined,
};

async function gql(config: Config, query: string, variables?: Record<string, unknown>) {
  const app = buildApp(config);
  const res = await app.inject({ method: "POST", url: "/graphql", payload: { query, variables } });
  await app.close();
  return res.json() as { data?: Record<string, unknown>; errors?: unknown[] };
}

describe("API GraphQL", () => {
  it("liste les projets dans l'ordre de la home", async () => {
    const { data, errors } = await gql(baseConfig, "{ projects { slug status } }");
    expect(errors).toBeUndefined();
    expect((data?.projects as { slug: string }[]).map((p) => p.slug)).toEqual([
      "home",
      "plateforme",
      "legidata",
      "fuel-watch",
      "agent",
    ]);
  });

  it("filtre par domaine", async () => {
    const { data } = await gql(
      baseConfig,
      "query ($skill: Skill) { projects(skill: $skill) { slug skills { skill } } }",
      { skill: "IA" },
    );
    const found = data?.projects as { slug: string; skills: { skill: string }[] }[];
    expect(found.length).toBeGreaterThan(0);
    for (const p of found) expect(p.skills.map((s) => s.skill)).toContain("IA");
  });

  it("lie la section Legidata, et son site seulement s'il est configuré", async () => {
    const query = '{ project(slug: "legidata") { links { url } } }';
    const without = await gql(baseConfig, query);
    expect(without.data?.project).toEqual({ links: [{ url: "#legidata" }] });

    const withUrl = await gql({ ...baseConfig, legidataUrl: "https://legidata.example" }, query);
    expect(withUrl.data?.project).toEqual({
      links: [{ url: "#legidata" }, { url: "https://legidata.example" }],
    });
  });

  it("renvoie null pour un projet inconnu", async () => {
    const { data } = await gql(baseConfig, '{ project(slug: "inconnu") { slug } }');
    expect(data?.project).toBeNull();
  });
});

describe("serveur", () => {
  it("répond aux sondes", async () => {
    const app = buildApp(baseConfig);
    expect((await app.inject("/healthz")).statusCode).toBe(200);
    expect((await app.inject("/readyz")).statusCode).toBe(200);
    await app.close();
  });

  it("sert le front et renvoie une vraie 404 pour une adresse inconnue", async () => {
    const dir = mkdtempSync(join(tmpdir(), "home-web-"));
    writeFileSync(join(dir, "index.html"), "<!doctype html><title>home</title>");
    const app = buildApp({ ...baseConfig, staticDir: dir });
    const root = await app.inject("/");
    expect(root.statusCode).toBe(200);
    expect(root.body).toContain("<title>home</title>");
    const page = await app.inject({ url: "/nexiste-pas", headers: { accept: "text/html" } });
    expect(page.statusCode).toBe(404);
    expect(page.body).toContain("Page introuvable");
    const other = await app.inject("/.env");
    expect(other.statusCode).toBe(404);
    expect(other.json()).toEqual({ error: "not found" });
    await app.close();
  });

  it("pose les en-têtes de sécurité, avec la CSP hors de /graphql", async () => {
    const dir = mkdtempSync(join(tmpdir(), "home-web-"));
    writeFileSync(join(dir, "index.html"), "<!doctype html><title>home</title>");
    const app = buildApp({ ...baseConfig, staticDir: dir });
    const root = await app.inject("/");
    expect(root.headers["x-content-type-options"]).toBe("nosniff");
    expect(root.headers["x-frame-options"]).toBe("DENY");
    expect(root.headers["strict-transport-security"]).toContain("max-age=");
    expect(root.headers["content-security-policy"]).toContain("script-src 'self'");
    const api = await app.inject({
      method: "POST",
      url: "/graphql",
      payload: { query: "{ profile { name } }" },
    });
    expect(api.headers["x-content-type-options"]).toBe("nosniff");
    expect(api.headers["content-security-policy"]).toBeUndefined();
    await app.close();
  });

  it("refuse une requête GraphQL trop large, pas l'introspection", async () => {
    const app = buildApp(baseConfig);
    const post = (query: string) =>
      app.inject({ method: "POST", url: "/graphql", payload: { query } });
    const ok = await post("{ profile { name links { label url } } }");
    expect(ok.json().errors).toBeUndefined();
    const aliases = Array.from({ length: 250 }, (_, i) => `p${i}: profile { name }`).join(" ");
    const wide = await post(`{ ${aliases} }`);
    expect(wide.json().errors?.[0]?.message).toContain("Requête trop large");
    const introspection = await post(getIntrospectionQuery());
    expect(introspection.json().errors).toBeUndefined();
    await app.close();
  });
});
