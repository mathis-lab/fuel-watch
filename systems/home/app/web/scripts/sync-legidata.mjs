// Relève le lignage dbt de Legidata dans un checkout de mathis-lab/legidata-opendata et l'écrit en JSON
// pour le schéma de la home : `npm run sync:legidata -- --source <checkout>` (chemin absolu :
// npm lance le script depuis le dossier du workspace).
//
// - src/lib/legidata-lineage.json : nœuds (couche, description tirée de l'en-tête du modèle,
//   ref() et source() lus), tests dbt par modèle, commit relevé ;
// - src/lib/legidata-code.json : code de chaque nœud (SQL du modèle, DDL du brut), chargé à
//   l'ouverture du détail seulement.
//
// Les nœuds bruts et le service n'ont pas de modèle dbt : leur texte est écrit ici, leur code
// est extrait des fichiers de Legidata qui créent ces tables.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, stringify } from "yaml";

const args = process.argv.slice(2);
const at = args.indexOf("--source");
if (at === -1 || !args[at + 1]) {
  console.error("usage : sync-legidata.mjs --source <checkout de mathis-lab/legidata-opendata>");
  process.exit(2);
}
const repo = args[at + 1];
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "lib");

const PIPELINE = "kube/systems/pipeline/app";
const DBT = `${PIPELINE}/dbt`;
const read = (path) => readFileSync(join(repo, path), "utf8");
const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();

/** Bloc entre deux repères d'un fichier, repères compris (fin exclue si absente). */
function between(text, start, end) {
  const i = text.indexOf(start);
  if (i === -1) throw new Error(`repère introuvable : ${start}`);
  const j = end ? text.indexOf(end, i + start.length) : -1;
  return text.slice(i, j === -1 ? undefined : j).trim();
}
const ddl = (path) => between(read(path), 'DDL = """', '"""\n').replace('DDL = """', "").trim();

// --- Brut : un nœud par schéma (raw_senat coupé en ses deux bases) ---------------------------

const sources = parse(read(`${DBT}/models/sources/_sources.yml`)).sources;
const senat = sources.find((s) => s.name === "raw_senat").tables;
const senatTables = (prefix) => senat.filter((t) => t.name.startsWith(prefix));
const senatYaml = (prefix, base) =>
  `# ${base} : tables recréées dans raw_senat par senat.py depuis le pg_dump du Sénat,\n` +
  `# préfixées par la base (_sources.yml de dbt).\n` +
  stringify({ tables: senatTables(prefix) });
const pagesDdl = ddl(`${PIPELINE}/src/legidata/pages.py`);
const initSql = read(`${PIPELINE}/src/legidata/sql/001_init.sql`);

