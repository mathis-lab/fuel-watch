import type { FuelOverviewQuery } from "@/gql/graphql";
import { formatLongDay, formatPrice, formatShortDay } from "@/lib/fuel";

type Forecast = NonNullable<NonNullable<FuelOverviewQuery["fuelWatch"]>["forecast"]>;

// Erreur absolue moyenne en centimes par litre : l'unité où les écarts se lisent.
const cents = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const formatCents = (euros: number) => `${cents.format(euros * 100)} c`;
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / (values.length || 1);

/** Prévision J+7 du carburant et ce qu'elle vaut face au naïf (prix du jour reconduit). */
export function ForecastNote({ forecast }: { forecast: Forecast }) {
  const last = forecast.points.at(-1);
  const bt = forecast.backtest;
  const lgbm = mean(bt.map((b) => b.lightgbmMae));
  const naive = mean(bt.map((b) => b.naiveMae));
  const gain = naive > 0 ? Math.round(100 * (1 - lgbm / naive)) : null;

  return (
    <div className="flex flex-col gap-3 border-t pt-4 text-sm">
      <p className="leading-relaxed">
        <span className="font-medium">Prévision à 7 jours</span>
        {last && (
          <>
            {" "}
            : {formatPrice(last.value)} le {formatShortDay(last.day)}, entre {formatPrice(last.p10)}{" "}
            et {formatPrice(last.p90)} dans 8 cas sur 10.
          </>
        )}{" "}
        {forecast.model === "naif" ? (
          <>
            Le modèle servi est le naïf (le prix du jour, reconduit) : sur ce carburant, LightGBM se
            trompait davantage au backtest.
          </>
        ) : (
          <>
            Servie par LightGBM
            {gain != null && <>, qui fait {gain} % d'erreur en moins que le naïf au backtest</>}.
          </>
        )}
      </p>
      {bt.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-96 text-xs tabular-nums">
            <caption className="mb-1 text-left text-muted-foreground">
              Erreur moyenne par litre sur l'année écoulée (backtest mensuel, {bt[0]!.samples}{" "}
              prévisions par horizon)
            </caption>
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 text-left font-normal">Horizon</th>
                {bt.map((b) => (
                  <th key={b.horizon} className="py-1 text-right font-normal">
                    J+{b.horizon}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <th className="py-1 text-left font-normal">
                  LightGBM{forecast.model === "lightgbm" && " (servi)"}
                </th>
                {bt.map((b) => (
                  <td key={b.horizon} className="py-1 text-right">
                    {formatCents(b.lightgbmMae)}
                  </td>
                ))}
              </tr>
              <tr>
                <th className="py-1 text-left font-normal">
                  Naïf{forecast.model === "naif" && " (servi)"}
                </th>
                {bt.map((b) => (
                  <td key={b.horizon} className="py-1 text-right">
                    {formatCents(b.naiveMae)}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Depuis la médiane du {formatLongDay(forecast.origin)} · modèle v{forecast.version} du
        registre MLflow, recalculé chaque matin, réentraîné chaque semaine.
      </p>
    </div>
  );
}
