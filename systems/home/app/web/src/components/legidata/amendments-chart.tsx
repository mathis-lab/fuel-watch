import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { type ChartConfig, ChartContainer, ChartTooltipContent } from "@/components/ui/chart";
import type { LegidataQuery } from "@/gql/graphql";
import { formatCount } from "@/lib/format";

type Year = NonNullable<LegidataQuery["legidata"]>["amendmentsByYear"][number];

const config = {
  an: { label: "Assemblée", color: "var(--primary)" },
  senat: { label: "Sénat", color: "var(--muted-foreground)" },
} satisfies ChartConfig;

/** Une barre par année, empilée par assemblée : une ligne de l'API par (année, assemblée). */
export function toYearRows(years: Year[]) {
  const rows = new Map<number, { year: string; an: number; senat: number }>();
  for (const y of years) {
    const row = rows.get(y.year) ?? { year: String(y.year), an: 0, senat: 0 };
    if (y.chamber === "AN") row.an += y.count;
    else row.senat += y.count;
    rows.set(y.year, row);
  }
  return [...rows.entries()].sort(([a], [b]) => a - b).map(([, row]) => row);
}

/** Amendements déposés chaque année, Assemblée et Sénat. */
export function AmendmentsChart({ years }: { years: Year[] }) {
  return (
    <ChartContainer config={config} className="aspect-auto h-64">
      <BarChart data={toYearRows(years)} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="year" tickLine={false} axisLine={false} minTickGap={16} />
        <YAxis
          width={44}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)} k` : String(v))}
        />
        <Tooltip
          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
          content={({ active, payload, label }) => (
            <ChartTooltipContent
              active={active}
              payload={payload}
              label={label}
              config={config}
              valueFormatter={(v) => formatCount(Number(v))}
            />
          )}
        />
        <Bar dataKey="senat" stackId="a" fill="var(--color-senat)" isAnimationActive={false} />
        <Bar
          dataKey="an"
          stackId="a"
          fill="var(--color-an)"
          radius={[3, 3, 0, 0]}
          isAnimationActive={false}
        />
      </BarChart>
    </ChartContainer>
  );
}
