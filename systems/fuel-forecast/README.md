# fuel-forecast — prévision à 7 jours des prix des carburants

Prévision J+1 à J+7 du **prix médian national** de chaque carburant, à partir des marts de
[Fuel Watch](../fuel-watch/README.md) (`marts.prevision_entree`, `marts.calendrier_jour`).
L'enjeu n'est pas de « battre le marché » : c'est de **mesurer honnêtement** ce qu'on sait
prévoir. Chaque version du modèle est comparée au **modèle naïf** (« le prix ne bouge pas »),
et le modèle publié est le naïf tant que LightGBM ne fait pas mieux.

| Fichier                                            | Rôle                                                                                            |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| [`app/`](app/)                                     | CLI Python `fuelforecast` (uv, LightGBM, client MLflow), image `portfolio-fuel-forecast`        |
| [`cronjob.yaml`](cronjob.yaml)                     | `fuel-forecast-quotidien`, 8 h 30 (Paris) : réentraîne si besoin, prévoit, mesure l'erreur      |
| [`mlflow.yaml`](mlflow.yaml)                       | serveur MLflow 3.17.1 (suivi des essais + registre), SQLite et artefacts sur un PVC Longhorn    |
| [`ingress.yaml`](ingress.yaml)                     | UI MLflow **tailnet seulement**, admins (`tag:k8s`) : <https://fuel-mlflow.tailnet-xxxx.ts.net> |
| [`networkpolicy.yaml`](networkpolicy.yaml)         | CNP : job → DNS, fuel-pg, MLflow ; MLflow ← job, proxy Tailscale, kubelet ; pas d'internet      |
| [`prometheusrule.yaml`](prometheusrule.yaml)       | alertes : prévision non publiée, pire que le naïf en réel, intervalle à 80 % trop étroit        |
| [`grafana-dashboard.yaml`](grafana-dashboard.yaml) | dashboard Grafana « Fuel Watch : prévision » (erreur réelle face au naïf)                       |

## Le modèle

- **Cible** : la variation `y(t + h) − y(t)` de la médiane nationale, pour `h` = 1 à 7 jours.
  Origine `t` = **dernier jour complet** (la veille : la médiane du jour en cours n'est pas finie).
- **Variables** (connues en `t`, cf. [`features.py`](app/src/fuelforecast/features.py)) :
  variations passées du prix (1 à 56 jours), Brent en €/l **décalé de 7 jours** (l'EIA publie
  avec retard) et ses variations, EUR/USD de la veille, marge prix − Brent, jour de la semaine
  (origine et cible), fériés et vacances scolaires au jour cible et fériés dans l'horizon.
- **Modèles** : naïf (variation nulle) et **LightGBM**, un modèle par horizon (stratégie
  directe), perte L1. Prophet écarté : lourd, sans gain attendu à 7 jours.
- **Backtest** ([`train.py`](app/src/fuelforecast/train.py)) : sur l'année écoulée, coupée en
  mois ; chaque mois est prévu par un modèle entraîné sur ce qui était connu avant son premier
  jour (cible comprise). Métrique : MAE en €/l, par carburant et horizon, et **gain sur le
  naïf** `1 − MAE modèle / MAE naïf`.
- **Choix, par carburant** : LightGBM est publié pour un carburant si sa MAE moyenne sur les
  7 horizons y bat celle du naïf ; sinon le naïf. Bornes à 80 % : quantiles 10 % / 90 % des
  erreurs du modèle publié au backtest, par carburant et horizon.
- **Premier backtest** (30/10/2026, année écoulée, tous carburants) : gain sur le naïf de 15 % à
  J+1, 11 % à J+3, 2 % à J+7 (8 % en moyenne) ; ~+9 % sur gazole et SP, mais −6 % sur l'E85 et
  −26 % sur le GPLc (séries plates), d'où le choix par carburant.
- **Rythme** : réentraînement quand le champion a plus de 7 jours ; prévision chaque jour.

## Ce que le job écrit

| Où                                 | Quoi                                                                                      |
| ---------------------------------- | ----------------------------------------------------------------------------------------- |
| MLflow, expérience `fuel-watch-j7` | un run par entraînement : paramètres, MAE et gain par horizon, `backtest.csv`             |
| MLflow, modèle `fuel-watch-j7`     | une version par entraînement (pyfunc : 7 boosters + `meta.json`), alias **`champion`**    |
| `forecast.prediction` (fuel-pg)    | origine, carburant, horizon, jour cible, prévision, p10 / p90, naïf, modèle, version      |
| `forecast.backtest` (fuel-pg)      | par version, carburant (et `tous`) et horizon : n, MAE modèle, MAE naïf                   |
| `forecast.erreur` (fuel-pg)        | chaque prévision échue : prix réel, erreur servie, erreur du naïf, réel dans l'intervalle |

Le schéma `forecast` est créé par le job ([`001_forecast.sql`](app/src/fuelforecast/sql/001_forecast.sql)),
lisible par le rôle `fuel_home` de la home, qui en affiche la dernière prévision et le backtest de
la version servie (`fuelWatch.forecast`). `forecast.prediction` garde toutes les origines, et
`forecast.erreur` les confronte au prix réel une fois le jour cible terminé.

## Suivi en production

Le backtest dit ce que le modèle valait sur l'année passée ; le suivi dit ce qu'il vaut depuis.
Chaque matin, après la prévision, `fuelforecast suivre` remplit `forecast.erreur` : la médiane
nationale réelle de chaque jour cible terminé, l'erreur de la prévision servie et celle du naïf.
C'est une table écrite par le job et pas une vue, car dbt recrée les marts à chaque passage
(`drop … cascade`).

Les métriques sortent par l'exporter de `fuel-pg` lui-même (requêtes de
[`../fuel-watch/monitoring.yaml`](../fuel-watch/monitoring.yaml), rôle `cnpg_metrics_exporter`) :
pas de service de plus. Sur 28 jours glissants, par carburant et horizon :
`cnpg_fuel_forecast_erreur_mae`, `…_mae_naif`, `…_couverture` (part du réel dans l'intervalle à
80 %), `…_n` ; et `cnpg_fuel_forecast_publication_derniere` (dernière écriture). Les alertes
([`prometheusrule.yaml`](prometheusrule.yaml)) partent sur ntfy :

