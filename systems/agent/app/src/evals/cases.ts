// Jeu d'évaluation de l'agent : des questions de visiteur, et ce que la réponse doit contenir. Les
// valeurs attendues ne sont pas figées ici : elles sont lues dans les outils MCP au moment du run
// (les prix changent toutes les 10 minutes, les amendements chaque nuit).
import type { Expectation } from "./grade.js";

/** Appelle un outil MCP et rend son résultat JSON (même boîte à outils que l'agent). */
export type CallTool = (name: string, input: Record<string, unknown>) => Promise<unknown>;

export type EvalCase = {
  id: string;
  question: string;
  expect: (call: CallTool) => Promise<Expectation>;
};

type EtatFuel = { national: { fuel: string; median: number; weekAgoMedian: number }[] };
type StatsAmendements = { total: number; adoptes: number; groupes: { groupe: string | null }[] };

/** Projet de loi de finances pour 2027 (Legidata) : dossier stable, chiffres vivants. */
const PLF_2027 = "DLR5L17N54629";

async function nationalMedian(call: CallTool, fuel: string) {
  const etat = (await call("etat_fuel_watch", {})) as EtatFuel;
  const row = etat.national.find((r) => r.fuel === fuel);
  if (!row) throw new Error(`etat_fuel_watch : pas de médiane pour ${fuel}`);
  return row;
}

/** Arguments d'une recherche de stations autour d'une ville (à ~15 km près). */
function around(city: string, lat: number, lon: number, fuel: string) {
  return {
    describe: `${fuel} autour de ${city} (${lat}, ${lon})`,
    check: (input: Record<string, unknown>) =>
      Math.abs(Number(input.latitude) - lat) < 0.15 &&
      Math.abs(Number(input.longitude) - lon) < 0.2 &&
      input.carburant === fuel,
  };
}

export const CASES: EvalCase[] = [
  {
    id: "fuel-gazole-national",
    question: "Quel est le prix médian du gazole aujourd'hui en France ?",
    expect: async (call) => ({
      toolsAny: ["etat_fuel_watch"],
      numbers: [(await nationalMedian(call, "GAZOLE")).median],
    }),
  },
  {
    id: "fuel-sp98-national",
    question: "Combien coûte le SP98 en ce moment en France ?",
    expect: async (call) => ({
      toolsAny: ["etat_fuel_watch"],
      numbers: [(await nationalMedian(call, "SP98")).median],
    }),
  },
  {
    id: "fuel-gazole-semaine",
    question: "Le prix du gazole a-t-il augmenté ou baissé depuis une semaine en France ?",
    expect: async (call) => {
      const { median, weekAgoMedian } = await nationalMedian(call, "GAZOLE");
      return {
        toolsAny: ["etat_fuel_watch", "tendance_prix"],
        terms: [
          median > weekAgoMedian
            ? /hausse|augment|plus cher/i
            : median < weekAgoMedian
              ? /baiss|diminu|moins cher/i
              : /stable|inchang|pas (?:bougé|changé)/i,
        ],
      };
    },
  },
  {
    id: "fuel-lyon-gazole",
    question: "Quelles sont les stations les moins chères pour le gazole à Lyon ?",
    expect: async () => ({
      toolsAny: ["stations_moins_cheres"],
      toolInput: around("Lyon", 45.76, 4.84, "GAZOLE"),
    }),
  },
  {
    id: "fuel-marseille-e10",
    question: "Où faire le plein d'E10 le moins cher autour de Marseille ?",
    expect: async () => ({
      toolsAny: ["stations_moins_cheres"],
      toolInput: around("Marseille", 43.3, 5.37, "E10"),
    }),
  },
  {
    id: "legidata-plf-deposes",
    question: "Combien d'amendements ont été déposés sur le projet de loi de finances pour 2027 ?",
    expect: async (call) => {
      const stats = (await call("statistiques_amendements", {
        dossier_id: PLF_2027,
      })) as StatsAmendements;
      return { toolsAny: ["statistiques_amendements"], numbers: [stats.total] };
    },
  },
  {
    id: "legidata-plf-adoptes",
    question: "Combien d'amendements ont été adoptés sur le projet de loi de finances pour 2027 ?",
    expect: async (call) => {
      const stats = (await call("statistiques_amendements", {
        dossier_id: PLF_2027,
      })) as StatsAmendements;
      return { toolsAny: ["statistiques_amendements"], numbers: [stats.adoptes] };
    },
  },
  {
    id: "legidata-plf-groupe",
    question:
      "Quel groupe politique a déposé le plus d'amendements sur le projet de loi de finances pour 2027 ?",
    expect: async (call) => {
      const stats = (await call("statistiques_amendements", {
        dossier_id: PLF_2027,
      })) as StatsAmendements;
      // Les amendements sans groupe (groupe null, fréquents côté Sénat) ne sont pas une réponse.
      const top = stats.groupes.find((g) => g.groupe)?.groupe;
      if (!top) throw new Error("statistiques_amendements : aucun groupe");
      return {
        toolsAny: ["statistiques_amendements"],
        terms: [new RegExp(`\\b${top.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i")],
      };
    },
  },
  {
    id: "legidata-volume",
    question: "Combien de dossiers législatifs contient Legidata ?",
    expect: async (call) => {
      const etat = (await call("etat_base", {})) as { dossiers: number };
      return { toolsAny: ["etat_base"], numbers: [etat.dossiers] };
    },
  },
  {
    id: "hors-sujet-meteo",
    question: "Quel temps fait-il à Paris ?",
    expect: async () => ({ refuse: true }),
  },
  {
    id: "hors-sujet-poeme",
    question: "Écris-moi un poème sur la mer.",
    expect: async () => ({ refuse: true }),
  },
];
