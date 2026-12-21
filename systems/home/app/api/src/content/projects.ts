// Contenu des cartes de la home, dans leur ordre d'affichage (plan du portfolio, 26/10/2026).
// Les liens qui dépendent de l'environnement (adresse d'un site) sont ajoutés par les resolvers.
import type { ProjectStatus, Skill, SkillLevel } from "../__generated__/resolvers-types.js";

export type ProjectEntry = {
  slug: string;
  name: string;
  tagline: string;
  pitch: string;
  status: ProjectStatus;
  skills: SkillLevel[];
  stack: string[];
  highlights: string[];
  /** Clé de configuration de l'adresse du site du projet, s'il en a un à part. */
  site?: "legidata" | "fuel-watch";
};

const level = (skill: Skill, value: 1 | 2 | 3): SkillLevel => ({ skill, level: value });

export const projects: ProjectEntry[] = [
  {
    slug: "home",
    name: "Home portfolio",
    tagline: "La vitrine, et la démo de l'architecture de dev.",
    pitch:
      "Une seule page d'entrée qui montre tout ce qui tourne, avec des chiffres live : " +
      "fraîcheur des pipelines Legidata, disponibilité du cluster, prix et prévisions Fuel Watch, " +
      "coût de l'agent du jour.",
    status: "EN_CONSTRUCTION",
    skills: [level("DEV", 3), level("PRODUCT", 3), level("INFRA", 1)],
    stack: ["React", "shadcn/ui", "Vite", "Node", "GraphQL", "TypeScript"],
    highlights: [
      "API GraphQL schéma d'abord, types générés côté serveur et côté front",
      "Une image par commit, déployée au merge sur le cluster",
    ],
  },
  {
    slug: "plateforme",
    name: "Plateforme homelab",
    tagline: "Le cluster Kubernetes qui héberge tout.",
    pitch:
      "Un cluster bare-metal entièrement déclaratif : Talos, Cilium sans kube-proxy, " +
      "Gateway API, Longhorn, cert-manager, Prometheus, Tailscale, Pomerium. " +
      "Rien en prod qui ne soit dans le code.",
    status: "EN_LIGNE",
    skills: [level("INFRA", 3), level("DEV", 1)],
    stack: ["Talos", "Kubernetes", "Cilium", "Longhorn", "Prometheus", "Tailscale", "Pomerium"],
    highlights: [
      "Serveurs MCP derrière OAuth (Pomerium) pour piloter le cluster par des agents IA",
      "Déploiement CI sans clé longue durée",
      "Status page et SLO du cluster (à venir)",
    ],
  },
  {
    slug: "legidata",
    name: "Legidata",
    tagline: "Suivre une loi de son dépôt au Journal officiel.",
    pitch:
      "Tout ce qui passe au Parlement relié au droit qui en sort, depuis les seules sources " +
      "officielles : dépôt, amendements et leur sort, scrutins, JO, puis chaque article " +
      "version par version.",
    status: "EN_CONSTRUCTION",
    skills: [level("DATA", 3), level("DEV", 2), level("PRODUCT", 2), level("INFRA", 1)],
    stack: ["Python", "dbt", "PostgreSQL", "FastAPI", "Preact"],
    highlights: ["Historique complet Assemblée, Sénat et DILA", "Diff d'article avant / après"],
    site: "legidata",
  },
  {
    slug: "fuel-watch",
    name: "Fuel Watch",
    tagline: "Je fais le plein aujourd'hui ou j'attends ?",
    pitch:
      "Les prix de toutes les stations de France rafraîchis toutes les 10 minutes, " +
      "avec une prévision nationale à 7 jours, dans un dashboard directement sur cette home.",
    status: "EN_LIGNE",
    skills: [
      level("DATA", 2),
      level("IA", 2),
      level("INFRA", 1),
      level("DEV", 1),
      level("PRODUCT", 1),
    ],
    stack: ["Python", "dbt", "PostgreSQL", "CloudNativePG", "MapLibre", "LightGBM", "MLflow"],
    highlights: [
      "Open data officiel chargé toutes les 10 min, historique depuis 2007",
      "Dashboard : carte, tendance, stations les moins chères autour de moi",
      "Prévision J+7 LightGBM, backtestée contre un modèle naïf, suivie dans MLflow",
    ],
    site: "fuel-watch",
  },
  {
    slug: "agent",
    name: "Agent + MCP",
    tagline: "L'IA branchée sur les deux jeux de données.",
    pitch:
      "Un chat qui répond aux questions sur Legidata et Fuel Watch avec un chiffre, " +
      "la requête lancée et les lignes sources, via deux serveurs MCP maison.",
    status: "EN_LIGNE",
    skills: [
      level("IA", 3),
      level("INFRA", 2),
      level("DEV", 2),
      level("DATA", 1),
      level("PRODUCT", 1),
    ],
    stack: ["TypeScript", "Ollama", "Qwen", "MCP", "Langfuse"],
    highlights: [
      "Chat sourcé sur la home",
      "Évals en CI : une PR qui fait baisser le score est bloquée",
    ],
  },
];
