import { ArrowLeft } from "lucide-react";
import { CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from "recharts";
import { useQuery } from "urql";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { type ChartConfig, ChartContainer, ChartTooltipContent } from "@/components/ui/chart";
import type { Fuel } from "@/gql/graphql";
import { FuelStationQuery } from "@/graphql/fuel";
import {
  formatAgo,
  formatGap,
  formatLongDay,
  formatPrice,
  formatShortDay,
  fuelLabels,
} from "@/lib/fuel";
import { cn } from "@/lib/utils";

const config = {
  price: { label: "Prix", color: "var(--primary)" },
} satisfies ChartConfig;

/** Une station : ses prix en vigueur et 90 jours du carburant choisi. */
export function StationPanel({
  id,
  fuel,
  onClose,
}: {
  id: string;
  fuel: Fuel;
  onClose: () => void;
}) {
  const [{ data, fetching }] = useQuery({
    query: FuelStationQuery,
    variables: { id, fuel, days: 90 },
  });
  const station = data?.fuelWatch?.station;

  return (
    <div className="flex flex-col gap-3">
      <Button size="sm" variant="ghost" className="self-start" onClick={onClose}>
        <ArrowLeft />
        Stations autour
      </Button>
      {fetching && !station && <p className="text-sm text-muted-foreground">Chargement…</p>}
      {!fetching && !station && (
        <p className="text-sm text-muted-foreground">Station introuvable.</p>
      )}
      {station && (
        <>
          <div>
            <h3 className="font-medium">{station.address ?? "Adresse inconnue"}</h3>
            <p className="text-sm text-muted-foreground">
              {[station.postcode, station.city].filter(Boolean).join(" ")}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {station.roadType === "autoroute" && <Badge variant="secondary">Autoroute</Badge>}
              {station.open24h && <Badge variant="secondary">Automate 24/24</Badge>}
            </div>
          </div>
          <table className="w-full text-sm">
            <tbody className="divide-y">
              {station.prices.map((p) => (
                <tr key={p.fuel} className={cn(p.fuel === fuel && "font-medium")}>
                  <td className="py-1.5">{fuelLabels[p.fuel]}</td>
                  <td className="py-1.5 text-right font-mono tabular-nums">
                    {p.outOfStock ? (
                      <span className="text-red-600 dark:text-red-400">rupture</span>
                    ) : (
                      formatPrice(p.price)
                    )}
                  </td>
                  <td className="py-1.5 text-right font-mono text-xs tabular-nums text-muted-foreground">
                    {formatGap(p.localGap)}
                  </td>
                  <td className="py-1.5 text-right text-xs text-muted-foreground">
                    {formatAgo(p.updatedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {station.history.length > 1 && (
            <>
              <p className="text-xs text-muted-foreground">
                {fuelLabels[fuel]} dans cette station, 90 derniers jours
              </p>
              <ChartContainer config={config} className="aspect-auto h-40">
                <LineChart data={station.history} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis
                    dataKey="day"
                    tickLine={false}
                    axisLine={false}
                    minTickGap={40}
                    tickFormatter={formatShortDay}
                  />
                  <YAxis
                    width={44}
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
                        valueFormatter={(v) => formatPrice(v as number)}
                      />
                    )}
                  />
                  <Line
                    dataKey="price"
                    type="stepAfter"
                    stroke="var(--color-price)"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ChartContainer>
            </>
          )}
        </>
      )}
    </div>
  );
}
