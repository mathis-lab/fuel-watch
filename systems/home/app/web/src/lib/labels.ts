import type { ProjectStatus, Skill } from "@/gql/graphql";

export const skillLabels: Record<Skill, string> = {
  INFRA: "Infra",
  DEV: "Dev",
  DATA: "Data",
  IA: "IA",
  PRODUCT: "Produit",
};

export const skills = Object.keys(skillLabels) as Skill[];

export const statusLabels: Record<ProjectStatus, string> = {
  EN_LIGNE: "En ligne",
  EN_CONSTRUCTION: "En construction",
  PREVU: "Prévu",
};
