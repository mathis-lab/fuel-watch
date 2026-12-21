import { useState } from "react";
import { useQuery } from "urql";
import { Kpi } from "@/components/kpi";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Fuel } from "@/gql/graphql";
import { FuelOverviewQuery } from "@/graphql/fuel";
import {
  formatAgo,
  formatCount,
  formatGap,
  formatLongDay,
  formatPrice,
  fuelLabels,
  fuels,
} from "@/lib/fuel";
import { ForecastNote } from "./forecast-note";
import { NearList } from "./near-list";
import { type Point, StationMap } from "./station-map";
import { StationPanel } from "./station-panel";
import { TrendChart } from "./trend-chart";

const periods = [
  { label: "30 j", days: 30 },
  { label: "90 j", days: 90 },
  { label: "1 an", days: 365 },
  { label: "5 ans", days: 1826 },
  { label: "Depuis 2007", days: 7300 },
];

/** Dashboard Fuel Watch : chiffres nationaux, tendance, carte et stations. */
export function FuelWatchSection() {
  const [fuel, setFuel] = useState<Fuel>("GAZOLE");
  const [days, setDays] = useState(90);
  const [center, setCenter] = useState<Point | null>(null);
  const [focus, setFocus] = useState<Point | null>(null);
  const [station, setStation] = useState<string | null>(null);
  const [locateError, setLocateError] = useState<string | null>(null);
  const [{ data, error }] = useQuery({ query: FuelOverviewQuery, variables: { fuel, days } });

  const fw = data?.fuelWatch;
  // Home lancée sans le Secret fuel-pg-home : l'API répond `fuelWatch: null`.
  const unplugged = data !== undefined && !fw;
  const national = fw?.national.find((n) => n.fuel === fuel);
  const weekGap =
    national?.median != null && national.weekAgoMedian != null
      ? national.median - national.weekAgoMedian
      : null;

  const locate = () => {
    setLocateError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => setFocus({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
      () => setLocateError("Position refusée : déplacez la carte à la main."),
      { maximumAge: 600_000, timeout: 10_000 },
    );
  };

  return (
    <section id="fuel-watch" className="flex scroll-mt-8 flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-semibold tracking-tight">Fuel Watch</h2>
        <p className="max-w-3xl leading-relaxed text-muted-foreground">
          Le prix des carburants dans toutes les stations de France, depuis l'open data officiel
          (prix-carburants.gouv.fr), rechargé toutes les 10 minutes et historisé depuis 2007.
        </p>
        {fw && (
          <p className="text-xs text-muted-foreground">
            {fw.status.lastSnapshotAt
              ? `Dernier relevé ${formatAgo(fw.status.lastSnapshotAt)}`
              : `Dernier prix publié ${formatAgo(fw.status.lastPriceAt)}`}
            {fw.status.firstDay && <> · historique depuis le {formatLongDay(fw.status.firstDay)}</>}
          </p>
        )}
      </div>

      {unplugged && (
        <p className="text-sm text-muted-foreground">
          Les données ne sont pas encore branchées sur cette instance de la home.
        </p>
      )}

      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Les données Fuel Watch ne répondent pas : {error.message}
        </p>
      )}

      {!unplugged && (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Carburant">
            {fuels.map((f) => (
              <Button
                key={f}
                size="sm"
                variant={fuel === f ? "default" : "outline"}
                aria-pressed={fuel === f}
                onClick={() => setFuel(f)}
              >
                {fuelLabels[f]}
              </Button>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <Kpi
              label={`${fuelLabels[fuel]}, médiane nationale`}
              value={formatPrice(national?.median)}
              detail={weekGap == null ? undefined : `${formatGap(weekGap)} en 7 jours`}
            />
            <Kpi
              label="Stations qui publient"
              value={fw ? formatCount(national?.stations ?? 0) : "—"}
              detail={fw ? `${formatCount(fw.status.activeStations)} tous carburants` : undefined}
            />
            <Kpi
              label="Changements de prix en base"
              value={fw ? formatCount(fw.status.historicalPrices) : "—"}
              detail={fw ? `${formatCount(fw.status.currentPrices)} prix en vigueur` : undefined}
            />
          </div>

          <Card>
            <CardHeader className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex flex-col gap-1.5">
                <CardTitle>Prix en France</CardTitle>
                <CardDescription>
                  Médiane des stations et bande où se trouvent 80 % d'entre elles ; en pointillé, la
                  prévision des 7 prochains jours.
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Période">
                {periods.map((p) => (
                  <Button
                    key={p.days}
                    size="sm"
                    variant={days === p.days ? "secondary" : "ghost"}
                    aria-pressed={days === p.days}
                    onClick={() => setDays(p.days)}
                  >
                    {p.label}
                  </Button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {fw && fw.trend.length > 0 ? (
                <TrendChart days={days} trend={fw.trend} forecast={fw.forecast} />
              ) : (
                <p className="flex h-72 items-center justify-center text-sm text-muted-foreground">
                  {fw
                    ? "Pas encore d'historique : la reprise depuis 2007 est en cours."
                    : "Chargement…"}
                </p>
              )}
              {fw?.forecast && <ForecastNote forecast={fw.forecast} />}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Carte des stations</CardTitle>
              <CardDescription>Cliquez sur une station pour voir ses prix.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <StationMap fuel={fuel} focus={focus} onSelect={setStation} onMove={setCenter} />
              <div className="flex flex-col gap-2">
                {locateError && <p className="text-xs text-muted-foreground">{locateError}</p>}
                {station ? (
                  <StationPanel id={station} fuel={fuel} onClose={() => setStation(null)} />
                ) : (
                  <NearList fuel={fuel} center={center} onLocate={locate} onSelect={setStation} />
                )}
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </section>
  );
}
