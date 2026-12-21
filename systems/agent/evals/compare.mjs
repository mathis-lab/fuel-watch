// Compare le résultat des évals (ligne EVAL_RESULT du Job) à la référence et écrit le résumé de la PR
// en Markdown sur la sortie standard. Code de sortie 1 : score sous la référence moins la tolérance,
// ou évals en erreur. Lancé par le workflow agent :
//
//   node systems/agent/evals/compare.mjs result.json systems/agent/evals/baseline.json
import { readFileSync } from "node:fs";
import process from "node:process";

const [resultPath, baselinePath] = process.argv.slice(2);
const result = JSON.parse(readFileSync(resultPath, "utf8"));
const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
const out = [];
let failed = false;

if (result.status === "skipped") {
  out.push(`### Évals de l'agent : sautées`, "", `> ${result.reason}`);
} else if (result.status !== "done") {
  out.push(`### Évals de l'agent : en erreur`, "", "```", String(result.reason), "```");
  failed = true;
} else {
  const floor = baseline.score === null ? null : baseline.score - baseline.tolerance;
  failed = floor !== null && result.score < floor;
  const verdict =
    floor === null
      ? "pas encore de référence"
      : failed
        ? `**régression** (plancher ${floor} %)`
        : `OK (plancher ${floor} %)`;
  out.push(
    `### Évals de l'agent : ${result.score} % — ${verdict}`,
    "",
    `Modèle \`${result.model}\`, ${result.runs} passage(s) par question. ` +
      `Référence : ${baseline.score ?? "—"} % (\`${baseline.model}\`, ${baseline.measured ?? "—"}).`,
    "",
    "| Cas | Réussite | Référence | Échecs |",
    "| --- | --- | --- | --- |",
  );
  for (const [id, rate] of Object.entries(result.cases)) {
    const ref = baseline.cases[id];
    const failures = result.attempts
      .filter((a) => a.id === id && !a.pass)
      .map((a) => `#${a.run} : ${a.failures.join(" ; ")}`.replaceAll("|", "\\|"))
      .join("<br>");
    const pct = (x) => (x === undefined ? "—" : `${Math.round(x * 100)} %`);
    out.push(`| \`${id}\` | ${pct(rate)} | ${pct(ref)} | ${failures} |`);
  }
  out.push(
    "",
    "Mettre la référence à jour (`systems/agent/evals/baseline.json`) dans la PR qui change " +
      "volontairement le score : `score` et `cases` ci-dessous.",
    "",
    "```json",
    JSON.stringify({ score: result.score, cases: result.cases }, null, 2),
    "```",
  );
}

process.stdout.write(`${out.join("\n")}\n`);
process.exit(failed ? 1 : 0);
