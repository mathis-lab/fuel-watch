import { ArrowUpRight } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useQuery } from "urql";
import { ChatSection } from "@/components/chat/chat-section";
import { ProjectCard } from "@/components/project-card";
import { Button } from "@/components/ui/button";
import type { Skill } from "@/gql/graphql";
import { HomeQuery } from "@/graphql/home";
import { skillLabels, skills } from "@/lib/labels";

// MapLibre et Recharts pèsent ~1 Mo : sections chargées à part, après les cartes de projets.
const LegidataSection = lazy(() =>
  import("@/components/legidata/legidata-section").then((m) => ({ default: m.LegidataSection })),
);
const FuelWatchSection = lazy(() =>
  import("@/components/fuel/fuel-watch-section").then((m) => ({ default: m.FuelWatchSection })),
);

export function App() {
  const [skill, setSkill] = useState<Skill | null>(null);
  const [{ data, fetching, error }] = useQuery({ query: HomeQuery, variables: { skill } });

  return (
    <div className="mx-auto flex min-h-svh max-w-6xl flex-col gap-10 px-4 py-12 sm:px-6">
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {data?.profile.name ?? "Portfolio"}
        </h1>
        {data && (
          <>
            <p className="text-lg text-muted-foreground">{data.profile.headline}</p>
            <p className="max-w-3xl leading-relaxed">{data.profile.summary}</p>
            <nav className="flex flex-wrap gap-2" aria-label="Profils">
              {data.profile.links.map((link) => (
                <Button key={link.url} variant="outline" size="sm" asChild>
                  <a href={link.url} target="_blank" rel="noreferrer">
                    {link.label}
                    <ArrowUpRight />
                  </a>
                </Button>
              ))}
            </nav>
          </>
        )}
      </header>

      <main className="flex flex-col gap-6">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrer par domaine">
          <Button
            size="sm"
            variant={skill === null ? "default" : "outline"}
            onClick={() => setSkill(null)}
          >
            Tout
          </Button>
          {skills.map((s) => (
            <Button
              key={s}
              size="sm"
              variant={skill === s ? "default" : "outline"}
              aria-pressed={skill === s}
              onClick={() => setSkill(s)}
            >
              {skillLabels[s]}
            </Button>
          ))}
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            L'API ne répond pas : {error.message}
          </p>
        )}
        {fetching && !data && <p className="text-sm text-muted-foreground">Chargement…</p>}

        <section className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {data?.projects.map((project) => (
            <ProjectCard key={project.slug} project={project} />
          ))}
        </section>

        <ChatSection />

        <Suspense fallback={null}>
          <LegidataSection />
        </Suspense>

        <Suspense fallback={null}>
          <FuelWatchSection />
        </Suspense>
      </main>

      <footer className="mt-auto text-sm text-muted-foreground">
        Tout tourne sur mon cluster Kubernetes. L'API de cette page est explorable sur{" "}
        <a className="underline underline-offset-4" href="/graphql">
          /graphql
        </a>
        .
      </footer>
    </div>
  );
}