| Alerte                          | Quand                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------ |
| `FuelForecastNotPublished`      | pas de prévision depuis 30 h (passage de 8 h 30 manqué)                        |
| `FuelForecastMetricsMissing`    | requête de suivi en échec depuis un jour                                       |
| `FuelForecastWorseThanNaive`    | erreur réelle > 1,25 × celle du naïf, sur 20 jours échus au moins, pendant 1 j |
| `FuelForecastIntervalTooNarrow` | moins de 60 % des prix réels dans l'intervalle à 80 %, mêmes conditions        |

Pas d'Evidently : sur six séries nationales agrégées, un rapport de dérive des variables
d'entrée n'apprendrait rien que l'erreur réelle face au naïf ne montre déjà, pour une dépendance
lourde de plus dans l'image.

## Prérequis (cluster)

- Fuel Watch déployé (base `fuel-pg`, Secret `fuel-pg-app`, marts `prevision_entree` et
  `calendrier_jour`, PR #16).
- Rien de neuf côté admin : Deployment, Service, PVC, CronJob, Ingress et CNP sont déjà dans
  le Role de la CI ([`bootstrap/rbac-deployer.yaml`](../../bootstrap/rbac-deployer.yaml)).
- Tuile « MLflow (Fuel Watch) » sur la home du cluster : PR talos (`kube/homepage/homepage.yaml`).

## Déployer

Par la CI ([`fuel-forecast.yml`](../../.github/workflows-desactives/fuel-forecast.yml)) au merge sur `main`,
après lecture du `kubectl diff` de la PR. À la main (admin) :

```bash
kubectl diff -k systems/fuel-forecast
kubectl apply -k systems/fuel-forecast
# premier entraînement sans attendre 8 h 30 :
kubectl -n portfolio create job --from=cronjob/fuel-forecast-quotidien fuel-forecast-init
```

## Vérifier

```bash
kubectl -n portfolio rollout status deploy/fuel-mlflow
kubectl -n portfolio logs job/fuel-forecast-init        # « backtest : choix=… gain moyen … »
kubectl -n portfolio exec fuel-pg-1 -c postgres -- psql -d fuelwatch -c \
  "select carburant, horizon, mae_modele, mae_naif from forecast.backtest
   where carburant = 'tous' and version = (select max(version) from forecast.backtest)"
```

UI : <https://fuel-mlflow.tailnet-xxxx.ts.net> (expérience et modèle `fuel-watch-j7`).

Suivi (au plus tôt le lendemain de la première prévision) : dashboard Grafana « Fuel Watch :
prévision » (dossier Portfolio), ou

```bash
kubectl -n portfolio exec fuel-pg-1 -c postgres -- psql -d fuelwatch -c \
  "select carburant, horizon, count(*), round(100 * avg(err), 2) as err_c, round(100 * avg(err_naif), 2) as naif_c
   from forecast.erreur group by 1, 2 order by 1, 2"
```

## Développer

```bash
cd systems/fuel-forecast/app
uv sync
uv run ruff check . && uv run ruff format --check . && uv run mypy && uv run pytest
```

Les tests tournent sur une **série synthétique** (un prix qui suit le Brent avec 10 jours de
retard : un signal que LightGBM doit trouver et que le naïf ignore) ; le bout en bout
([`test_cli.py`](app/tests/test_cli.py)) a besoin d'un Postgres (`FUELFORECAST_TEST_DATABASE_URL`,
par défaut celui de Fuel Watch en local) et utilise un registre MLflow en dossier
(`MLFLOW_ALLOW_FILE_STORE=true`). Contre la base locale de Fuel Watch remplie et un serveur
MLflow local :

```bash
FUELFORECAST_MLFLOW_TRACKING_URI=http://localhost:5000 uv run fuelforecast quotidien
```

## Désinstaller

```bash
kubectl delete -k systems/fuel-forecast   # supprime aussi le PVC MLflow (historique des runs)
# le schéma forecast reste dans fuel-pg :
# kubectl -n portfolio exec fuel-pg-1 -c postgres -- psql -d fuelwatch -c "drop schema forecast cascade"
```

## Points non vérifiés hors cluster

- Les requêtes de suivi dans l'exporter CNPG (nom des métriques, droits de
  `cnpg_metrics_exporter`) et le rendu du dashboard : vérifiés au premier passage du job après
  le déploiement, qui pose les droits et crée `forecast.erreur`. D'ici là, la requête échoue
  (table absente) sans effet sur les autres métriques de l'instance.

- L'image officielle `ghcr.io/mlflow/mlflow:v3.17.1` en utilisateur 10001 et racine en lecture
  seule (`HOME=/tmp`) : testé en local avec le même `mlflow server` (SQLite, artefacts relayés,
  `--allowed-hosts`), pas avec l'image.
- La qualité réelle du modèle : connue au premier backtest sur l'historique de prod. Il est
  possible, voire probable, que le gain sur le naïf soit faible au-delà de J+3.
- Temps et mémoire du backtest sur l'historique complet (~19 ans × 6 carburants × 7 horizons,
  12 replis) : quelques minutes attendues, limite à 2 Gi.
