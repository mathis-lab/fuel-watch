// Adapté du composant chart de shadcn/ui (new-york) : conteneur qui donne à Recharts les
// couleurs du thème (variables --color-<série>) et une infobulle aux styles de la home. Version
// réduite écrite sans le registre shadcn (ui.shadcn.com injoignable depuis l'environnement de
// dev) : ChartContainer + ChartTooltipContent, sans légende ni thèmes multiples.
import type * as React from "react";
import { ResponsiveContainer } from "recharts";
import { cn } from "@/lib/utils";

export type ChartConfig = Record<string, { label: string; color: string }>;

function ChartContainer({
  config,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  config: ChartConfig;
  children: React.ComponentProps<typeof ResponsiveContainer>["children"];
}) {
  const style = Object.fromEntries(
    Object.entries(config).map(([key, { color }]) => [`--color-${key}`, color]),
  ) as React.CSSProperties;
  return (
    <div
      data-slot="chart"
      className={cn(
        "aspect-video w-full text-xs [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground [&_.recharts-cartesian-grid_line]:stroke-border/60",
        className,
      )}
      style={style}
      {...props}
    >
      <ResponsiveContainer>{children}</ResponsiveContainer>
    </div>
  );
}

type TooltipEntry = { dataKey?: unknown; value?: unknown; color?: string };

function ChartTooltipContent({
  active,
  payload,
  label,
  config,
  labelFormatter,
  valueFormatter,
}: {
  active?: boolean;
  payload?: readonly TooltipEntry[];
  label?: string | number;
  config: ChartConfig;
  labelFormatter?: (label: string) => string;
  valueFormatter?: (value: unknown, key: string) => string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="grid min-w-36 gap-1.5 rounded-lg border bg-card px-2.5 py-1.5 text-xs shadow-xl">
      {label != null && (
        <div className="font-medium">{labelFormatter ? labelFormatter(String(label)) : label}</div>
      )}
      {payload.map((entry) => {
        const key = String(entry.dataKey ?? "");
        const item = config[key];
        if (!item) return null;
        return (
          <div key={key} className="flex items-center gap-2">
            <span className="size-2 rounded-[2px]" style={{ background: `var(--color-${key})` }} />
            <span className="text-muted-foreground">{item.label}</span>
            <span className="ml-auto font-mono tabular-nums">
              {valueFormatter ? valueFormatter(entry.value, key) : String(entry.value)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export { ChartContainer, ChartTooltipContent };
