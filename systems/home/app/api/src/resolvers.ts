import type { Link, Resolvers } from "./__generated__/resolvers-types.js";
import { AgentEvent, Subscription } from "./agent/resolvers.js";
import type { Config } from "./config.js";
import { profile } from "./content/profile.js";
import { projects, type ProjectEntry } from "./content/projects.js";
import { FuelWatch, Station } from "./fuel/resolvers.js";
import { Legidata } from "./legidata/resolvers.js";

function siteLinks(entry: ProjectEntry, config: Config): Link[] {
  switch (entry.site) {
    case "legidata":
      // La section technique est sur la home ; le site, à part, n'est lié que s'il est configuré.
      return [
        { label: "Comment c'est fait", url: "#legidata" },
        ...(config.legidataUrl ? [{ label: "Voir le site", url: config.legidataUrl }] : []),
      ];
    case "fuel-watch":
      // Pas de site à part : le dashboard est plus bas sur la home.
      return config.fuelDb ? [{ label: "Voir le dashboard", url: "#fuel-watch" }] : [];
    case undefined:
      return [];
  }
}

export const resolvers: Resolvers = {
  Query: {
    profile: () => profile,
    projects: (_parent, { skill }) =>
      skill ? projects.filter((p) => p.skills.some((s) => s.skill === skill)) : projects,
    project: (_parent, { slug }) => projects.find((p) => p.slug === slug) ?? null,
    fuelWatch: (_parent, _args, { fuel }) => (fuel ? {} : null),
    legidata: (_parent, _args, { legidata }) => (legidata ? {} : null),
    agent: (_parent, _args, { agent }) => (agent ? agent.status() : null),
  },
  Project: {
    links: (entry, _args, { config }): Link[] => siteLinks(entry, config),
  },
  FuelWatch,
  Station,
  Legidata,
  Subscription,
  AgentEvent,
};
