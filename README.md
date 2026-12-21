# Fuel Watch — portfolio data / ML / IA

Les **prix des carburants des ~10 000 stations françaises**, ingérés depuis l'open data officiel
toutes les 10 minutes (historique depuis 2007), modélisés avec **dbt**, prévus à **J+7** par un
modèle **LightGBM** comparé honnêtement à un modèle naïf, et servis par une **API GraphQL**, une
home React et un **serveur MCP** qu'interroge un agent conversationnel.

> Ce dépôt est une **copie publique en lecture seule** du dépôt privé qui déploie ces
> services sur mon cluster Kubernetes
> ([homelab-talos](https://github.com/mathis-lab/homelab-talos)). Les workflows GitHub
> Actions (tests, build des images, `kubectl diff`, déploiement) sont gardés à titre
> d'exemple dans [`.github/workflows-desactives/`](.github/workflows-desactives/) : ils ne
> s'exécutent pas ici.

## Architecture

```mermaid
flowchart LR
    src[(Open data<br/>prix-carburants.gouv.fr)] -->|CronJob 10 min| ing[Ingestion Python<br/>archive brute]
    ing --> raw[(PostgreSQL CNPG<br/>raw_fuel)]
    raw --> dbt[dbt<br/>staging → marts, testés]
    dbt --> marts[(marts)]
    marts --> fc[Prévision J+7<br/>LightGBM vs naïf]
    fc <--> mlflow[MLflow]
    fc --> marts
    marts --> api[API Node<br/>GraphQL]
    api --> web[Home React<br/>shadcn/ui]
    api --> mcp[Serveur MCP Fuel Watch]
    mcp --> agent[Agent conversationnel<br/>LLM local Ollama]
    agent --> web
    marts --> graf[Grafana<br/>erreur réelle, alertes]
```

| Brique                                                                        | Ce qu'elle montre                                                                                                                                          |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Ingestion + dbt](systems/fuel-watch/README.md)                               | Chargement brut idempotent et rejouable, archive, modèles dbt testés (prix aberrants, couverture des départements)                                         |
| [Prévision](systems/fuel-forecast/README.md)                                  | Backtest glissant, MAE par horizon, gain sur le naïf (8 % en moyenne au premier backtest), suivi MLflow, alerte si le modèle fait pire que le naïf en réel |
| [Home](systems/home/README.md)                                                | API GraphQL schéma d'abord, types générés, front React typé                                                                                                |
| [Serveur MCP](systems/mcp-fuel/README.md) et [agent](systems/agent/README.md) | Outils MCP au-dessus de l'API, boucle d'agent avec évaluations en CI, traces Langfuse                                                                      |
| CI                                                                            | Un workflow par app : lint, tests, build d'image, `kubectl diff` en PR, déploiement au merge                                                               |

## Organisation

| Dossier                                                     | Contenu                                                             | Workflow                                                              |
| ----------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------- |
| [`systems/home/`](systems/home/README.md)                   | Home : front React + shadcn/ui, API Node + GraphQL, manifests       | [`home.yml`](.github/workflows-desactives/home.yml)                   |
| [`systems/fuel-watch/`](systems/fuel-watch/README.md)       | Fuel Watch : ingestion open data prix-carburants, dbt, base CNPG    | [`fuel-watch.yml`](.github/workflows-desactives/fuel-watch.yml)       |
| [`systems/fuel-forecast/`](systems/fuel-forecast/README.md) | Prévision J+7 de Fuel Watch : backtest, LightGBM vs naïf, MLflow    | [`fuel-forecast.yml`](.github/workflows-desactives/fuel-forecast.yml) |
| [`systems/mcp-fuel/`](systems/mcp-fuel/README.md)           | Serveur MCP Fuel Watch (Node) au-dessus de l'API GraphQL de la home | [`mcp-fuel.yml`](.github/workflows-desactives/mcp-fuel.yml)           |
| [`bootstrap/`](bootstrap/)                                  | namespace + droits de la CI, appliqués par un admin                 |                                                                       |
| [`systems/`](systems/README.md)                             | déploiement : prérequis, bootstrap, CI, vérifier, désinstaller      |                                                                       |

Prochains dossiers prévus : `systems/agent/` et `systems/mcp-fuel/` (Node + TypeScript). Chacun a son workflow,
déclenché par `paths:` sur son dossier.

Ce qui reste ailleurs : Legidata (son repo, sa stack, lié depuis la home) ; dans talos, l'ACL
Tailscale de la CI (`tag:ci`), la tuile de la home du cluster et, plus tard, les routes publiques.

## Développer

Node 24 (`.nvmrc`), workspaces npm, un seul `package-lock.json` à la racine. Fuel Watch est un
projet Python (uv) à part, dans `systems/fuel-watch/app/`, comme sa prévision
(`systems/fuel-forecast/app/`) : cf. leurs README.

```bash
npm ci
npm run dev -w systems/home/app/api    # API GraphQL sur :4000 (GraphiQL sur /graphql)
npm run dev -w systems/home/app/web    # front sur :5173, /graphql proxifié vers :4000
```

## Avant de pousser

```bash
npm run lint && npm run format:check && npm run typecheck && npm test
npm run codegen      # puis commiter les types générés s'ils changent (la CI le vérifie)
npm run build
kubectl kustomize systems > /dev/null
```
