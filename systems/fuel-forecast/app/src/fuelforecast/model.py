"""Le modèle publié dans MLflow : 7 boosters LightGBM (un par horizon) ou le modèle naïf.

Un modèle pyfunc MLflow : `predict` prend les lignes de `features.design` (une par carburant et
horizon) et rend la prévision et ses bornes à 80 %, tirées des erreurs du backtest (quantiles
10 % et 90 % par carburant et horizon). `choix` dit, par carburant, si LightGBM a battu le naïf
au backtest ; sinon le modèle publié dit « le prix ne bouge pas », avec les bornes du naïf.
"""

import json
from pathlib import Path
from typing import Any

import lightgbm as lgb
import mlflow.pyfunc
import pandas as pd

from fuelforecast.features import FEATURES, FUELS, HORIZONS

PARAMS: dict[str, Any] = {
    "objective": "l1",  # erreur absolue : la métrique du backtest
    "learning_rate": 0.05,
    "num_leaves": 15,
    "min_data_in_leaf": 40,
    "feature_fraction": 0.9,
    "bagging_fraction": 0.8,
    "bagging_freq": 1,
    "lambda_l2": 1.0,
    "num_threads": 2,
    "seed": 0,
    "deterministic": True,
    "verbose": -1,
}
ROUNDS = 300


def fit(train: pd.DataFrame) -> lgb.Booster:
    """Un booster pour un horizon, sur les lignes de `design` qui ont une cible."""
    data = lgb.Dataset(
        train[list(FEATURES)],
        label=train["delta"],
        categorical_feature=["carburant_code"],
        free_raw_data=True,
    )
    return lgb.train(PARAMS, data, num_boost_round=ROUNDS)


def predict_delta(booster: lgb.Booster, rows: pd.DataFrame) -> pd.Series:
    return pd.Series(booster.predict(rows[list(FEATURES)]), index=rows.index)


class J7Model(mlflow.pyfunc.PythonModel):  # type: ignore[misc,name-defined]
    """Prévision J+1..J+7 : `rows` = lignes de design (colonnes FEATURES + horizon, y)."""

    def __init__(self) -> None:
        self.boosters: dict[int, lgb.Booster] = {}
        self.meta: dict[str, Any] = {}

    def load_context(self, context: Any) -> None:
        root = Path(context.artifacts["modele"])
        self.meta = normaliser(json.loads((root / "meta.json").read_text()))
        if "lightgbm" in self.meta["choix"].values():
            self.boosters = {h: lgb.Booster(model_file=str(root / f"h{h}.txt")) for h in HORIZONS}

    def predict(self, context: Any, model_input: pd.DataFrame, params: Any = None) -> pd.DataFrame:
        return predict_rows(model_input, self.boosters, self.meta)


def normaliser(meta: dict[str, Any]) -> dict[str, Any]:
    """Versions publiées avant le choix par carburant (v1 : un seul `choix` pour tous, bornes
    par horizon) : même choix et mêmes bornes pour chaque carburant."""
    if isinstance(meta["choix"], str):
        q = meta["quantiles"][meta["choix"]]
        meta = {**meta, "choix": dict.fromkeys(FUELS, meta["choix"])}
        meta["quantiles"] = {f: q for f in FUELS}
    return meta


def predict_rows(
    rows: pd.DataFrame, boosters: dict[int, lgb.Booster], meta: dict[str, Any]
) -> pd.DataFrame:
    out = rows[["origine", "carburant", "horizon", "jour_cible", "y"]].copy()
    choix = out["carburant"].map(meta["choix"]).fillna("naif")
    out["delta"] = 0.0
    for h, booster in boosters.items():
        sel = (out["horizon"] == h) & (choix == "lightgbm")
        if sel.any():
            out.loc[sel, "delta"] = predict_delta(booster, rows[sel]).to_numpy()
    q = meta["quantiles"]
    bornes = [
        q.get(c, {}).get(str(h), [0.0, 0.0])
        for c, h in zip(out["carburant"], out["horizon"], strict=True)
    ]
    out["valeur"] = out["y"] + out["delta"]
    out["p10"] = out["valeur"] + [b[0] for b in bornes]
    out["p90"] = out["valeur"] + [b[1] for b in bornes]
    out["naif"] = out["y"]
    out["modele"] = choix
    return out.drop(columns=["delta"])


def save(root: Path, boosters: dict[int, lgb.Booster], meta: dict[str, Any]) -> None:
    root.mkdir(parents=True, exist_ok=True)
    for h, booster in boosters.items():
        booster.save_model(str(root / f"h{h}.txt"))
    (root / "meta.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False))
