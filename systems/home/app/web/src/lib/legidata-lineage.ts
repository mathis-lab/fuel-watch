// Lignage des données de Legidata : chaque modèle dbt, ce qu'il lit, ses tests et son code.
// Généré depuis un checkout de mathis-lab/legidata-opendata par `npm run sync:legidata -- --source <dir>`
// (scripts/sync-legidata.mjs) : ne pas éditer les JSON à la main.
import data from "./legidata-lineage.json";

export type Layer = "raw" | "staging" | "intermediate" | "marts" | "api";

export type LineageTest = {
  /** unique, not_null, accepted_values, relationships, ou singulier (tests/). */
  kind: string;
  column?: string;
  /** Modèle visé par un test relationships. */
  to?: string;
  /** Nom d'un test singulier. */
  name?: string;
  severity: string;
};

export type LineageNode = {
  id: string;
  layer: Layer;
  /** Ce qui s'affiche dans la boîte. */
  label: string;
  /** vue, table, schéma brut… */
  kind: string;
  /** En-tête du modèle (ses commentaires `--`). */
  text: string;
  /** Description du modèle dans marts/_models.yml. */
  doc?: string;
  /** Ce que le nœud lit (ids d'autres nœuds). */
  reads: string[];
  /** Fichier dans mathis-lab/legidata-opendata. */
  path: string;
  tests: LineageTest[];
};

export type LineageCode = Record<string, { lang: "sql" | "yaml"; code: string }>;

export const lineage = data.nodes as LineageNode[];
export const lineageSource = data.source;
export const lineageCounts = data.counts;
export const singularTests = data.singular;

export const layers: { id: Layer; title: string; detail: string }[] = [
  { id: "raw", title: "Brut", detail: "legidata ingest, tel que publié" },
  { id: "staging", title: "staging", detail: "une ligne par objet source" },
  { id: "intermediate", title: "intermediate", detail: "correspondances" },
  { id: "marts", title: "marts", detail: "tables lues par l'API" },
  { id: "api", title: "Service", detail: "rôle en lecture seule" },
];

/** Code de chaque nœud (~70 Ko) : chargé à la première ouverture d'un détail. */
export const loadLineageCode = (): Promise<LineageCode> =>
  import("./legidata-code.json").then((m) => m.default as LineageCode);

const {
  staging,
  intermediate,
  marts,
  genericTests,
  singularTests: singular,
  warnTests,
} = lineageCounts;

export const lineageCaption =
  `Les ${staging + intermediate + marts} modèles dbt (${staging} staging, ${intermediate} ` +
  `intermediate, ${marts} marts), du brut chargé tel que publié jusqu'aux tables lues par l'API.`;

/** Tests dbt lancés à chaque build (marts/_models.yml et tests/). */
export const lineageTests =
  `${genericTests} tests de schéma sur les marts (unique, not_null, accepted_values, ` +
  `relationships) et ${singular} tests métier ; ${warnTests} n'émettent qu'un avertissement.`;
