import { Area, CartesianGrid, ComposedChart, Line, Tooltip, XAxis, YAxis } from "recharts";
import { type ChartConfig, ChartContainer, ChartTooltipContent } from "@/components/ui/chart";
import type { FuelOverviewQuery } from "@/gql/graphql";
import { formatLongDay, formatMonth, formatPrice, formatShortDay } from "@/lib/fuel";

type Overview = NonNullable<FuelOverviewQuery["fuelWatch"]>;
type Day = Overview["trend"][number];
type Forecast = NonNullable<Overview["forecast"]>;

const config = {
  median: { label: "Médiane", color: "var(--primary)" },
  range: { label: "80 % des stations", color: "var(--muted-foreground)" },
  forecast: { label: "Prévision", color: "var(--primary)" },
  interval: { label: "Intervalle à 80 %", color: "var(--primary)" },
} satisfies ChartConfig;

type Row = {
  day: string;
  median?: number;
  range?: [number, number];
  forecast?: number;
  interval?: [number, number];
};

const priceOrRange = (value: unknown) =>
  Array.isArray(value)
    ? `${formatPrice(value[0] as number)} – ${formatPrice(value[1] as number)}`
    : formatPrice(value as number);

/** Historique et prévision sur un même axe : la prévision part de la médiane du jour d'origine. */
function rows(trend: Day[], forecast: Forecast | null | undefined): Row[] {
  const byDay = new Map<string, Row>(
    trend.map((d) => [d.day, { day: d.day, median: d.median, range: [d.d1, d.d9] }]),
  );
  if (forecast) {
    const origin = byDay.get(forecast.origin);
    if (origin?.median != null) origin.forecast = origin.median;
    for (const p of forecast.points) {
      const row = byDay.get(p.day) ?? { day: p.day };
      row.forecast = p.value;
      row.interval = [p.p10, p.p90];
      byDay.set(p.day, row);
    }
  }
  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** Médiane nationale du carburant, bande des déciles 1 à 9, et prévision J+1..J+7. */
export function TrendChart({
  days,
  trend,
  forecast,
}: {
  days: number;
  trend: Day[];
  forecast?: Forecast | null;
}) {
  const data = rows(trend, forecast);
  return (
    <ChartContainer config={config} className="aspect-auto h-72">
      <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="day"
          tickLine={false}
          axisLine={false}
          minTickGap={40}
          tickFormatter={days <= 90 ? formatShortDay : formatMonth}
        />
        <YAxis
          width={48}
          tickLine={false}
          axisLine={false}
          domain={["auto", "auto"]}
          tickFormatter={(v: number) => v.toFixed(2)}
        />
        <Tooltip
          content={({ active, payload, label }) => (
            <ChartTooltipContent
              active={active}
              payload={payload}
              label={label}
              config={config}
              labelFormatter={formatLongDay}
              valueFormatter={priceOrRange}
            />
          )}
        />
        <Area
          dataKey="range"
          type="monotone"
          stroke="none"
          fill="var(--color-range)"
          fillOpacity={0.18}
          isAnimationActive={false}
        />
        <Area
          dataKey="interval"
          type="monotone"
          stroke="none"
          fill="var(--color-interval)"
          fillOpacity={0.15}
          isAnimationActive={false}
        />
        <Line
          dataKey="median"
          type="monotone"
          stroke="var(--color-median)"
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
        <Line
          dataKey="forecast"
          type="monotone"
          stroke="var(--color-forecast)"
          strokeWidth={2}
          strokeDasharray="4 3"
          dot={false}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ChartContainer>
  );
}
