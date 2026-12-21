import { ArrowDown, ArrowRight, ArrowUpRight } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useQuery } from "urql";
import { Kpi } from "@/components/kpi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { LegidataQuery as LegidataData } from "@/gql/graphql";
import { LegidataQuery } from "@/graphql/legidata";
import { formatAgo, formatCount, formatDay } from "@/lib/format";
import {
  night,
  ops,
  pipeline,
  problems,
  sources,
  stack,
  staleAfterHours,
  uses,
} from "@/lib/legidata";
import { lineageCaption, lineageSource, lineageTests } from "@/lib/legidata-lineage";
import { cn } from "@/lib/utils";
import { AmendmentsChart, toYearRows } from "./amendments-chart";
import { LineageDiagram } from "./lineage-diagram";

type Live = NonNullable<LegidataData["legidata"]>;

const percent = new Intl.NumberFormat("fr-FR", { style: "percent", maximumFractionDigits: 0 });

function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      {children && <p className="max-w-3xl text-sm text-muted-foreground">{children}</p>}
    </div>
  );
}

/** Dossiers par statut, en barres proportionnelles au plus fréquent. */
function Statuses({ statuses }: { statuses: Live["statuses"] }) {
  const max = Math.max(1, ...statuses.map((s) => s.count));
  return (
    <ul className="flex flex-col gap-2.5">
      {statuses.map((s) => (
        <li key={s.status} className="flex flex-col gap-1 text-sm">
          <div className="flex justify-between gap-2">
            <span className="first-letter:uppercase">{s.status}</span>
            <span className="tabular-nums text-muted-foreground">{formatCount(s.count)}</span>
          </div>
          <div className="h-1.5 rounded-full bg-muted">
            <div
              className={cn(
                "h-full rounded-full",
                s.status === "promulgué" ? "bg-success" : "bg-foreground/70",
              )}
              style={{ width: `${(s.count / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Sources chargées. Avec les chiffres live : dernier chargement réussi de chacune, en retard
 * au-delà du seuil de l'alerte ; sans eux, la seule liste du registre.
 */
function Sources({ imports }: { imports: Live["imports"] | undefined }) {
  // Instant de référence figé au montage : le rendu reste pur (une page se recharge).
  const [now] = useState(Date.now);
  if (!imports) {
    return (
      <ul className="flex flex-col divide-y text-sm">
        {Object.entries(sources).map(([key, source]) => (
          <li key={key} className="flex flex-col py-2 first:pt-0 last:pb-0">
            <span className="font-medium">{`${source.name} · ${source.publisher}`}</span>
            <span className="text-xs text-muted-foreground">{source.content}</span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="flex flex-col divide-y text-sm">
      {imports.map((i) => {
        const source = sources[i.source];
        const age = i.lastSuccessAt ? now - new Date(i.lastSuccessAt).getTime() : Infinity;
        const fresh = age < staleAfterHours * 3_600_000;
        return (
          <li key={i.source} className="flex items-start gap-3 py-2 first:pt-0 last:pb-0">
            <span
              className={cn(
                "mt-1.5 size-2 shrink-0 rounded-full",
                fresh ? "bg-success" : "bg-warning",
              )}
              aria-label={fresh ? "à jour" : "en retard"}
            />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">
                {source ? `${source.name} · ${source.publisher}` : i.source}
              </span>
              {source && <span className="text-xs text-muted-foreground">{source.content}</span>}
            </div>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {formatAgo(i.lastSuccessAt, now)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function LiveFigures({ live }: { live: Live }) {
  const promulgated = live.statuses.find((s) => s.status === "promulgué")?.count ?? 0;
  const dated = live.amendmentsByYear.reduce((n, y) => n + y.count, 0);
  const adopted = live.amendmentsByYear.reduce((n, y) => n + y.adopted, 0);
  const rows = toYearRows(live.amendmentsByYear);
  // Années sans un amendement de l'AN entre sa première et sa dernière : jeux encore en reprise.
  const anYears = rows.filter((r) => r.an > 0).map((r) => Number(r.year));
  const anGaps = rows.filter(
    (r) =>
      r.an === 0 && Number(r.year) > Math.min(...anYears) && Number(r.year) < Math.max(...anYears),
  );

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Kpi
          label="Dossiers législatifs"
          value={formatCount(live.dossiers)}
          detail={`${formatCount(promulgated)} promulgués`}
        />
        <Kpi label="Lois publiées au JO" value={formatCount(live.laws)} detail="DILA, JORF" />
        <Kpi
          label="Amendements"
          value={formatCount(live.amendments)}
          detail={dated ? `${percent.format(adopted / dated)} adoptés` : undefined}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Amendements déposés par an</CardTitle>
            <CardDescription>
              Assemblée et Sénat, séance et commission.
              {anGaps.length > 0 &&
                ` Années sans amendement de l'Assemblée : jeux de ces législatures encore en reprise.`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AmendmentsChart years={live.amendmentsByYear} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Dossiers par statut</CardTitle>
            <CardDescription>Promulgué dès qu'une loi du JO est reliée au dossier.</CardDescription>
          </CardHeader>
          <CardContent>
            <Statuses statuses={live.statuses} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}

/** Legidata : ce que le projet permet, ses chiffres live et la technique derrière. */
export function LegidataSection() {
  const [{ data, error }] = useQuery({ query: LegidataQuery });
  const live = data?.legidata;
  // API Legidata non configurée sur cette instance : la partie technique reste, sans chiffres.
  const unplugged = data !== undefined && !live && !error;
  const site = data?.project?.links.find((l) => !l.url.startsWith("#"));

  return (
    <section id="legidata" className="flex scroll-mt-8 flex-col gap-8">
      <div className="flex flex-col gap-3">
        <h2 className="text-2xl font-semibold tracking-tight">Legidata</h2>
        <p className="max-w-3xl leading-relaxed text-muted-foreground">
          Tout ce qui passe au Parlement, relié au droit qui en sort : dossiers de l'Assemblée et du
          Sénat, amendements et leur sort, promulgation au Journal officiel, puis chaque article
          version par version. Construit uniquement depuis les sources officielles, rechargé chaque
          nuit, avec tout l'historique que chacune publie.
        </p>
        {site && (
          <div>
            <Button variant="outline" size="sm" asChild>
              <a href={site.url} target="_blank" rel="noreferrer">
                {site.label}
                <ArrowUpRight />
              </a>
            </Button>
          </div>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {uses.map((u) => (
          <div key={u.title} className="flex flex-col gap-1.5 rounded-lg border px-4 py-3">
            <span className="font-medium">{u.title}</span>
            <p className="text-sm leading-relaxed text-muted-foreground">{u.text}</p>
          </div>
        ))}
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Les chiffres de Legidata ne répondent pas : {error.message}
        </p>
      )}
      {unplugged && (
        <p className="text-sm text-muted-foreground">
          Les chiffres live ne sont pas encore branchés sur cette instance de la home.
        </p>
      )}
      {live && <LiveFigures live={live} />}

      <div className="flex flex-col gap-4">
        <Heading title="Architecture">
          Brut d'abord, liaison ensuite : rien n'est transformé au chargement, toute correspondance
          entre sources se fait dans dbt, testée.
        </Heading>
        <ol className="grid gap-2 lg:grid-cols-[repeat(5,minmax(0,1fr))] lg:gap-0">
          {pipeline.map((p, i) => (
            <li key={p.step} className="flex items-stretch gap-0 max-lg:flex-col lg:items-center">
              <div className="flex h-full flex-1 flex-col gap-1.5 rounded-lg border bg-card px-4 py-3">
                <span className="text-xs text-muted-foreground tabular-nums">{i + 1}</span>
                <span className="font-medium">{p.step}</span>
                <code className="font-mono text-xs break-words text-muted-foreground">
                  {p.command}
                </code>
                <p className="text-sm leading-relaxed">{p.text}</p>
              </div>
              {i < pipeline.length - 1 && (
                <span className="flex justify-center text-muted-foreground max-lg:pt-2 lg:px-1">
                  <ArrowDown className="size-4 lg:hidden" aria-hidden />
                  <ArrowRight className="size-4 max-lg:hidden" aria-hidden />
                </span>
              )}
            </li>
          ))}
        </ol>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Lignage des données</CardTitle>
          <CardDescription>
            {`${lineageCaption} ${lineageTests} Relevé dans ${lineageSource.repo} au commit `}
            <span className="font-mono">{lineageSource.commit}</span>
            {` (${formatDay(lineageSource.date)}).`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <LineageDiagram />
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Une nuit de CronJobs</CardTitle>
            <CardDescription>
              Heure de Paris. L'archivage n'a pas accès à la base, le chargement n'a pas accès à
              internet.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="relative flex flex-col gap-3 border-l pl-5">
              {night.map((n) => (
                <li key={n.at} className="relative flex gap-3 text-sm">
                  <span className="absolute -left-[1.53rem] top-1.5 size-2 rounded-full bg-foreground/70" />
                  <span className="w-14 shrink-0 font-mono text-xs leading-5 tabular-nums text-muted-foreground">
                    {n.at}
                  </span>
                  <span>{n.what}</span>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Sources</CardTitle>
            <CardDescription>
              {live
                ? `Dernier chargement réussi de chacune ; en retard au-delà de ${staleAfterHours} h, comme l'alerte.`
                : "Les huit jeux chargés, de trois éditeurs officiels."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Sources imports={live?.imports} />
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col gap-4">
        <Heading title="Ce qui a été dur">
          Les vrais problèmes du projet, et comment le code y répond.
        </Heading>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {problems.map((p) => (
            <div key={p.title} className="flex flex-col gap-1.5 rounded-lg border px-4 py-3">
              <span className="font-medium">{p.title}</span>
              <p className="text-sm leading-relaxed text-muted-foreground">{p.text}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="flex flex-col gap-3">
          <Heading title="Infra et exploitation" />
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed">
            {ops.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-3">
          <Heading title="Stack" />
          {stack.map((g) => (
            <div key={g.group} className="flex flex-col gap-1.5">
              <span className="text-xs text-muted-foreground">{g.group}</span>
              <div className="flex flex-wrap gap-1.5">
                {g.items.map((item) => (
                  <Badge key={item} variant="secondary">
                    {item}
                  </Badge>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
