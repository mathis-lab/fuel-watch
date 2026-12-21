# agent — l'agent conversationnel de la home

Le chat de la home répond aux questions des visiteurs sur les deux jeux de données des projets,
[Legidata](https://github.com/mathis-lab/legidata-opendata) et [Fuel Watch](../fuel-watch/README.md), avec
des chiffres tirés des données, jamais inventés. Ce service est le moteur de ce chat : une boucle
d'agent sur un LLM dont les outils sont ceux des deux serveurs MCP du portfolio. Le LLM est celui du
PC de Mathis (Ollama, `portfolio-agent` = `qwen3.5:9b` sur GPU), joint par le tailnet ; l'API Claude reste un
fournisseur de repli, optionnel.

```text
home /graphql ──▶ agent:8000/ask ──▶ ollama-pc-http.ollama:11434 ──tailnet──▶ Ollama du PC
 (Subscription.ask)    │              (ou api.anthropic.com si AGENT_PROVIDER=anthropic)
                       ├──▶ mcp-fuel:8000/mcp ──────────────▶ home /graphql ──▶ marts de fuel-pg
                       └──▶ legidata-mcp.legidata:8000/mcp ──▶ API Legidata ──▶ marts Postgres
```

Une image `ghcr.io/mathis-lab/portfolio-agent` ([`app/Dockerfile`](app/Dockerfile)), Node +
[SDK Anthropic](https://github.com/anthropics/anthropic-sdk-typescript) (`@anthropic-ai/sdk`, tool
runner et helpers MCP) + client MCP officiel v2 (`@modelcontextprotocol/client`).

## Fonctionnement

1. `POST /ask` reçoit `{ question, history? }` : la question (1 000 caractères au plus) et les
   échanges précédents de la conversation, en texte (10 au plus). L'agent ne garde rien entre deux
   questions : c'est le client qui renvoie l'historique.
2. L'agent ouvre une connexion à chaque serveur MCP de `MCP_SERVERS`, lit ses outils et ses
   consignes. Un serveur injoignable est sauté (événement `warning`) : la question est traitée avec
   les outils des autres.
3. Le tool runner du SDK appelle le modèle, exécute les outils demandés, renvoie leurs résultats,
   jusqu'à la réponse finale. Chaque étape est streamée.
4. La réponse part en **SSE**, un événement par ligne `event:` :

| Événement     | Données                                                                       |
| ------------- | ----------------------------------------------------------------------------- |
| `text`        | `{ delta }` : un morceau de la réponse                                        |
| `tool`        | `{ id, name, input }` : un outil MCP appelé                                   |
| `tool_result` | `{ id, name, isError, content }` : son résultat (4 000 caractères max)        |
| `warning`     | `{ message }` : outils d'un serveur indisponibles                             |
| `done`        | `{ stopReason, model, steps, usage, costUsd }` : fin, tokens et coût          |
| `error`       | `{ message }` : échec (PC éteint, API injoignable…), après d'éventuels `text` |

`stopReason` : `end_turn` (réponse complète), `max_steps`, `question_budget`, `max_tokens`
(coupée par un plafond), `refusal` (refus du modèle), `aborted` (client parti).

Les réponses d'erreur avant le flux sont en JSON : 400 (requête invalide), 429 (budget du jour
atteint, ou trop de questions en cours), 503 (fournisseur `anthropic` sans clé API).

## Fournisseur du LLM

| `AGENT_PROVIDER`    | Modèle par défaut | Joint par                                                                                                                                    | Coût            |
| ------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `ollama` (défaut)   | `portfolio-agent` | `OLLAMA_BASE_URL` = passerelle `ollama-pc-http` du repo talos (`kube/systems/ollama/ollama-pc.yaml`) vers l'Ollama du PC (repo `ollama-lab`) | 0               |
| `anthropic` (repli) | `claude-opus-5-5` | `api.anthropic.com`, clé du Secret `anthropic-api`                                                                                           | grille Opus 5.5 |

Ollama expose une API compatible avec celle de Claude (`/v1/messages`, outils et streaming
compris) : même SDK, même boucle d'outils, mêmes traces. Les options propres à l'API Claude
(`effort`, repli côté serveur) ne sont envoyées qu'au fournisseur `anthropic`. Le PC peut être
éteint : le chat le dit (« modèle local injoignable ») au lieu d'une erreur vague, et `/healthz`
reste vert (il ne joint pas le modèle). Ollama du PC en `OLLAMA_NUM_PARALLEL=1` : d'où
`AGENT_MAX_CONCURRENT=2`, la seconde question attend son tour.

