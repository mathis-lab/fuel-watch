import numpy as np
import pandas as pd

from fuelforecast import features, train
from fuelforecast.model import normaliser, predict_rows
from tests.conftest import calendrier_brut, synthetique


def _jeu() -> tuple[pd.DataFrame, pd.DataFrame]:
    p = features.panel(synthetique("2020-01-01", 1100))
    return p, features.calendrier(calendrier_brut("2020-01-01", 1200))


def test_backtest_trouve_le_signal() -> None:
    p, cal = _jeu()
    res = train.backtest(p, cal, 120)
    assert res.choix == {"Gazole": "lightgbm", "SP98": "lightgbm"}
    scores = train.skill(res.metriques)
    # Le prix suit le Brent à 10 jours : connu en t pour h <= 3, d'où un vrai gain.
    assert scores["gain_h1"] > 0.1
    assert set(res.metriques["carburant"]) == {"Gazole", "SP98", "tous"}
    # Chaque mois du backtest n'est prévu qu'avec ce qui le précède.
    assert res.backtest["origine"].min() >= p["origine"].max() - pd.Timedelta(days=120)


def test_prevision_du_dernier_jour() -> None:
    p, cal = _jeu()
    res = train.backtest(p, cal, 60)
    rows = train.a_prevoir(p, cal)
    assert len(rows) == 2 * 7
    assert (rows["origine"] == p["origine"].max()).all()
    preds = predict_rows(rows, train.entrainer(p, cal), train.meta(res, {}))
    assert (preds["p10"] <= preds["valeur"]).all() and (preds["valeur"] <= preds["p90"]).all()
    assert (preds["naif"] == rows["y"]).all()


def test_naif_publie_sans_boosters() -> None:
    p, cal = _jeu()
    res = train.backtest(p, cal, 60)
    meta = {**train.meta(res, {}), "choix": {"Gazole": "naif", "SP98": "naif"}}
    preds = predict_rows(train.a_prevoir(p, cal), {}, meta)
    assert (preds["valeur"] == preds["naif"]).all()
    assert (preds["modele"] == "naif").all()


def test_choix_par_carburant() -> None:
    """Un carburant en marche aléatoire (sans lien au Brent) : rien à prévoir, LightGBM n'y bat
    pas le naïf, et c'est le naïf qui y est publié."""
    entree = synthetique("2020-01-01", 1100)
    plat = entree["carburant"] == "SP98"
    rng = np.random.default_rng(1)
    pas = rng.choice([0, 0, 0, 0.01, -0.01], plat.sum())
    entree.loc[plat, "prix_median"] = 1.9 + np.cumsum(pas)
    p = features.panel(entree)
    cal = features.calendrier(calendrier_brut("2020-01-01", 1200))
    res = train.backtest(p, cal, 120)
    assert res.choix == {"Gazole": "lightgbm", "SP98": "naif"}
    preds = predict_rows(train.a_prevoir(p, cal), train.entrainer(p, cal), train.meta(res, {}))
    sp98 = preds[preds["carburant"] == "SP98"]
    assert (sp98["valeur"] == sp98["naif"]).all() and (sp98["modele"] == "naif").all()
    assert (preds.loc[preds["carburant"] == "Gazole", "modele"] == "lightgbm").all()
    pub = train.publie(res)
    assert pub["err"].mean() < pub["naif"].mean()


def test_meta_v1_relue() -> None:
    """Le champion v1 (un choix pour tous les carburants) reste servi par le nouveau code."""
    p, cal = _jeu()
    q = {str(h): [-0.01, 0.01] for h in range(1, 8)}
    v1 = {"choix": "naif", "quantiles": {"lightgbm": q, "naif": q}}
    preds = predict_rows(train.a_prevoir(p, cal), {}, normaliser(v1))
    assert (preds["modele"] == "naif").all()
    assert (preds["p90"] - preds["valeur"]).round(6).eq(0.01).all()
