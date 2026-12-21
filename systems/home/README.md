# home — la home du portfolio

Une seule image `ghcr.io/mathis-lab/portfolio-home` ([`app/Dockerfile`](app/Dockerfile)) :
l'API Node sert l'API GraphQL **et** le front buildé.

| Dossier                | Rôle                                                                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`app/api/`](app/api/) | Node + TypeScript, Fastify + GraphQL Yoga. [`schema.graphql`](app/api/schema.graphql) est la source de vérité ; types des resolvers générés dans `src/__generated__/` |
| [`app/web/`](app/web/) | React + shadcn/ui (Vite, Tailwind 4) ; documents GraphQL typés générés dans `src/gql/`, requêtes via urql                                                             |

| Route                 | Rôle                                                                   |
| --------------------- | ---------------------------------------------------------------------- |
| `/graphql`            | API GraphQL (POST) ; GraphiQL dans un navigateur (GET)                 |
| `/healthz`, `/readyz` | sondes (aucune dépendance : Fuel Watch absente ne vide que sa section) |
| `/`                   | front (une seule page, sections en ancres `#…`)                        |
| le reste              | vraie 404 (page HTML si le navigateur la demande, sinon JSON)          |

Contenu : profil et cartes projets dans [`app/api/src/content/`](app/api/src/content/),
statiques. Les chiffres live arrivent par des champs du schéma, chacun lu côté API :