const raw = [
  {
    id: "raw_an",
    label: "raw_an.document",
    text: "Une ligne par objet AN (dossier, acte, amendement, scrutin, acteur, organe) avec son XML d'origine, découpé en flux depuis les zips.",
    path: `${PIPELINE}/src/legidata/an.py`,
    code: ddl(`${PIPELINE}/src/legidata/an.py`),
  },
  {
    id: "raw_dosleg",
    label: `raw_senat.dosleg_* (${senatTables("dosleg_").length})`,
    text: "Tables de la base Dosleg du Sénat (dossiers, lectures, séances, scrutins publics et votes), recréées depuis son pg_dump sans l'exécuter.",
    path: `${DBT}/models/sources/_sources.yml`,
    lang: "yaml",
    code: senatYaml("dosleg_", "Dosleg"),
  },
  {
    id: "raw_ameli",
    label: `raw_senat.ameli_* (${senatTables("ameli_").length})`,
    text: "Tables de la base Ameli (amendements du Sénat) : amendements, textes, sorts, avis, groupes, signataires.",
    path: `${DBT}/models/sources/_sources.yml`,
    lang: "yaml",
    code: senatYaml("ameli_", "Ameli"),
  },
  {
    id: "raw_dila",
    label: "raw_dila.document",
    text: "Un fichier XML des fonds JORF, LEGI et DOLE par ligne : dernier dump global puis ses deltas, dans l'ordre.",
    path: `${PIPELINE}/src/legidata/dila.py`,
    code: ddl(`${PIPELINE}/src/legidata/dila.py`),
  },
  {
    id: "raw_bloc",
    label: "raw_textes.bloc",
    text: "Pages des textes amendés découpées en blocs dans l'ordre de lecture, sans aucune interprétation.",
    path: `${PIPELINE}/src/legidata/pages.py`,
    code: between(pagesDdl, "CREATE TABLE IF NOT EXISTS raw_textes.bloc"),
  },
  {
    id: "raw_page",
    label: "raw_textes.page",
    text: "Une ligne par page de texte archivée (AN et Sénat).",
    path: `${PIPELINE}/src/legidata/pages.py`,
    code: between(
      pagesDdl,
      "CREATE TABLE IF NOT EXISTS raw_textes.page",
      "CREATE TABLE IF NOT EXISTS raw_textes.bloc",
    ),
  },
  {
    id: "meta",
    label: "meta.import_run",
    text: "Journal de chaque chargement : source, fichier de l'archive, statut, lignes chargées, début et fin.",
    path: `${PIPELINE}/src/legidata/sql/001_init.sql`,
    code: between(initSql, "-- Journal des chargements", "-- Rôle de l'API"),
  },
];

/** source('schéma', 'table') → nœud brut. */
function rawOf(schema, table) {
  if (schema === "raw_senat") return table.startsWith("ameli_") ? "raw_ameli" : "raw_dosleg";
  if (schema === "raw_textes") return table === "page" ? "raw_page" : "raw_bloc";
  return schema;
}

// --- Modèles dbt -----------------------------------------------------------------------------

const defaults = parse(read(`${DBT}/dbt_project.yml`)).models.legidata;
const kinds = { view: "vue", table: "table", incremental: "incrémental" };

const refs = (sql) => [...sql.matchAll(/ref\(\s*'([\w]+)'\s*\)/g)].map((m) => m[1]);
const srcs = (sql) =>
  [...sql.matchAll(/source\(\s*'([\w]+)'\s*,\s*'([\w]+)'\s*\)/g)].map((m) => rawOf(m[1], m[2]));
const unique = (xs) => [...new Set(xs)].sort();

/** Commentaires de tête (`--`), en un paragraphe. */
function header(sql) {
  const lines = [];
  for (const line of sql.split("\n")) {
    if (!line.startsWith("--")) break;
    lines.push(line.replace(/^--\s?/, ""));
  }
  return lines.join(" ").replace(/\s+/g, " ").trim();
}

const models = [];
for (const layer of ["staging", "intermediate", "marts"]) {
  const dir = `${DBT}/models/${layer}`;
  for (const file of readdirSync(join(repo, dir))
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    const sql = read(`${dir}/${file}`);
    const name = basename(file, ".sql");
    const materialized =
      sql.match(/materialized\s*=\s*'(\w+)'/)?.[1] ?? defaults[layer]["+materialized"];
    models.push({
      id: name,
      layer,
      label: layer === "marts" ? `marts.${name}` : name,
      kind: kinds[materialized] ?? materialized,
      text: header(sql),
      reads: unique([...refs(sql), ...srcs(sql)]),
      path: `${dir}/${file}`,
      code: sql.trimEnd(),
    });
  }
}

// --- Tests : génériques de _models.yml, singuliers de tests/ ---------------------------------

