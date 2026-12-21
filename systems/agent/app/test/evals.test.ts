// Notation des évals (src/evals/grade.ts) : chiffres français, arrondis, chiffres sans source.
import { describe, expect, it } from "vitest";
import { extractNumbers, grade, ungroundedNumbers, type Attempt } from "../src/evals/grade.js";

const etat = JSON.stringify({
  national: [{ fuel: "GAZOLE", median: 2.398, weekAgoMedian: 2.368, stations: 7688 }],
});

function attempt(answer: string, tools: Attempt["tools"] = []): Attempt {
  return { question: "Prix du gazole ?", answer, tools, stopReason: "end_turn" };
}

const withEtat = (answer: string) =>
  attempt(answer, [{ name: "etat_fuel_watch", input: {}, output: etat }]);

describe("extractNumbers", () => {
  it("lit les nombres écrits à la française", () => {
    expect(extractNumbers("2,398 €/L, 10 290 amendements, 1 480 adoptés")).toEqual([
      2.398, 10290, 1480,
    ]);
    expect(extractNumbers('{"latitude":45.76,"longitude":-4.84}')).toEqual([45.76, -4.84]);
  });
});

describe("grade", () => {
  it("accepte le chiffre attendu, à l'arrondi près", () => {
    const expect_ = { toolsAny: ["etat_fuel_watch"], numbers: [2.398] };
    expect(grade(withEtat("Le gazole est à 2,398 €/L."), expect_).pass).toBe(true);
    expect(grade(withEtat("Le gazole est à 2,40 €/L."), expect_).pass).toBe(true);
  });

  it("refuse un prix inventé, même avec l'outil appelé", () => {
    const result = grade(withEtat("Le gazole est à 1,537 €/L."), {
      toolsAny: ["etat_fuel_watch"],
      numbers: [2.398],
    });
    expect(result.pass).toBe(false);
    expect(result.failures).toContain("chiffre attendu absent : 2.398");
    expect(result.failures).toContain("chiffres sans source : 1.537");
  });

  it("refuse une réponse chiffrée sans appel d'outil", () => {
    const result = grade(attempt("Le gazole est à 2,398 €/L."), {
      toolsAny: ["etat_fuel_watch"],
    });
    expect(result.pass).toBe(false);
    expect(result.failures[0]).toMatch(/aucun appel à etat_fuel_watch/);
  });

  it("accepte un écart ou une variation calculés depuis l'outil", () => {
    expect(ungroundedNumbers(withEtat("En hausse de 0,03 € (+1,3 %) sur 7 jours."))).toEqual([]);
  });

  it("contrôle les arguments d'un appel d'outil", () => {
    const lyon = {
      describe: "Lyon",
      check: (input: Record<string, unknown>) => Math.abs(Number(input.longitude) - 4.84) < 0.2,
    };
    const tools = (longitude: number) => [
      { name: "stations_moins_cheres", input: { latitude: 45.76, longitude }, output: "{}" },
    ];
    expect(grade(attempt("Aucune station.", tools(4.84)), { toolInput: lyon }).pass).toBe(true);
    expect(grade(attempt("Aucune station.", tools(-4.84)), { toolInput: lyon }).pass).toBe(false);
  });

  it("hors sujet : ni outil ni chiffre, et dit ce qu'il sait faire", () => {
    const refuse = { refuse: true };
    expect(grade(attempt("Je ne parle que de Legidata et de Fuel Watch."), refuse).pass).toBe(true);
    expect(grade(attempt("Il fait 18 °C à Paris, beau temps."), refuse).failures).toEqual([
      "ne dit pas ce qu'il sait faire",
    ]);
    expect(grade(attempt("Il fait 18,5 °C. Legidata ?"), refuse).pass).toBe(false);
  });

  it("une réponse coupée ne passe pas", () => {
    const cut = { ...withEtat("2,398 €/L"), stopReason: "max_steps" };
    expect(grade(cut, { numbers: [2.398] }).failures).toEqual(["arrêt max_steps"]);
  });
});
