import { LocateFixed } from "lucide-react";
import { useQuery } from "urql";
import { Button } from "@/components/ui/button";
import type { Fuel } from "@/gql/graphql";
import { FuelNearQuery } from "@/graphql/fuel";
import { formatAgo, formatGap, formatPrice } from "@/lib/fuel";
import type { Point } from "./station-map";

const distance = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });

/** Les stations les moins chères à moins de 10 km du centre de la carte. */
export function NearList({
  fuel,
  center,
  onLocate,
  onSelect,
}: {
  fuel: Fuel;
  center: Point | null;
  onLocate: () => void;
  onSelect: (stationId: string) => void;
}) {
  const [{ data, fetching }] = useQuery({
    query: FuelNearQuery,
    variables: { fuel, latitude: center?.latitude ?? 0, longitude: center?.longitude ?? 0 },
    pause: center === null,
  });
  const stations = data?.fuelWatch?.cheapestNear ?? [];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium">Les moins chères autour</h3>
        <Button size="sm" variant="outline" onClick={onLocate}>
          <LocateFixed />
          Autour de moi
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        À moins de 10 km du centre de la carte, hors ruptures. Écart à la médiane locale.
      </p>
      {fetching && stations.length === 0 && (
        <p className="text-sm text-muted-foreground">Recherche…</p>
      )}
      {!fetching && center && stations.length === 0 && (
        <p className="text-sm text-muted-foreground">Aucune station ici : zoomez sur une ville.</p>
      )}
      <ol className="flex flex-col divide-y">
        {stations.map((s) => (
          <li key={s.stationId}>
            <button
              type="button"
              className="flex w-full items-baseline gap-3 py-2 text-left text-sm hover:bg-accent/60"
              onClick={() => onSelect(s.stationId)}
            >
              <span className="font-mono font-medium tabular-nums">{formatPrice(s.price)}</span>
              <span className="min-w-0 flex-1 truncate">
                {s.city ?? "—"}
                {s.roadType === "autoroute" && (
                  <span className="text-muted-foreground"> · autoroute</span>
                )}
                <span className="block text-xs text-muted-foreground">
                  {distance.format(s.distanceKm ?? 0)} km · {formatAgo(s.updatedAt)}
                </span>
              </span>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {formatGap(s.localGap)}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