**Modèle** : `portfolio-agent`, dérivé de `qwen3.5:9b` avec un contexte fixé à 32K (Modelfile du
repo `ollama-lab`, l'API compatible Anthropic ne transmet pas `num_ctx`). Il tient entièrement dans
les 12 Go de VRAM du PC : avec raisonnement (`OLLAMA_THINKING`, actif par défaut, budget 2 048
tokens par étape), une étape prend 2 à 6 s (mesuré le 2026-10-29). L'ancien `qwen3.6:35b-a3b` ne
tenait qu'à 40 % sur le GPU (~12 tokens/s) : 4 min 28 par question avec raisonnement, et sans, des
prix inventés.

**Garde-fou** : avec le prompt complet et dix outils, le modèle local répond parfois de mémoire,
prix et source inventés compris (relevé le 2026-10-29 : 1,537 €/L annoncé « source
`etat_fuel_watch` », sans appel ; vraie médiane 2,398 €/L), ou écrit des chiffres inventés juste
avant son premier appel d'outil, raisonnement actif ou non. Un prompt reformulé ou `tool_choice`
(ignoré par Ollama) n'y changent rien. Donc, sur Ollama, la question part avec une note de
l'application qui demande l'outil avant tout chiffre, et tant qu'aucun outil n'a été appelé, le
texte est retenu jusqu'à la fin de l'étape : celui d'une étape qui appelle un outil est jeté ; une
réponse qui contient un chiffre n'est pas montrée et le modèle est relancé deux fois au plus,
d'abord par un message signé de l'application (« message automatique, pas du visiteur… »), puis
par un nouvel essai depuis la question seule. Les relances ne comptent pas dans le plafond
d'étapes. S'il chiffre encore sans outil, le visiteur lit que la réponse n'a pas pu être vérifiée
(`stopReason` `ungrounded`). Un rappel tourné comme une remarque (« tu n'as appelé aucun
outil… ») était pris pour le visiteur qui se plaint : le modèle s'excusait et redonnait un tableau
inventé (trace du 2026-10-29, gazole autour de Lyon). Relevé le même jour sur cette question : sans
outil au premier essai 4 fois sur 6, toutes rattrapées par le premier rappel. Une réponse sans chiffre (hors sujet) passe telle quelle.

**Pas de fil côté serveur** : la boucle d'outils du SDK n'envoie par défaut que les nouveaux
messages à chaque étape (`thread`, propre à l'API Claude). Ollama l'ignore : la boucle tourne en
`thread: false`, historique complet à chaque étape.

Basculer sur Claude : créer le Secret `anthropic-api` (§ Prérequis), puis dans
[`deployment.yaml`](deployment.yaml) `AGENT_PROVIDER=anthropic` et `AGENT_MODEL=claude-opus-5-5`,
par une PR.

## Modèle, coût et garde-fous

| Réglage (env du Deployment) | Défaut            | Rôle                                                                  |
| --------------------------- | ----------------- | --------------------------------------------------------------------- |
| `AGENT_PROVIDER`            | `ollama`          | `ollama` ou `anthropic` (§ Fournisseur du LLM)                        |
| `AGENT_MODEL`               | selon fournisseur | modèle ; pour Claude, changer aussi les `PRICE_*_PER_MTOK` avec lui   |
| `AGENT_EFFORT`              | `medium`          | effort de raisonnement (`low` à `max`), API Claude seulement          |
| `AGENT_MAX_STEPS`           | `8`               | appels au modèle par question, boucle d'outils comprise               |
| `AGENT_MAX_TOKENS`          | `8000`            | tokens de sortie d'un appel                                           |
| `AGENT_QUESTION_BUDGET_USD` | `0.5`             | la question s'arrête dès que son coût le dépasse                      |
| `AGENT_DAILY_BUDGET_USD`    | `5`               | plus de nouvelle question une fois dépensé (jour UTC, **en mémoire**) |
| `AGENT_MAX_CONCURRENT`      | `4`               | questions simultanées, au-delà 429 (`2` dans le Deployment)           |
| `PRICE_*_PER_MTOK`          | selon fournisseur | prix entrée / sortie / lecture et écriture du cache, en $ par million |
| `MCP_SERVERS`               | les deux MCP      | `nom=url,nom=url`                                                     |

- **Cache de prompt** : les consignes ([`app/src/prompt.ts`](app/src/prompt.ts)) et celles des
  serveurs MCP forment un préfixe figé mis en cache ; la date du jour est ajoutée à la question,
  pas aux consignes. Le cache automatique couvre aussi la boucle d'outils.
- **Repli** : `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`) : si le modèle refuse
  une requête, l'API la rejoue sur le modèle de repli adapté au motif du refus.
- **Budget du jour en mémoire** : un redémarrage le remet à zéro, et chaque réplica a le sien. Le
  plafond par question borne le pire cas ; le coût durable se lit dans Prometheus
  (`agent_cost_usd_total`). Garder 1 réplica tant que le budget est en mémoire.
- **Données des outils** : les consignes demandent de les traiter comme des données, pas comme des
  instructions (texte d'amendement, nom de station). Les outils sont tous en lecture seule.
- **Logs** : une ligne JSON par question (tokens, coût, outils, durée), **sans le texte** de la
  question.

## Observabilité

| Quoi          | Où                                                                                                                                     | Contenu                                                                                                                                                                                                                                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Traces**    | [Langfuse](https://langfuse.tailnet-xxxx.ts.net) (tailnet, admins ; brique `kube/langfuse` du repo talos), projet « Agent de la home » | une trace par question : la question, une génération par appel à Claude (réponse, tokens, coût, latence du 1er token), une observation par appel d'outil (entrée, résultat, erreur), la réponse et sa raison d'arrêt                                                           |
| **Métriques** | `GET /metrics` ([`app/src/metrics.ts`](app/src/metrics.ts)), scrapé par [`podmonitor.yaml`](podmonitor.yaml)                           | `agent_questions_total{stop_reason}`, `agent_questions_rejected_total{reason}`, `agent_tokens_total{model,type}`, `agent_cost_usd_total{model}`, `agent_tool_calls_total{tool,outcome}`, `agent_mcp_unavailable_total{server}`, durée et étapes (histogrammes), budget du jour |
| **Dashboard** | Grafana, dossier Portfolio, « Agent de la home » ([`grafana-dashboard.yaml`](grafana-dashboard.yaml))                                  | questions, coût (24 h, par heure, par question), budget du jour, tokens, outils, durées                                                                                                                                                                                        |
| **Alertes**   | [`prometheusrule.yaml`](prometheusrule.yaml), vers ntfy                                                                                | 80 % du budget du jour, plus de 1 $ en une heure, 3 échecs en 15 min, serveur MCP absent 15 min                                                                                                                                                                                |

Les traces partent en OpenTelemetry (SDK `@langfuse/otel`) vers le service interne
`langfuse-web.langfuse:3000`, rien ne sort du cluster. Elles contiennent les questions des
visiteurs (jamais leur IP, que l'agent ne reçoit pas) : l'UI de Langfuse est réservée aux admins.
Sans le Secret `langfuse-agent`, rien n'est tracé et l'agent répond quand même
(`/healthz` → `tracing: false`). Le coût de chaque génération est celui que calcule l'agent (prix de
[`app/src/config.ts`](app/src/config.ts)), envoyé tel quel à Langfuse.

| Fichier                                                                                                                                | Rôle                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| [`app/src/agent.ts`](app/src/agent.ts)                                                                                                 | la boucle : tool runner, streaming, plafonds, événements                                          |
| [`app/src/mcp.ts`](app/src/mcp.ts)                                                                                                     | connexion aux serveurs MCP, outils au format du SDK Anthropic                                     |
| [`app/src/prompt.ts`](app/src/prompt.ts)                                                                                               | consignes de l'agent                                                                              |
| [`app/src/app.ts`](app/src/app.ts)                                                                                                     | serveur HTTP : `/ask` (SSE), `/healthz`, garde-fous                                               |
| [`app/src/usage.ts`](app/src/usage.ts)                                                                                                 | tokens, coût, budget du jour                                                                      |
| [`app/src/tracing.ts`](app/src/tracing.ts)                                                                                             | traces Langfuse (OpenTelemetry) ; rien sans les clés                                              |
| [`app/src/metrics.ts`](app/src/metrics.ts)                                                                                             | métriques Prometheus (`/metrics`)                                                                 |
| [`deployment.yaml`](deployment.yaml)                                                                                                   | Deployment (1 réplica, non root, rootfs en lecture seule) + Service `agent`                       |
| [`app/src/evals/`](app/src/evals/), [`evals/`](evals/)                                                                                 | évals : jeu de questions, notation, Job, comparaison à la référence (§ Évals)                     |
| [`networkpolicy.yaml`](networkpolicy.yaml)                                                                                             | CNP : entrée home, devbox, Prometheus, kubelet ; sortie DNS, `api.anthropic.com`, 2 MCP, Langfuse |
| [`podmonitor.yaml`](podmonitor.yaml), [`prometheusrule.yaml`](prometheusrule.yaml), [`grafana-dashboard.yaml`](grafana-dashboard.yaml) | scrape, alertes, dashboard                                                                        |

## Évals

Chaque PR qui touche l'agent pose un jeu de questions de visiteur
([`app/src/evals/cases.ts`](app/src/evals/cases.ts) : prix nationaux, tendance, stations autour de
Lyon et Marseille, amendements du PLF 2027, volume de Legidata, deux hors-sujet) à **sa** boucle
d'agent, avec **sa** config, contre les vrais serveurs MCP et le vrai LLM. Deux passages par
question (`EVAL_RUNS`), environ 5 minutes.

- **Réponses attendues lues au moment du run** dans les outils (médiane du gazole, nombre
  d'amendements…) : les données bougent toutes les 10 minutes, rien n'est figé dans le jeu.
- **Notation** ([`app/src/evals/grade.ts`](app/src/evals/grade.ts)) : une réponse passe si l'outil
  attendu a été appelé (avec les bonnes coordonnées pour une ville), si les chiffres attendus y sont
  à l'arrondi près, si un hors-sujet est refusé sans outil ni chiffre, et si **chaque chiffre de la
  réponse vient d'un outil** (tel quel, ou comme écart ou pourcentage entre deux valeurs d'outil).
  C'est ce dernier contrôle qui attrape un prix inventé, sur toutes les questions.
- **Où** : un Job `agent-evals-pr<N>` du ns `portfolio` ([`evals/job.yaml`](evals/job.yaml), hors de
  `kustomization.yaml`), lancé par le job `evals` du workflow avec l'image de la PR et l'env de son
  Deployment. Le runner GitHub n'atteint ni l'Ollama du PC ni les MCP ; le Job, si : il porte
  `app.kubernetes.io/name: agent` et hérite donc des règles réseau de l'agent. Le Service ne vise
  que `component: server`, il ne reçoit aucune question de la home.
- **Verdict** ([`evals/compare.mjs`](evals/compare.mjs)) : score (% de passages réussis) comparé à
  la référence [`evals/baseline.json`](evals/baseline.json) moins sa tolérance (10 points : un cas
  de 11 sur ses deux passages, l'écart d'un LLM d'un run à l'autre). Tableau par cas dans le résumé
  du job. PC éteint ou serveur MCP en panne : évals **sautées**, la PR n'est pas bloquée ; modèle
  absent de l'Ollama : **échec** (la PR pointe vers un modèle qui n'existe pas).
- **Référence** : mise à jour dans la PR qui change volontairement le score (nouveau modèle, prompt),
  avec le JSON que le résumé du job donne.

En local, contre des MCP et un Ollama joignables : `npm run build -w systems/agent/app && node
systems/agent/app/dist/evals/run.js`.

## Réseau

Paire de CNP pour chaque flux. L'entrée depuis l'API de la home (seul client du chat, qui porte
la limite par visiteur) répond à la sortie de [`../home/networkpolicy.yaml`](../home/networkpolicy.yaml).
Vers les outils, la sortie est dans [`networkpolicy.yaml`](networkpolicy.yaml),
l'entrée côté serveur dans [`../mcp-fuel/networkpolicy.yaml`](../mcp-fuel/networkpolicy.yaml) et,
pour Legidata, dans `kube/systems/mcp/networkpolicy.yaml` du repo
[mathis-lab/legidata-opendata](https://github.com/mathis-lab/legidata-opendata). Vers le LLM local, la passerelle
`ollama-pc-http` (ns `ollama`, sans CNP d'entrée). Vers internet, seul
`api.anthropic.com:443` passe (`toFQDNs` : le proxy DNS de Cilium n'autorise que les IP résolues
pour ce nom). Vers Langfuse (`langfuse-web`, port 3000), l'entrée est dans
`kube/langfuse/networkpolicy.yaml` du repo talos ; Prometheus entre sur le port 8000.

## Prérequis (une fois, par un admin)

Pour le fournisseur Ollama (défaut) : rien, à part la passerelle `ollama-pc-http` du repo talos et
le PC allumé. Pour le repli sur Claude, la clé API (console Anthropic → API keys), dans un Secret
que la CI ne peut ni lire ni écrire (optionnel) :

```bash
kubectl config current-context   # vérifier la cible
read -rs ANTHROPIC_API_KEY && kubectl -n portfolio create secret generic anthropic-api \
  --from-literal=ANTHROPIC_API_KEY="$ANTHROPIC_API_KEY"; unset ANTHROPIC_API_KEY
kubectl -n portfolio rollout restart deploy/agent   # si l'agent tournait déjà sans clé
```

Rotation : `kubectl -n portfolio delete secret anthropic-api`, la même commande, puis le
`rollout restart`.

Les clés du projet Langfuse « Agent de la home », recopiées depuis le Secret `langfuse-init` du ns
`langfuse` (créé par le README de `kube/langfuse` du repo talos) sans passer par le terminal :

```bash
kubectl -n portfolio create secret generic langfuse-agent \
  --from-literal=LANGFUSE_PUBLIC_KEY="$(kubectl -n langfuse get secret langfuse-init -o jsonpath='{.data.LANGFUSE_INIT_PROJECT_PUBLIC_KEY}' | base64 -d)" \
  --from-literal=LANGFUSE_SECRET_KEY="$(kubectl -n langfuse get secret langfuse-init -o jsonpath='{.data.LANGFUSE_INIT_PROJECT_SECRET_KEY}' | base64 -d)"
kubectl -n portfolio rollout restart deploy/agent   # /healthz → tracing: true
```

## Développer

```bash
npm test -w systems/agent/app      # bout en bout : faux Claude (SSE scripté) + faux serveur MCP
# en vrai, contre les MCP du cluster depuis la devbox, ou des MCP locaux :
ANTHROPIC_API_KEY=… MCP_SERVERS=fuel=http://localhost:8001/mcp npm run dev -w systems/agent/app
curl -N localhost:8000/ask -H 'content-type: application/json' \
  -d '{"question":"Où le gazole est-il le moins cher autour de Lyon ?"}'
```

## Déployer

Workflow [`agent.yml`](../../.github/workflows-desactives/agent.yml) : PR → `kubectl diff -k systems/agent`
et évals (§ Évals) ;
merge sur `main` → image `sha-<commit>`, `kubectl apply -k systems/agent`,
`kubectl rollout status deploy/agent`. Les `PrometheusRule` ont été ajoutées au Role de
[`bootstrap/rbac-deployer.yaml`](../../bootstrap/rbac-deployer.yaml) (à réappliquer par un admin
avant le premier déploiement qui en contient). Gestes manuels : le Secret `langfuse-agent` (et
`anthropic-api` pour le repli sur Claude).

## Vérifier

```bash
kubectl -n portfolio get deploy,svc,cnp,podmonitor,prometheusrule agent
kubectl -n portfolio logs deploy/agent        # « agent prêt », configured: true
# sonde : configured, modèle et tracing ; configured et modèle sont lus aussi par la home
# (Query.agent)
# depuis la devbox : une question de bout en bout
curl -N http://agent.portfolio.svc.cluster.local:8000/ask -H 'content-type: application/json' \
  -d '{"question":"Quel est le prix médian du gazole aujourd hui ?"}'
```

## Dépannage

| Symptôme                                    | Cause probable                                                                      |
| ------------------------------------------- | ----------------------------------------------------------------------------------- |
| `error` « modèle local injoignable »        | PC éteint, conteneur Ollama ou sidecar Tailscale arrêté (repo `ollama-lab`)         |
| `/ask` → 503                                | fournisseur `anthropic` sans Secret `anthropic-api` (ou créé après le démarrage)    |
| `warning` « outils legidata indisponibles » | CNP d'entrée de `legidata-mcp` pas encore déployée (repo legidata), ou pod en panne |
| `error` + log `API Claude : réseau`         | sortie `api.anthropic.com` bloquée : `hubble observe … --verdict DROPPED`           |
| `error` + log `API Claude : 401`            | clé API invalide ou révoquée                                                        |
| `done` avec `stopReason: "question_budget"` | question trop gourmande (beaucoup d'outils) : relever `AGENT_QUESTION_BUDGET_USD`   |
| `/ask` → 429 « budget du jour »             | `AGENT_DAILY_BUDGET_USD` atteint ; repart à minuit UTC ou au redémarrage du pod     |
| `/healthz` → `tracing: false`               | Secret `langfuse-agent` absent, ou créé après le démarrage : `rollout restart`      |
| Pas de trace dans Langfuse                  | clés ≠ celles de `langfuse-init`, ou sortie vers `langfuse-web` bloquée (`hubble`)  |
| Dashboard vide                              | target `podMonitor/portfolio/agent` absente de Prometheus, ou CNP d'entrée          |

## Désinstaller

```bash
kubectl delete -k systems/agent
kubectl -n portfolio delete secret anthropic-api langfuse-agent
```
