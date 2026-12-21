"""Variables de la prévision, au jour d'origine t, pour un horizon h (cible t + h).

Entrées : marts.prevision_entree (médiane nationale par jour et carburant, dernier Brent et
EUR/USD publiés) et marts.calendrier_jour (connu à l'avance). On ne garde que ce qui était
connu en t :

- le prix : jusqu'à t inclus (le flux de 10 min donne la médiane du jour) ;
- le Brent : la valeur connue en t − 7. EIA publie chaque semaine, souvent avec plusieurs
  jours de retard ; décaler de 7 jours évite d'entraîner sur un Brent qu'on n'aurait pas eu ;
- l'EUR/USD : la veille (BCE, publié vers 16 h) ;
- le calendrier : celui du jour cible (fériés, vacances), publié des mois à l'avance.

Cible : la variation y(t + h) − y(t). Le modèle naïf (« le prix ne bouge pas ») prédit 0.
"""

import numpy as np
import pandas as pd

FUELS = ("Gazole", "E10", "SP98", "SP95", "E85", "GPLc")
HORIZONS = tuple(range(1, 8))
LAG_BRENT = 7
LAG_EURUSD = 1
# Un trou dans la série (jour sans prix) est comblé par le dernier prix, 3 jours au plus.
FFILL_LIMIT = 3

PRICE_LAGS = (1, 3, 7, 14, 28, 56)
BRENT_LAGS = (7, 14, 28, 56)

FEATURES = (
    "carburant_code",
    "y",
    *(f"dy_{k}" for k in PRICE_LAGS),
    "brent",
    *(f"dbrent_{k}" for k in BRENT_LAGS),
    "deurusd_7",
    "marge",
    "jour_semaine_origine",
    "jour_semaine_cible",
    "ferie_cible",
    "feries_dans_horizon",
    "vacances_cible",
)


def panel(entree: pd.DataFrame) -> pd.DataFrame:
    """Une ligne par carburant et jour (calendrier continu) avec les variables au jour t.

    `entree` : jour, carburant, prix_median, brent_eur_litre, eurusd.
    """
    frames = []
    for code, fuel in enumerate(FUELS):
        f = entree[entree["carburant"] == fuel]
        if f.empty:
            continue
        s = f.assign(jour=pd.to_datetime(f["jour"])).set_index("jour").sort_index()
        days = pd.date_range(s.index.min(), s.index.max(), freq="D")
        s = s.reindex(days)
        y = s["prix_median"].astype(float).ffill(limit=FFILL_LIMIT)
        brent = s["brent_eur_litre"].astype(float).ffill().shift(LAG_BRENT)
        eurusd = s["eurusd"].astype(float).ffill().shift(LAG_EURUSD)
        df = pd.DataFrame(index=days)
        df["carburant"] = fuel
        df["carburant_code"] = code
        df["y"] = y
        for k in PRICE_LAGS:
            df[f"dy_{k}"] = y - y.shift(k)
        df["brent"] = brent
        for k in BRENT_LAGS:
            df[f"dbrent_{k}"] = brent - brent.shift(k)
        df["deurusd_7"] = eurusd / eurusd.shift(7) - 1
        df["marge"] = y - brent
        df["jour_semaine_origine"] = days.dayofweek + 1
        frames.append(df)
    out = pd.concat(frames)
    out.index.name = "origine"
    return out.reset_index()


def calendrier(cal: pd.DataFrame) -> pd.DataFrame:
    """marts.calendrier_jour indexé par jour : `ferie` (0/1), `vacances` (zones, -1 inconnu)."""
    c = cal.assign(jour=pd.to_datetime(cal["jour"])).set_index("jour").sort_index()
    out = pd.DataFrame(index=c.index)
    out["ferie"] = c["est_ferie"].astype(int)
    # Avant le premier calendrier scolaire publié : inconnu (-1), pas « pas de vacances ».
    out["vacances"] = np.where(c["vacances_connues"], c["zones_en_vacances"], -1)
    return out


def design(p: pd.DataFrame, cal: pd.DataFrame, h: int, *, with_target: bool = True) -> pd.DataFrame:
    """Lignes (origine, carburant) avec les variables pour l'horizon h et, si demandé, la
    cible `delta` = y(t + h) − y(t). Le calendrier (`cal`, cf. `calendrier`) est lu au jour
    cible ; il doit couvrir les jours à prévoir (marts.calendrier_jour va jusqu'à J+60)."""
    d = p.sort_values(["carburant", "origine"]).reset_index(drop=True)
    d["horizon"] = h
    d["jour_cible"] = d["origine"] + pd.Timedelta(days=h)
    cible = cal.reindex(d["jour_cible"].to_numpy())
    d["jour_semaine_cible"] = d["jour_cible"].dt.dayofweek + 1
    d["ferie_cible"] = cible["ferie"].to_numpy()
    d["vacances_cible"] = cible["vacances"].to_numpy()
    # Jours fériés entre l'origine (exclue) et la cible (incluse) : départs, ponts.
    ferie = cal["ferie"]
    d["feries_dans_horizon"] = sum(
        ferie.reindex((d["origine"] + pd.Timedelta(days=k)).to_numpy()).fillna(0).to_numpy()
        for k in range(1, h + 1)
    )
    if with_target:
        d["delta"] = d.groupby("carburant")["y"].shift(-h) - d["y"]
    return d
