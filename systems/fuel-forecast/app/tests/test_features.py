import numpy as np
import pandas as pd

from fuelforecast import features
from tests.conftest import calendrier_brut, synthetique


def _design(entree: pd.DataFrame, h: int) -> pd.DataFrame:
    p = features.panel(entree)
    cal = features.calendrier(calendrier_brut("2020-01-01", 500))
    return features.design(p, cal, h).set_index(["carburant", "origine"])


def test_pas_de_fuite_du_futur() -> None:
    """Changer tout ce qui suit le jour t ne change aucune variable en t (seulement la cible)."""
    entree = synthetique("2020-01-01", 400)
    t = pd.Timestamp("2020-10-01")
    futur = pd.to_datetime(entree["jour"]) > t
    modifie = entree.copy()
    modifie.loc[futur, ["prix_median", "brent_eur_litre", "eurusd"]] *= 1.5
    for h in (1, 7):
        a = _design(entree, h).loc[(slice(None), t), list(features.FEATURES)]
        b = _design(modifie, h).loc[(slice(None), t), list(features.FEATURES)]
        pd.testing.assert_frame_equal(a, b)


def test_brent_decale_et_cible() -> None:
    entree = synthetique("2020-01-01", 100, fuels=("Gazole",))
    d = _design(entree, 3).loc["Gazole"]
    s = entree.assign(jour=pd.to_datetime(entree["jour"])).set_index("jour")
    t = pd.Timestamp("2020-02-15")
    assert d.loc[t, "brent"] == s.loc[t - pd.Timedelta(days=7), "brent_eur_litre"]
    attendu = s.loc[t + pd.Timedelta(days=3), "prix_median"] - s.loc[t, "prix_median"]
    assert np.isclose(d.loc[t, "delta"], attendu)
    assert d.loc[t, "jour_cible"] == t + pd.Timedelta(days=3)


def test_trou_comble_trois_jours_au_plus() -> None:
    entree = synthetique("2020-01-01", 60, fuels=("Gazole",))
    jours = pd.to_datetime(entree["jour"])
    trou = (jours >= "2020-01-20") & (jours < "2020-01-25")  # 5 jours sans prix
    entree.loc[trou, "prix_median"] = None
    p = features.panel(entree).set_index("origine")
    assert p.loc["2020-01-22", "y"] == p.loc["2020-01-19", "y"]
    assert np.isnan(p.loc["2020-01-23", "y"])


def test_vacances_inconnues() -> None:
    cal = calendrier_brut("2020-01-01", 10)
    cal["vacances_connues"] = False
    assert (features.calendrier(cal)["vacances"] == -1).all()
