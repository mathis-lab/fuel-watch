# fuel-watch — prix des carburants, données et prévision

Les prix de toutes les stations de France, depuis l'open data officiel
[prix-carburants.gouv.fr](https://www.prix-carburants.gouv.fr/rubrique/opendata/) (licence
ouverte Etalab 2.0), rafraîchis toutes les 10 minutes. Pas de site à part : le dashboard est
dans la home (section Fuel Watch, champ GraphQL `fuelWatch`), la prévision J+7 suivra
(entraînement en CronJob, MLflow, FastAPI d'inférence interne).

Une image `ghcr.io/mathis-lab/portfolio-fuel-watch` ([`app/Dockerfile`](app/Dockerfile)) : la CLI
`fuelwatch` (Python) et le projet dbt.

```text
donnees.roulez-eco.fr ──► fuelwatch (CronJobs) ──► raw_fuel ──► dbt ──► staging ──► marts ──► home (fuel_home, lecture)
  instantané (10 min)        archive brute (PVC)     brut tel que publié       testés
  jour (J-1), année (2007→)
```

| Dossier / fichier                          | Rôle                                                                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| [`app/src/fuelwatch/`](app/src/fuelwatch/) | CLI : téléchargement + archive (`archive.py`), lecture XML en flux (`parse.py`), chargement brut idempotent (`db.py`)          |
| [`app/dbt/`](app/dbt/)                     | `staging` (unités, coordonnées, fuseau) → `marts` ; tests génériques et singuliers                                             |
| [`postgres.yaml`](postgres.yaml)           | Cluster CloudNativePG `fuel-pg` (PG 18.4, 1 instance, Longhorn 30 Gi) + PodMonitor                                             |
| [`monitoring.yaml`](monitoring.yaml)       | requêtes métier de l'exporter de `fuel-pg` : erreur réelle de la prévision ([`../fuel-forecast/`](../fuel-forecast/README.md)) |
| [`cronjobs.yaml`](cronjobs.yaml)           | `fuel-watch-instantane` (toutes les 10 min) et `fuel-watch-quotidien` (6 h 30)                                                 |
| [`archive-pvc.yaml`](archive-pvc.yaml)     | archive brute `fuel-watch-archive` (5 Gi) — **seule copie** des fichiers du jour au-delà de 30 jours                           |
| [`networkpolicy.yaml`](networkpolicy.yaml) | CNP : jobs → DNS, Postgres, `donnees.roulez-eco.fr` et les 3 sources externes ; Postgres ← jobs, home, opérateur, Prometheus   |

## Les données

| Fichier publié           | Rythme                                    | Ce qu'on en fait                                                                                  |
| ------------------------ | ----------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `instantane_ruptures`    | ~10 min                                   | chargé toutes les 10 min, **pas archivé** (repris par le fichier du jour)                         |
| `jour/AAAAMMJJ`          | quotidien, J-1 dès 5 h, 30 jours en ligne | archivé `jour/AAAAMMJJ.zip`, chargé                                                               |
| `annee/AAAA`             | années passées depuis 2007                | archivé `annee/AAAA.zip` au premier passage, chargé                                               |
| `annee` (année en cours) | quotidien                                 | pris **une fois** (`annee/AAAA-au-AAAAMMJJ.zip`) pour le début d'année que `jour/` ne couvre plus |

**Brut d'abord** : `raw_fuel` garde ce qui est publié (coordonnées en PTV_GEODECIMAL, prix en
euros ou en millièmes selon les années, heure de Paris sans fuseau). Un prix est identifié par
(station, carburant, `maj`) : recharger un fichier, ou deux instantanés qui se recouvrent,
n'ajoute rien. Chaque chargement est une transaction journalisée dans `meta.import_run` ; un
fichier déjà chargé tel quel (même sha256) est sauté.

| Mart                | Rythme                 | Contenu                                                                                          |
| ------------------- | ---------------------- | ------------------------------------------------------------------------------------------------ |
| `station`           | 10 min                 | points de vente (WGS84, département), carburants publiés sur 30 jours                            |
| `station_voisine`   | 10 min                 | paires de stations actives à moins de 10 km (marché local)                                       |
| `prix_actuel`       | 10 min                 | prix en vigueur par station × carburant, rupture, écart à la médiane locale et nationale         |
| `pipeline_etat`     | 10 min                 | fraîcheur (dernier instantané, dernier fichier du jour, stations actives…)                       |
| `prix_station_jour` | quotidien, incrémental | prix en vigueur chaque jour par station × carburant, 3 ans glissants (graphiques, entraînement)  |
| `prix_zone_jour`    | quotidien, incrémental | par jour et carburant, France et départements, depuis 2007 : stations, moyenne, médiane, déciles |
| `calendrier_jour`   | quotidien              | jusqu'à J+60 : jour de la semaine, jour férié, zones scolaires en vacances (prévision)           |
| `prevision_entree`  | quotidien              | par jour et carburant : médiane nationale, dernier Brent et EUR/USD publiés, calendrier          |

