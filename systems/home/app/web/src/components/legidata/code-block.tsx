import { Fragment, type ReactNode } from "react";
import { cn } from "@/lib/utils";

// Coloration minimale, sans dépendance : commentaires, Jinja de dbt, chaînes, nombres et mots-clés
// SQL ; en YAML, commentaires, clés et chaînes. Assez pour lire un modèle, pas un analyseur.

const KEYWORDS = (
  "select distinct on from where join left right inner full outer cross lateral group by " +
  "order having limit offset union all with as and or not in is null case when then else " +
  "end exists between like ilike asc desc nulls first last over partition coalesce nullif " +
  "cast true false create table index if primary key unique default references check " +
  "generated always identity schema grant usage alter privileges to begin declare returns " +
  "language using filter within rows unnest array xmltable passing columns path integer " +
  "bigint text boolean date timestamptz jsonb xml int"
).split(" ");

const SQL = new RegExp(
  [
    String.raw`(--[^\n]*)`,
    String.raw`(\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}|\{#[\s\S]*?#\})`,
    String.raw`('(?:[^']|'')*')`,
    String.raw`(\b\d+(?:\.\d+)?\b)`,
    String.raw`\b(${KEYWORDS.join("|")})\b`,
  ].join("|"),
  "gi",
);
const YAML = /(#[^\n]*)|("[^"\n]*"|'[^'\n]*')|^(\s*(?:- )?[\w.]+)(?=:)/gm;

const tone = {
  comment: "text-muted-foreground italic",
  jinja: "text-violet-700 dark:text-violet-300",
  string: "text-emerald-700 dark:text-emerald-400",
  number: "text-amber-700 dark:text-amber-400",
  keyword: "text-sky-700 dark:text-sky-300",
  key: "text-sky-700 dark:text-sky-300",
};
type Tone = keyof typeof tone;
type Token = { text: string; tone?: Tone };

function tokenize(code: string, lang: "sql" | "yaml"): Token[] {
  const tokens: Token[] = [];
  const pattern = lang === "sql" ? SQL : YAML;
  const tones: Tone[] =
    lang === "sql"
      ? ["comment", "jinja", "string", "number", "keyword"]
      : ["comment", "string", "key"];
  let last = 0;
  for (const m of code.matchAll(pattern)) {
    const group = m.slice(1).findIndex((g) => g !== undefined);
    if (m.index > last) tokens.push({ text: code.slice(last, m.index) });
    tokens.push({ text: m[0], tone: tones[group] });
    last = m.index + m[0].length;
  }
  if (last < code.length) tokens.push({ text: code.slice(last) });
  return tokens;
}

/** Les jetons, coupés aux fins de ligne (un bloc Jinja peut en couvrir plusieurs). */
function lines(tokens: Token[]): Token[][] {
  const out: Token[][] = [[]];
  for (const t of tokens) {
    t.text.split("\n").forEach((part, i) => {
      if (i > 0) out.push([]);
      if (part) out[out.length - 1]?.push({ text: part, tone: t.tone });
    });
  }
  return out;
}

export function CodeBlock({ code, lang }: { code: string; lang: "sql" | "yaml" }) {
  const rows = lines(tokenize(code, lang));
  const width = String(rows.length).length;
  return (
    <pre className="overflow-x-auto rounded-md border bg-muted/40 py-3 font-mono text-[12px] leading-5">
      <code className="grid min-w-max grid-cols-[auto_1fr]">
        {rows.map((row, i) => (
          <Fragment key={i}>
            <span
              className="select-none pr-4 pl-3 text-right text-muted-foreground/60 tabular-nums"
              style={{ minWidth: `${width + 2}ch` }}
              aria-hidden
            >
              {i + 1}
            </span>
            <span className="pr-4 whitespace-pre">
              {row.length === 0
                ? "\n"
                : row.map((t, j): ReactNode =>
                    t.tone ? (
                      <span key={j} className={cn(tone[t.tone])}>
                        {t.text}
                      </span>
                    ) : (
                      t.text
                    ),
                  )}
            </span>
          </Fragment>
        ))}
      </code>
    </pre>
  );
}
