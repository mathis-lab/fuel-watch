"""Backtest, choix du modèle, entraînement final et prévision du jour.

Backtest « à origine glissante » sur les `jours` derniers jours : l'année est coupée en mois ;
pour chaque mois, LightGBM est entraîné sur ce qui était connu avant son premier jour (cible
comprise : jour_cible < début du mois), puis prévoit chaque origine du mois. Le naïf prédit
« pas de variation ». On compare l'erreur absolue moyenne (MAE, en €/l) par horizon.

Le choix se fait par carburant : LightGBM est publié pour un carburant s'il y bat le naïf en
moyenne sur les 7 horizons ; sinon c'est le naïf (au premier backtest de prod, GPLc et E85 :
séries plates, que LightGBM bruite). La home dit lequel sert.
"""

from dataclasses import dataclass
from typing import Any

import lightgbm as lgb
import numpy as np
import pandas as pd

from fuelforecast.features import HORIZONS, design
from fuelforecast.model import fit, predict_delta

MIN_TRAIN = 1000
QUANTILES = (0.1, 0.9)


@dataclass(frozen=True)
class Resultat:
    backtest: pd.DataFrame  # une ligne par origine, carburant, horizon
    metriques: pd.DataFrame  # carburant (et `tous`) × horizon : n, mae_modele, mae_naif
    choix: dict[str, str]  # carburant → lightgbm | naif
    quantiles: dict[str, dict[str, list[float]]]  # carburant → horizon → [q10, q90] des erreurs


def _bornes(origines: pd.Series, jours: int) -> list[pd.Timestamp]:
    last = origines.max()
    start = (last - pd.Timedelta(days=jours)).normalize()
    months = pd.date_range(start, last, freq="MS")
    bornes = [start, *[m for m in months if m > start], last + pd.Timedelta(days=1)]
    return bornes


def backtest(p: pd.DataFrame, cal: pd.DataFrame, jours: int) -> Resultat:
    bornes = _bornes(p.loc[p["y"].notna(), "origine"], jours)
    parts = []
    for h in HORIZONS:
        d = design(p, cal, h).dropna(subset=["y", "delta"])
        for a, b in zip(bornes[:-1], bornes[1:], strict=True):
            train = d[d["jour_cible"] < a]
            test = d[(d["origine"] >= a) & (d["origine"] < b)]
            if test.empty or len(train) < MIN_TRAIN:
                continue
            pred = predict_delta(fit(train), test)
            parts.append(
                test[["origine", "carburant", "horizon", "y", "delta"]].assign(pred=pred.to_numpy())
            )
    if not parts:
        raise ValueError("backtest impossible : pas assez d'historique")
    bt = pd.concat(parts, ignore_index=True)
    bt["err_modele"] = bt["delta"] - bt["pred"]
    bt["err_naif"] = bt["delta"]
    metriques = _metriques(bt)
    par = metriques[metriques["carburant"] != "tous"].groupby("carburant")[
        ["mae_modele", "mae_naif"]
    ]
    moy = par.mean()
    choix = {
        str(c): "lightgbm" if r["mae_modele"] < r["mae_naif"] else "naif" for c, r in moy.iterrows()
    }
    # Bornes : quantiles des erreurs du modèle publié, par carburant et horizon.
    bt["err_publie"] = bt["err_naif"].where(bt["carburant"].map(choix) == "naif", bt["err_modele"])
    quantiles = {
        str(c): {
            str(h): [float(q) for q in np.quantile(gh["err_publie"], QUANTILES)]
            for h, gh in g.groupby("horizon")
        }
        for c, g in bt.groupby("carburant")
    }
    return Resultat(bt, metriques, choix, quantiles)


def _metriques(bt: pd.DataFrame) -> pd.DataFrame:
    def agg(g: pd.DataFrame) -> pd.Series:
        return pd.Series(
            {
                "n": len(g),
                "mae_modele": g["err_modele"].abs().mean(),
                "mae_naif": g["err_naif"].abs().mean(),
            }
        )

    par_carburant = bt.groupby(["carburant", "horizon"]).apply(agg).reset_index()
    tous = bt.groupby("horizon").apply(agg).reset_index().assign(carburant="tous")
    out = pd.concat([par_carburant, tous], ignore_index=True)
    out["n"] = out["n"].astype(int)
    return out


def entrainer(p: pd.DataFrame, cal: pd.DataFrame) -> dict[int, lgb.Booster]:
    """Un booster par horizon, sur tout l'historique."""
    return {h: fit(design(p, cal, h).dropna(subset=["y", "delta"])) for h in HORIZONS}


def a_prevoir(p: pd.DataFrame, cal: pd.DataFrame) -> pd.DataFrame:
    """Lignes de design du dernier jour connu, pour chaque carburant encore publié."""
    last = p.loc[p["y"].notna(), "origine"].max()
    rows = [design(p, cal, h, with_target=False) for h in HORIZONS]
    d = pd.concat(rows, ignore_index=True)
    keep = (d["origine"] == last) & d["y"].notna()
    out: pd.DataFrame = d.loc[keep].reset_index(drop=True)
    return out


def publie(res: Resultat) -> pd.DataFrame:
    """MAE du modèle publié (choix par carburant) et du naïf, par horizon, tous carburants."""
    bt = res.backtest
    return (
        bt.assign(err=bt["err_publie"].abs(), naif=bt["err_naif"].abs())
        .groupby("horizon")[["err", "naif"]]
        .mean()
    )


def skill(metriques: pd.DataFrame) -> dict[str, float]:
    """MAE et gain sur le naïf (1 − MAE modèle / MAE naïf) par horizon, tous carburants."""
    tous = metriques[metriques["carburant"] == "tous"].set_index("horizon")
    out: dict[str, float] = {}
    for h, r in tous.iterrows():
        out[f"mae_modele_h{h}"] = float(r["mae_modele"])
        out[f"mae_naif_h{h}"] = float(r["mae_naif"])
        out[f"gain_h{h}"] = 1 - float(r["mae_modele"]) / float(r["mae_naif"])
    out["gain_moyen"] = float(np.mean([out[f"gain_h{h}"] for h in tous.index]))
    return out


def meta(res: Resultat, extra: dict[str, Any]) -> dict[str, Any]:
    return {"choix": res.choix, "quantiles": res.quantiles, **extra}