« En vigueur » : le dernier prix publié, tant qu'il a moins de 7 jours (`jours_validite_prix`) ;
une station qui ne publie plus sort des statistiques au lieu d'y peser avec un prix figé. Les
prix hors 0,30–4,00 € sont gardés en brut et écartés des marts.

Les runs dbt sont sérialisés par un verrou consultatif Postgres : le run de 10 min saute son
étape dbt si le quotidien tient la base, le quotidien attend. Un second verrou, de transaction,
sérialise les écritures dans `raw_fuel` (chargement d'un fichier, `db-init`) : sans lui, un
instantané croisant la reprise d'une année finissait en deadlock (vu le 26/10/2026 sur 2019).

Un fichier en échec est repris au passage quotidien suivant. S'il est ancien (une année), le
passage recalcule les marts incrémentaux depuis son premier jour (`--vars
'{"recalcul_depuis": "AAAA-MM-JJ"}'`), au lieu des seuls 3 derniers jours.

### Données externes de la prévision

Chargées chaque nuit par `fuelwatch exogenes` (dans `quotidien`, avant dbt), dans le schéma
`raw_ext`, telles que publiées. Chaque source republie tout son historique : rien n'est
archivé, un contenu déjà chargé (même sha256) est sauté. Une source injoignable n'arrête ni
les autres ni le build : `prevision_entree` garde les dernières valeurs connues (test `warn`).

| Source                                                                  | Contenu                                   | Rythme de publication                              |
| ----------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------- |
| EIA, `RBRTEd.xls` (série RBRTE)                                         | Brent daté, $/baril, depuis 1987          | chaque semaine : souvent plusieurs jours de retard |
| BCE, API SDMX `EXR.D.USD.EUR.SP00.A`                                    | EUR/USD de référence, depuis 1999         | jours ouvrés, vers 16 h                            |
| Éducation nationale, `fr-en-calendrier-scolaire`                        | vacances scolaires par zone et académie   | à chaque nouveau calendrier                        |
| calculés ([`calendrier.py`](app/src/fuelwatch/calendrier.py), seed dbt) | 11 jours fériés de métropole, 2007 → 2040 | —                                                  |

## Prérequis (cluster)

- Opérateur **CloudNativePG** (repo talos, `kube/cloudnative-pg/`), **Cilium** (CNP avec
  `toFQDNs`), priorityclass `systems-important`, Secret `ghcr-pull` du ns (cf.
  [`../README.md`](../README.md)).
- **Role de la CI à jour** : CronJobs, Jobs, PVC, Cluster CNPG et PodMonitor ont été ajoutés
  à [`../../bootstrap/rbac-deployer.yaml`](../../bootstrap/rbac-deployer.yaml). Un admin le
  réapplique **avant** le premier déploiement :

  ```bash
  kubectl apply -f bootstrap/rbac-deployer.yaml
  ```

## Rôle de la home

L'API de la home lit les `marts` avec le rôle `fuel_home` (`LOGIN`, 10 connexions au plus) :
`USAGE` + `SELECT` sur `marts`, droits par défaut sur les tables que dbt recrée, **rien** sur
`raw_fuel` ni `meta`. CloudNativePG crée le rôle (`managed.roles` de
[`postgres.yaml`](postgres.yaml)) depuis un Secret que la CI ne peut pas écrire : un admin le
crée **une fois, avant le merge** qui l'introduit (sans lui, la home démarre sans dashboard) :

```bash
kubectl -n portfolio create secret generic fuel-pg-home --type=kubernetes.io/basic-auth \
  --from-literal=username=fuel_home --from-literal=password="$(openssl rand -hex 24)"
kubectl -n portfolio label secret fuel-pg-home cnpg.io/reload=true   # rotation prise en compte
```

Les droits sont posés par `fuelwatch db-init` (au début de chaque job, `sql/001_init.sql`) dès
que le rôle existe : au plus 10 minutes après sa création. Rotation : changer le mot de passe
du Secret, puis `kubectl -n portfolio rollout restart deploy/home`.

## Déployer

Le merge sur `main` d'un changement de `systems/fuel-watch/` lance
[`fuel-watch.yml`](../../.github/workflows-desactives/fuel-watch.yml) : build de l'image `sha-<commit>`,
puis

```bash
sed -i "s/newTag: latest/newTag: sha-<commit>/" systems/fuel-watch/kustomization.yaml
kubectl diff -k systems/fuel-watch
kubectl apply -k systems/fuel-watch
kubectl wait cluster.postgresql.cnpg.io/fuel-pg --for=condition=Ready --timeout=10m
```

**Premier déploiement** : la base est créée vide. Lancer tout de suite le passage quotidien,
qui reprend l'historique (19 fichiers annuels, ~400 Mo, ~80 M de prix ; plusieurs heures,
`activeDeadlineSeconds` 6 h, relançable : ce qui est chargé n'est pas rechargé) :

```bash
kubectl -n portfolio create job --from=cronjob/fuel-watch-quotidien quotidien-reprise
kubectl -n portfolio logs -f job/quotidien-reprise
```

D'ici là, les runs de 10 min chargent l'instantané et construisent les marts `live`.

## Vérifier

```bash
kubectl -n portfolio get cluster fuel-pg                         # « Cluster in healthy state »
kubectl -n portfolio get cronjobs,jobs -l app.kubernetes.io/name=fuel-watch-jobs
kubectl -n portfolio logs job/<dernier job instantane>           # stations=… prix=… nouveaux=…
kubectl -n portfolio exec -it fuel-pg-1 -- psql -U postgres fuelwatch -c 'table marts.pipeline_etat'
kubectl -n portfolio exec -it fuel-pg-1 -- psql -U postgres fuelwatch \
  -c "select fichier, status, prix_nouveaux, finished_at from meta.import_run order by id desc limit 10"
kubectl -n portfolio get cluster fuel-pg -o jsonpath='{.status.managedRolesStatus}'   # fuel_home reconcilié
kubectl -n portfolio exec -it fuel-pg-1 -- psql -U postgres fuelwatch -c '\dp marts.*'  # fuel_home=r
```

## Développer

Projet uv autonome dans [`app/`](app/) (Python 3.13, versions de `uv.lock`) :

```bash
cd systems/fuel-watch/app
docker compose up -d                       # Postgres 18 local (compose.yaml)
uv sync
uv run fuelwatch charger tests/fixtures/instantane.xml
uv run python dbt/ci/fixture.py /tmp/fixture.xml && uv run fuelwatch charger /tmp/fixture.xml
uv run fuelwatch dbt build                 # tout ; `dbt build --select +tag:live` = le run de 10 min
uv run fuelwatch instantane                # le vrai flux (accès à donnees.roulez-eco.fr)
```

Avant de pousser (ce que lance la CI) :

```bash
uv run ruff check . && uv run ruff format --check . && uv run mypy && uv run pytest
uv run fuelwatch dbt build                 # sur le jeu de test ci-dessus
```

## Archive : ne pas perdre

Le PVC `fuel-watch-archive` est la seule copie des fichiers du jour de plus de 30 jours (les
années passées restent en ligne). Il n'est **jamais** supprimé par `kubectl delete -k` sans
réflexion : sa StorageClass le détruit avec le PVC. La base, elle, se reconstruit depuis
l'archive (`fuelwatch historique` recharge ce qui manque, `fuelwatch charger <zip> --force`
un fichier précis).

