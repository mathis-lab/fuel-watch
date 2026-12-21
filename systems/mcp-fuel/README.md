# mcp-fuel — serveur MCP de Fuel Watch

Les données de [Fuel Watch](../fuel-watch/README.md) exposées aux modèles (Claude, l'agent de la
home) sous forme d'**outils en lecture seule**. Le serveur est un client de l'API GraphQL de la
[home](../home/README.md) : il ne se connecte pas à `fuel-pg`, n'a aucun Secret, et ses requêtes
sont des documents typés générés depuis `schema.graphql` (codegen), comme celles du front.

```text
Claude ─OAuth─▶ mcp-fuel.mathis-garcia.fr ─▶ Pomerium (talos, mcp-auth) ─▶ mcp-fuel:8000/mcp ─▶ home /graphql ─▶ marts de fuel-pg
```

Une image `ghcr.io/mathis-lab/portfolio-mcp-fuel` ([`app/Dockerfile`](app/Dockerfile)), Node + SDK
MCP officiel v2 (`@modelcontextprotocol/server`, `@modelcontextprotocol/node`), schémas d'outils en
zod.

| Outil                   | Champ GraphQL                          | Effet                                                                               |
| ----------------------- | -------------------------------------- | ----------------------------------------------------------------------------------- |
| `etat_fuel_watch`       | `fuelWatch { status national }`        | fraîcheur du pipeline, prix médian national de chaque carburant (maintenant et J-7) |
| `tendance_prix`         | `fuelWatch.trend`                      | série quotidienne d'une zone (France ou département) : médiane, moyenne, déciles    |
| `stations_moins_cheres` | `fuelWatch.cheapestNear`               | stations les moins chères autour d'un point, distance et écarts aux médianes        |
| `fiche_station`         | `fuelWatch.station { prices history }` | adresse, services, prix en vigueur ; historique d'un carburant en option            |

Tous les outils portent `readOnlyHint`. Les arguments sont bornés dans le schéma de l'outil (zone,
rayon, profondeur) avant tout appel à la home. Transport : **streamable HTTP sans état** sur
`/mcp` (un `McpServer` par requête) : un client 2025 comme un client 2026 est servi, sans session à
perdre au redémarrage.

| Fichier                                    | Rôle                                                                                |
| ------------------------------------------ | ----------------------------------------------------------------------------------- |
| [`app/src/tools.ts`](app/src/tools.ts)     | les outils (schémas zod, descriptions lues par le modèle)                           |
| [`app/src/queries.ts`](app/src/queries.ts) | requêtes GraphQL ; types générés dans `app/src/gql/` (`npm run codegen`)            |
| [`app/src/app.ts`](app/src/app.ts)         | serveur HTTP : `/mcp` et `/healthz`                                                 |
| [`deployment.yaml`](deployment.yaml)       | Deployment (1 réplica, non root, rootfs en lecture seule) + Service `mcp-fuel:8000` |
| [`networkpolicy.yaml`](networkpolicy.yaml) | CNP : entrée Pomerium (`mcp-auth`), agent, devbox, kubelet ; sortie DNS + home      |

La CNP de la home ([`../home/networkpolicy.yaml`](../home/networkpolicy.yaml)) accepte `mcp-fuel`
sur 4000. L'[agent](../agent/README.md) de la home entre sur 8000 (sa CNP de sortie vise ce pod).

## Accès depuis Claude

Route publique dans le repo talos (`kube/mcp-auth/`) :
`https://mcp-fuel.mathis-garcia.fr/mcp`, OAuth Google (compte autorisé seul) porté
par Pomerium, qui retire le jeton avant de relayer : le serveur n'a pas d'authentification propre,
seule la CNP borne qui l'atteint.

claude.ai → Paramètres → Connecteurs → _Ajouter un connecteur personnalisé_ → l'URL ci-dessus.

## Développer

```bash
npm run dev -w systems/home/app/api                                         # home sur :4000
HOME_GRAPHQL_URL=http://localhost:4000/graphql npm run dev -w systems/mcp-fuel/app   # MCP sur :8000/mcp
npx @modelcontextprotocol/inspector                                         # client de test
npm test -w systems/mcp-fuel/app                                            # bout en bout, home simulée
npm run codegen -w systems/mcp-fuel/app                                     # après un changement de requête ou du schéma
```

## Déployer

Workflow [`mcp-fuel.yml`](../../.github/workflows-desactives/mcp-fuel.yml) (aussi déclenché par un changement du
schéma de la home) : PR → `kubectl diff -k systems/mcp-fuel` ; merge sur `main` → image
`sha-<commit>`, `kubectl apply -k systems/mcp-fuel`, `kubectl rollout status deploy/mcp-fuel`.
Aucun Secret, aucun changement de `bootstrap/` (Deployment, Service, CNP : déjà dans le Role).

## Vérifier

```bash
kubectl -n portfolio get deploy,svc,cnp mcp-fuel
kubectl -n portfolio logs deploy/mcp-fuel
# depuis la devbox : liste des outils, sans session
curl -s http://mcp-fuel.portfolio.svc.cluster.local:8000/mcp \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2025-06-18' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

## Dépannage

| Symptôme                                         | Cause probable                                                                                      |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Outil en erreur « API de la home injoignable »   | home arrêtée, ou CNP (`hubble observe --namespace portfolio --verdict DROPPED`)                     |
| Outil en erreur « base Fuel Watch non branchée » | Secret `fuel-pg-home` absent du ns (`../fuel-watch/README.md` § Rôle de la home)                    |
| 502 sur `mcp-fuel.mathis-garcia.fr`              | pod absent, ou Pomerium refusé par la CNP (`hubble observe --namespace mcp-auth --verdict DROPPED`) |
