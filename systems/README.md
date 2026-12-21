# systems/ — les apps du portfolio et leur déploiement sur le cluster homelab

Tout ce qui tourne dans le namespace `portfolio`, **code des apps compris** : chaque app a son
dossier `systems/<app>/`, avec ses manifests, son `kustomization.yaml`, son `README.md` et son
code dans `app/`. Le namespace et les droits de la CI sont à part, dans [`../bootstrap/`](../bootstrap/).

| Dossier                                     | Contenu                                                                                 | Image                                        |
| ------------------------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------- |
| [`../bootstrap/`](../bootstrap/)            | namespace (PSA `restricted`) + droits de la CI ; appliqué **une fois par un admin**     |                                              |
| [`home/`](home/README.md)                   | home : API GraphQL + front (`app/`), Ingress tailnet, CNP                               | `ghcr.io/mathis-lab/portfolio-home`          |
| [`fuel-watch/`](fuel-watch/README.md)       | Fuel Watch : base CNPG `fuel-pg`, CronJobs d'ingestion + dbt, archive brute, CNP        | `ghcr.io/mathis-lab/portfolio-fuel-watch`    |
| [`fuel-forecast/`](fuel-forecast/README.md) | Prévision J+7 de Fuel Watch : CronJob (backtest, LightGBM), serveur MLflow, CNP         | `ghcr.io/mathis-lab/portfolio-fuel-forecast` |
| [`mcp-fuel/`](mcp-fuel/README.md)           | serveur MCP Fuel Watch au-dessus de la home, CNP ; route publique dans talos (Pomerium) | `ghcr.io/mathis-lab/portfolio-mcp-fuel`      |
| [`agent/`](agent/README.md)                 | agent conversationnel de la home : API Claude + outils des serveurs MCP, CNP            | `ghcr.io/mathis-lab/portfolio-agent`         |
| [`kustomization.yaml`](kustomization.yaml)  | toutes les apps (`kubectl apply -k systems`) ; la CI applique app par app               |                                              |

Ce qui reste dans le repo talos : l'ACL Tailscale (`tag:ci`, groupe `portfolio-deployers`), la
tuile « Portfolio » de la home du cluster, l'accès du navigateur MCP, la route publique du serveur
MCP Fuel Watch (`kube/mcp-auth/`, Pomerium) et, plus tard, celle de la home.

Les règles du repo talos s'appliquent (cf. son `CLAUDE.md`) : **rien en prod qui ne soit dans
le code**, et une **validation** avant chaque changement du cluster. Ici, la validation est le
**merge de la PR** sur `main`, après lecture de son `kubectl diff`.

## Prérequis (cluster)

- **Cilium** (CNP), **operator Tailscale** avec l'API server proxy (`k8s-operator-homelab`),
  priorityclass `systems-important`, opérateur **CloudNativePG** (Fuel Watch).
- Repo talos : grant `tag:ci` avec le groupe `portfolio-deployers` dans
  `kube/tailscale/acl-policy.jsonc`, poussé dans la policy du tailnet.

## Bootstrap (une fois, par un admin)

> Depuis la racine du repo, avec un kubeconfig admin (`tailscale configure kubeconfig
k8s-operator-homelab` ou `talos/kubeconfig` du repo talos).

```bash
kubectl config current-context   # vérifier la cible

# 1. Namespace + droits de la CI (groupe portfolio-deployers, ns portfolio seulement)
kubectl apply -f bootstrap/namespace.yaml -f bootstrap/rbac-deployer.yaml

# 2. Pull des images ghcr privées : recopier le secret de la devbox (PAT read:packages)
kubectl -n portfolio create secret generic ghcr-pull --type=kubernetes.io/dockerconfigjson \
  --from-file=.dockerconfigjson=<(kubectl -n dev get secret ghcr-pull \
    -o go-template='{{index .data ".dockerconfigjson" | base64decode}}')
```

La CI n'a **aucun droit** sur les Secrets, le RBAC ni les namespaces : tout changement de
`bootstrap/` repasse par un admin.

## CI : mise en place (une fois)

Chaque workflow d'app (ex. [`home.yml`](../.github/workflows-desactives/home.yml)) rejoint le tailnet
avec un nœud éphémère `tag:ci` ([`tailnet-kubectl`](../.github/actions/tailnet-kubectl/action.yml)) ;
l'API server proxy de l'operator l'impersonne dans le groupe `portfolio-deployers`. Aucune clé
Kubernetes ni secret Tailscale longue durée : GitHub prouve son identité par OIDC.

**Côté Tailscale** : l'identité fédérée de legidata (Settings → Trust credentials) suffit si son
subject est le joker `repo:mathis-lab@79007777/*` (tous les repos du compte). Sinon, en créer une
pour ce repo : issuer GitHub, subject `repo:mathis-lab@79007777/portfolio@<id du repo>:*`, scope
**Auth Keys : write**, tag **`tag:ci`**.

**Côté GitHub** (`mathis-lab/fuel-watch` → Settings → Secrets and variables → Actions) :
`TS_OAUTH_CLIENT_ID` (Client ID) et `TS_AUDIENCE` (Audience).

Tant que ces secrets manquent, le job `diff` des PR est sauté avec un avertissement, et le job
`deploy` de `main` échoue.

## Déployer

- **PR** : le job `diff` publie `kubectl diff -k systems/<app>` dans le résumé du run
  (rien n'est écrit).
- **Merge sur `main`** (= la validation) : build de l'image `sha-<commit>`, puis le job `deploy`
  lance, pour la home :

  ```bash
  sed -i "s/newTag: latest/newTag: sha-<commit>/" systems/home/kustomization.yaml
  kubectl diff -k systems/home
  kubectl apply -k systems/home
  kubectl rollout status deploy/home --timeout=5m
  ```

- **À la main** (même résultat, avec `latest`) : `kubectl apply -k systems`.

**Retour arrière** : relancer le job `deploy` d'un run précédent (Actions → run → _Re-run
jobs_), ou `git revert` + merge.

## Vérifier

```bash
kubectl -n portfolio get pods,svc,ingress,cnp
kubectl -n portfolio logs deploy/home
curl -s https://portfolio.tailnet-xxxx.ts.net/readyz   # depuis le tailnet
```

## Désinstaller

```bash
kubectl delete -k systems
kubectl delete -f bootstrap/rbac-deployer.yaml -f bootstrap/namespace.yaml
```