const tests = new Map();
const addTest = (id, test) => tests.set(id, [...(tests.get(id) ?? []), test]);
let generic = 0;
let warn = 0;
const ymlModels = parse(read(`${DBT}/models/marts/_models.yml`)).models;
for (const m of ymlModels) {
  for (const c of m.columns ?? []) {
    for (const t of c.data_tests ?? []) {
      const [kind, conf] = typeof t === "string" ? [t, {}] : Object.entries(t)[0];
      const severity = conf?.config?.severity ?? "error";
      const to = conf?.arguments?.to?.match(/ref\('(\w+)'\)/)?.[1];
      generic += 1;
      if (severity === "warn") warn += 1;
      addTest(m.name, { kind, column: c.name, ...(to && { to }), severity });
    }
  }
  if (m.description) {
    const model = models.find((n) => n.id === m.name);
    if (model) model.doc = m.description.replace(/\s+/g, " ").trim();
  }
}
const singular = [];
for (const file of readdirSync(join(repo, `${DBT}/tests`)).filter((f) => f.endsWith(".sql"))) {
  const sql = read(`${DBT}/tests/${file}`);
  const name = basename(file, ".sql");
  const severity = sql.match(/severity\s*=\s*'(\w+)'/)?.[1] ?? "error";
  if (severity === "warn") warn += 1;
  singular.push({ name, text: header(sql), severity });
  for (const id of unique(refs(sql))) addTest(id, { kind: "singulier", name, severity });
}

// --- Service ---------------------------------------------------------------------------------

const marts = models.filter((m) => m.layer === "marts").map((m) => m.id);
const api = {
  id: "api",
  layer: "api",
  label: "API FastAPI",
  kind: "service",
  text: "Lit les seuls marts avec le rôle legidata_api, en lecture seule. Sert le front Preact, le serveur MCP de Legidata et les chiffres de cette page.",
  reads: marts,
  path: `${PIPELINE}/src/legidata/sql/001_init.sql`,
  code: between(initSql, "-- Rôle de l'API"),
};

// --- Ordre des colonnes : barycentre des nœuds lus, pour limiter les croisements -------------

const nodes = [...raw.map((n) => ({ ...n, layer: "raw", kind: "schéma brut", reads: [] }))];
const rank = new Map(nodes.map((n, i) => [n.id, (i + 0.5) / nodes.length]));
for (const layer of ["staging", "intermediate", "marts"]) {
  // Une couche peut se lire elle-même (intermediate) : on place d'abord ce qui ne lit que l'amont.
  let column = models.filter((m) => m.layer === layer);
  for (let pass = 0; pass < 3; pass += 1) {
    const score = (m) => {
      const known = m.reads.filter((r) => rank.has(r));
      return known.length ? known.reduce((s, r) => s + rank.get(r), 0) / known.length : 1;
    };
    column = [...column].sort((a, b) => score(a) - score(b) || a.id.localeCompare(b.id));
    column.forEach((m, i) => rank.set(m.id, (i + 0.5) / column.length));
  }
  nodes.push(...column);
}
nodes.push(api);

const missing = nodes.flatMap((n) => n.reads.filter((r) => !nodes.some((m) => m.id === r)));
if (missing.length) throw new Error(`lectures sans nœud : ${unique(missing).join(", ")}`);

const commit = git("log", "-1", "--format=%h %cs").split(" ");
const count = (layer) => models.filter((m) => m.layer === layer).length;
const lineage = {
  source: { repo: "mathis-lab/legidata-opendata", commit: commit[0], date: commit[1] },
  counts: {
    staging: count("staging"),
    intermediate: count("intermediate"),
    marts: count("marts"),
    genericTests: generic,
    singularTests: singular.length,
    warnTests: warn,
  },
  singular,
  // Le code part dans son propre fichier.
  nodes: nodes.map((n) => {
    const rest = { ...n, tests: tests.get(n.id) ?? [] };
    delete rest.code;
    delete rest.lang;
    return rest;
  }),
};
const code = Object.fromEntries(nodes.map((n) => [n.id, { lang: n.lang ?? "sql", code: n.code }]));

writeFileSync(join(out, "legidata-lineage.json"), `${JSON.stringify(lineage, null, 2)}\n`);
writeFileSync(join(out, "legidata-code.json"), `${JSON.stringify(code, null, 2)}\n`);
console.log(
  `legidata ${commit[0]} : ${nodes.length} nœuds, ${generic} tests génériques, ` +
    `${singular.length} singuliers (${warn} en avertissement)`,
);
