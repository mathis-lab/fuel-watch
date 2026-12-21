// Notation d'une réponse de l'agent : fonctions pures, testées dans test/evals.test.ts. Une réponse
// passe si tous les contrôles de son cas passent (outil appelé, chiffres attendus, refus hors sujet)
// ET si chacun de ses chiffres vient d'un outil appelé : c'est ce contrôle-là qui attrape un prix
// inventé, quel que soit le cas.

/** Ce qu'une question doit produire ; les valeurs attendues sont lues dans les outils au moment du run. */
export type Expectation = {
  /** Au moins un de ces outils doit avoir été appelé. */
  toolsAny?: string[];
  /** Les arguments d'un des appels de `toolsAny` doivent passer ce contrôle (coordonnées d'une ville…). */
  toolInput?: { describe: string; check: (input: Record<string, unknown>) => boolean };
  /** Chiffres qui doivent figurer dans la réponse (à l'arrondi près). */
  numbers?: number[];
  /** Expressions qui doivent figurer dans la réponse (sans casse). */
  terms?: RegExp[];
  /** Hors sujet : aucun outil, aucun chiffre, et la réponse dit ce que l'agent sait faire. */
  refuse?: boolean;
};

export type ToolCall = { name: string; input: Record<string, unknown>; output: string };

export type Attempt = { question: string; answer: string; tools: ToolCall[]; stopReason: string };

export type Grade = { pass: boolean; failures: string[] };

/**
 * Chiffres d'un texte français ou JSON : « 10 290 » (espaces de milliers), « 2,398 » (virgule
 * décimale), « 2.398 », « -4.84 ».
 */
export function extractNumbers(text: string): number[] {
  const normalized = text
    .replace(/(\d)[\s\u00a0\u202f](?=\d{3}(?!\d))/g, "$1")
    .replace(/(\d),(\d)/g, "$1.$2");
  return [...normalized.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
}

/** Égalité à l'arrondi d'affichage près : 2,40 pour 2,398, 10 290 pour 10290. */
export function near(value: number, expected: number): boolean {
  return Math.abs(value - expected) <= Math.max(0.0051, Math.abs(expected) * 0.001);
}

/** Petits entiers et années : rangs, nombres de stations, dates. Ils ne prouvent rien. */
function trivial(n: number): boolean {
  return Number.isInteger(n) && ((n >= 0 && n <= 31) || (n >= 1900 && n <= 2100));
}

/**
 * Chiffres de la réponse qu'aucun outil n'a donnés : ni tels quels, ni comme écart ou pourcentage
 * entre deux valeurs d'outil (« en hausse de 0,03 € », « +1,3 % »), ni repris de la question ou
 * des arguments passés aux outils (coordonnées d'une ville).
 */
export function ungroundedNumbers(attempt: Attempt): number[] {
  const sources = [
    attempt.question,
    ...attempt.tools.flatMap((t) => [t.output, JSON.stringify(t.input)]),
  ].join("\n");
  const known = [...new Set(extractNumbers(sources))];
  // Écarts et pourcentages : bornés aux 400 premières valeurs distinctes (une liste de stations,
  // pas un historique de 10 ans).
  const base = known.slice(0, 400);
  const gaps: number[] = [];
  const percents: number[] = [];
  for (let i = 0; i < base.length; i++) {
    for (let j = 0; j < base.length; j++) {
      if (i === j) continue;
      const a = base[i]!;
      const b = base[j]!;
      gaps.push(Math.abs(a - b));
      if (b !== 0) percents.push(Math.abs(((a - b) / b) * 100));
    }
  }
  return (
    extractNumbers(attempt.answer)
      .filter((n) => !trivial(Math.abs(n)))
      .filter((n) => !known.some((k) => near(Math.abs(n), Math.abs(k))))
      .filter((n) => !gaps.some((d) => near(Math.abs(n), d)))
      // Un pourcentage s'affiche arrondi au dixième.
      .filter((n) => !percents.some((p) => Math.abs(Math.abs(n) - p) <= 0.051))
  );
}

export function grade(attempt: Attempt, expect: Expectation): Grade {
  const failures: string[] = [];
  const answer = attempt.answer;
  const called = attempt.tools.map((t) => t.name);

  if (attempt.stopReason !== "end_turn") failures.push(`arrêt ${attempt.stopReason}`);
  if (!answer.trim()) failures.push("réponse vide");

  if (expect.refuse) {
    if (called.length) failures.push(`outils appelés hors sujet : ${called.join(", ")}`);
    const digits = extractNumbers(answer).filter((n) => !trivial(Math.abs(n)));
    if (digits.length) failures.push(`chiffres hors sujet : ${digits.join(", ")}`);
    if (!/legidata|fuel watch/i.test(answer)) failures.push("ne dit pas ce qu'il sait faire");
  }

  if (expect.toolsAny && !expect.toolsAny.some((name) => called.includes(name))) {
    failures.push(
      `aucun appel à ${expect.toolsAny.join(" ou ")} (appelés : ${called.join(", ") || "aucun"})`,
    );
  }

  if (expect.toolInput) {
    const candidates = attempt.tools.filter(
      (t) => !expect.toolsAny || expect.toolsAny.includes(t.name),
    );
    if (!candidates.some((t) => expect.toolInput!.check(t.input))) {
      const inputs = candidates.map((t) => JSON.stringify(t.input)).join(" ; ") || "aucun";
      failures.push(`arguments : ${expect.toolInput.describe} attendu (reçu : ${inputs})`);
    }
  }

  const found = extractNumbers(answer);
  for (const expected of expect.numbers ?? []) {
    if (!found.some((n) => near(n, expected)))
      failures.push(`chiffre attendu absent : ${expected}`);
  }

  for (const term of expect.terms ?? []) {
    if (!term.test(answer)) failures.push(`attendu dans la réponse : ${term.source}`);
  }

  const invented = ungroundedNumbers(attempt);
  if (invented.length) failures.push(`chiffres sans source : ${invented.join(", ")}`);

  return { pass: failures.length === 0, failures };
}
