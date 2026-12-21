# CLAUDE.md — guide de travail sur portfolio

Le portfolio de Mathis : la home et ce qu'elle sert.

## Décisions (ne pas rouvrir sans demande)

- **Stack de la home** : React + shadcn/ui (Vite, TypeScript) ; API Node + TypeScript +
  GraphQL, **schéma d'abord** (`schema.graphql`), types générés par codegen côté API et front.
  Le front ne parle qu'à `/graphql`, par des documents typés (`graphql(...)` + urql), jamais de
  fetch à la main.
- **Python** seulement en CronJob ou en FastAPI interne derrière l'API Node.
- **Legidata** reste dans son repo, avec sa stack ; la home le lie. **talos** reste le repo du
  cluster.
- **Hébergement** : cluster Talos du homelab uniquement (seule dépense externe : la clé API
  Claude). **Exposition : tailnet** pour l'instant ; l'ouverture publique passera par talos.
- **Aucun code ni donnée** d’un employeur ou d’un client.
- Français partout (contenu, docs, commits).

## Règles

- **Organisation** : `systems/<app>/` à la racine = manifests + `kustomization.yaml` +
  `README.md` + code dans `app/` ; `bootstrap/` = namespace et droits de la CI (admin). Pas de
  `kube/` (choix de Mathis, 26/10/2026, différent de talos et legidata). Un workflow par app,
  `.github/workflows-desactives/<app>.yml`, déclenché par `paths:` sur son dossier.
- Le **déploiement** suit le `CLAUDE.md` de `mathis-lab/homelab-talos` : rien en prod qui ne soit dans
  le code, validation avant toute commande qui modifie le cluster. En CI, cette validation est le
  merge de la PR, après lecture de son `kubectl diff`.
- La CI n'a de droits que dans le ns `portfolio`, sans Secrets ni RBAC : `bootstrap/` et
  les Secrets passent par un admin (`systems/README.md`). Un nouveau type de ressource s'ajoute
  d'abord au Role de `bootstrap/rbac-deployer.yaml`.
- **Versions épinglées** partout (`package.json` exact, `package-lock.json`, images taguées,
  actions GitHub en version complète). Un bump = un changement dédié.
- **Secrets hors git** : GitHub Environments / Secrets Kubernetes. Pas d'IP, d'email ni de
  secret dans le code (le repo doit pouvoir être forké en public).
- Composants shadcn/ui : dans `app/web/src/components/ui/`, copiés tels quels (style
  `new-york`, `components.json`), adaptés seulement si besoin.
- Toute exposition (Ingress tailnet, route publique) a sa **tuile** dans la home du cluster
  (`kube/homepage/homepage.yaml` de talos), par une PR talos en parallèle.

## Avant de pousser

```bash
npm run lint && npm run format:check && npm run typecheck && npm test
npm run codegen && git status --short    # types générés à jour et commités
npm run build
kubectl kustomize systems > /dev/null
```

Signaler ce qui n'a pas pu être vérifié (cluster, tailnet, CI).