- **Fuel Watch** (`Query.fuelWatch`, [`app/api/src/fuel/`](app/api/src/fuel/)) : les `marts` de
  la base `fuel-pg` ([`../fuel-watch/`](../fuel-watch/README.md)), lus avec le rôle `fuel_home`
  en lecture seule (pool de 4 connexions, 5 s max par requête). Le front
  ([`app/web/src/components/fuel/`](app/web/src/components/fuel/), chargé à part) affiche les
  KPI nationaux, la tendance (Recharts), la carte des stations (MapLibre, fond
  [OpenFreeMap](https://openfreemap.org) sans clé, chargé **par le navigateur**) et le détail
  d'une station. La prévision J+1..J+7 (`fuelWatch.forecast`) est lue dans le schéma `forecast`
  écrit chaque matin par [`../fuel-forecast/`](../fuel-forecast/README.md) : la home ne fait pas
  tourner le modèle, elle montre la dernière prévision (en pointillé, intervalle à 80 %), le modèle
  servi et son backtest face au naïf. Sans le Secret `fuel-pg-home`, `fuelWatch` vaut `null` et la section le dit.
- **Legidata** (`Query.legidata`, [`app/api/src/legidata/`](app/api/src/legidata/)) : l'API de
  Legidata dans le cluster (repo [`mathis-lab/legidata-opendata`](https://github.com/mathis-lab/legidata-opendata),
  ns `legidata`), `/api/stats` et `/api/imports`, gardés 10 min (la base change une fois par nuit ;
  la dernière bonne réponse ressert si l'API tombe). La section du front
  ([`app/web/src/components/legidata/`](app/web/src/components/legidata/)) présente le projet et
  sa technique (architecture, lignage dbt interactif, nuit de CronJobs, problèmes résolus, infra,
  stack : texte dans
  [`app/web/src/lib/legidata.ts`](app/web/src/lib/legidata.ts) ; lignage, tests et code de chaque
  modèle **générés** depuis un checkout de legidata dans `app/web/src/lib/legidata-*.json`, lus par
  [`legidata-lineage.ts`](app/web/src/lib/legidata-lineage.ts)) avec les chiffres live : volumes,
  amendements par an, dossiers par statut, fraîcheur de chaque source. Sans `LEGIDATA_API_URL`,
  `legidata` vaut `null` et la section garde le texte sans les chiffres.
- **Chat** (`Query.agent`, `Subscription.ask`, [`app/api/src/agent/`](app/api/src/agent/)) : une
  question en langage naturel, transmise au service [`agent`](../agent/README.md) qui répond avec
  les outils des serveurs MCP. La subscription passe en **SSE** sur `/graphql` (urql
  `fetchSubscriptions`, pas de WebSocket) et relaie chaque événement de l'agent : texte, appel
  d'outil et son résultat, fin (raison d'arrêt, coût). L'API borne la question (1 000 caractères,
  10 échanges d'historique) et limite chaque visiteur à `CHAT_LIMIT` questions par
  `CHAT_WINDOW_MINUTES` (en mémoire, clé = dernier saut de `X-Forwarded-For`, posé par le proxy
  de l'Ingress) ; le budget du jour est tenu par l'agent. Le front
  ([`app/web/src/components/chat/`](app/web/src/components/chat/)) affiche les appels d'outils
  dépliables et rend le Markdown des réponses sans HTML injecté. Sans `AGENT_URL`, `agent` vaut
  `null` et la section disparaît ; agent sans clé API : `available: false`, chat fermé.
- Cluster : à venir.

Sécurité ([`app/api/src/security/`](app/api/src/security/)) : chaque réponse porte HSTS,
`nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` (géolocalisation pour le site
seul) et COOP ; les pages du site ont en plus une CSP stricte (scripts du site seulement, d'où
`public/theme.js` au lieu d'un script inline ; fond de carte OpenFreeMap ; workers `blob:` de
MapLibre). GraphiQL (`GET /graphql`) charge ses scripts depuis un CDN : pas de CSP sur `/graphql`.
Une requête GraphQL sélectionne 200 champs au plus, fragments dépliés et hors introspection : le
schéma n'a pas de cycle, l'abus possible est la largeur (des centaines d'alias d'un champ coûteux).

| Variable                             | Rôle                                                                             |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| `PORT`                               | port d'écoute (4000)                                                             |
| `STATIC_DIR`                         | front buildé (`/app/web` dans l'image) ; absent en dev                           |
| `LEGIDATA_URL`                       | lien « Voir le site » de la carte Legidata ; pas de lien sans elle               |
| `LEGIDATA_API_URL`                   | API Legidata dans le cluster (chiffres live) ; sans elle, section sans chiffres  |
| `AGENT_URL`                          | service agent (`http://agent:8000`) ; sans elle, pas de chat                     |
| `CHAT_LIMIT`, `CHAT_WINDOW_MINUTES`  | questions par visiteur et par fenêtre glissante (10 en 10 min)                   |
| `FUEL_PG_HOST`, `_PORT`, `_DATABASE` | base Fuel Watch (`fuel-pg-r`, 5432, `fuelwatch`)                                 |
| `FUEL_PG_USER`, `FUEL_PG_PASSWORD`   | rôle `fuel_home`, Secret `fuel-pg-home` (optionnel) ; sans eux, pas de dashboard |

Manifests :

- [`deployment.yaml`](deployment.yaml) : Deployment (1 réplica, non root, rootfs en lecture
  seule) + Service `home:80`.
- [`ingress.yaml`](ingress.yaml) : **tailnet seulement**, <https://portfolio.tailnet-xxxx.ts.net>
  (`tag:k8s-systems` : admins + users).
- [`networkpolicy.yaml`](networkpolicy.yaml) : entrée depuis le proxy Tailscale du ns, la
  devbox, le navigateur MCP et le kubelet ; sortie DNS, `fuel-pg:5432` (la CNP de `fuel-pg`
  accepte la home en retour), `legidata-api:8000` du ns `legidata` (accepté par la CNP de
  l'API dans le repo legidata) et `agent:8000` (accepté par [`../agent/networkpolicy.yaml`](../agent/networkpolicy.yaml)).

Déploiement, bootstrap et CI : [`systems/README.md`](../README.md).

## Développer

```bash
npm ci                                       # à la racine du repo
npm run dev -w systems/home/app/api     # :4000
npm run dev -w systems/home/app/web     # :5173, proxy /graphql → :4000
npm run codegen                              # après un changement de schema.graphql ou d'une requête
# Fuel Watch en local : base de systems/fuel-watch/app (docker compose + dbt build), puis
FUEL_PG_USER=fuelwatch FUEL_PG_PASSWORD=fuelwatch npm run dev -w systems/home/app/api
# Legidata en local : son API (repo legidata, uvicorn :8000), puis
LEGIDATA_API_URL=http://localhost:8000 npm run dev -w systems/home/app/api
# Chat en local : l'agent (systems/agent, :8000 par défaut, ici :8100), puis
AGENT_URL=http://localhost:8100 npm run dev -w systems/home/app/api
# Lignage dbt de Legidata (schéma, infobulles, code) : à relancer quand son dbt change
npm run sync:legidata -w systems/home/app/web -- --source "$PWD/../legidata"
# Tests de l'API Fuel Watch (sautés sans la variable) : marts minimaux de test/fixtures/
FUEL_TEST_DATABASE_URL=postgresql://fuelwatch:fuelwatch@localhost:5432/fuelwatch npm test
docker build -f systems/home/app/Dockerfile -t portfolio-home .
```

Ajouter un composant shadcn/ui : `npx shadcn@latest add <composant>` depuis `app/web/`
(`components.json`), ou le copier depuis la doc shadcn dans `src/components/ui/`.

## Dépannage

| Symptôme                                             | Cause probable                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------------ |
| `ImagePullBackOff`                                   | Secret `ghcr-pull` absent du ns, ou image `sha-<commit>` pas encore poussée    |
| Page blanche, « L'API ne répond pas »                | `/graphql` injoignable : logs du pod                                           |
| Ingress sans adresse                                 | operator Tailscale ; tag `tag:k8s-systems` absent de l'ACL                     |
| Rien ne répond depuis la devbox ou le navigateur MCP | CNP (`hubble observe --namespace portfolio --verdict DROPPED`)                 |
| « Données pas encore branchées » (Fuel Watch)        | Secret `fuel-pg-home` absent (cf. README de fuel-watch), pod pas redémarré     |
| Fuel Watch : erreur `permission denied`              | droits de `fuel_home` pas encore posés : attendre le prochain job `instantane` |
| Carte sans fond, points visibles                     | `tiles.openfreemap.org` injoignable depuis le navigateur                       |
| « Les chiffres de Legidata ne répondent pas »        | API Legidata down, ou CNP d'un des deux côtés (`hubble observe`, ns legidata)  |
| Pas de section « Interroger les données »            | `AGENT_URL` absente, ou `Query.agent` en erreur : logs du pod                  |
| « Le chat est fermé »                                | agent sans Secret `anthropic-api`, ou injoignable (CNP, cf. README de l'agent) |
| Réponse qui arrive d'un bloc, pas en streaming       | un proxy bufferise le SSE (`text/event-stream`) entre le navigateur et la home |