## Désinstaller

```bash
kubectl delete -f systems/fuel-watch/cronjobs.yaml -f systems/fuel-watch/networkpolicy.yaml
kubectl delete -f systems/fuel-watch/postgres.yaml        # ⚠️ supprime la base
# le PVC d'archive à part, en connaissance de cause :
# kubectl -n portfolio delete pvc fuel-watch-archive
```

## Points non vérifiés hors cluster

- Les sources externes (EIA, BCE, Éducation nationale) n'ont pas pu être jointes depuis
  l'environnement de développement : formats tirés de leur documentation, fixtures écrites à
  la main. À surveiller au premier `quotidien` : nom de la feuille du classeur EIA
  (`Data 1`), noms des champs de l'export du calendrier scolaire (`start_date`, `end_date`,
  `zones`, `population`). Un format inattendu échoue seul (`exogene/<source>` en `failed`
  dans `meta.import_run`), sans casser le passage.
- Le flux réel n'a pas pu être téléchargé depuis l'environnement de développement : le format
  vient de la doc officielle et des fixtures. À surveiller au premier passage : une
  redirection de `donnees.roulez-eco.fr` vers un autre hôte (refusée par le code et la CNP),
  la réponse du serveur pour un jour absent (traitée : 404 ou fichier qui n'est pas un zip).
- Pods CNPG sous PSA `restricted` (ns `portfolio`) : l'opérateur les déclare conformes, à
  confirmer au premier démarrage (`kubectl -n portfolio get events`).
- Durée réelle de la reprise de 2007 et du premier `dbt build` complet (`prix_zone_jour`
  sur 19 ans) : mesurée le 26/10/2026, 30 min de chargement et 10 min de dbt.
