## Quoi / pourquoi

<!-- App(s) touchée(s) et raison du changement. -->

## Impact au merge (= déploiement)

<!-- Ce que le job deploy applique (kubectl apply -k systems/<app>) et son impact :
     restart, indisponibilité, migration… Lire le kubectl diff du job `diff` avant de merger. -->

## Checklist

- [ ] lint, format, typecheck, tests et build passent ; codegen à jour
- [ ] README de l'app à jour
- [ ] Aucun secret, IP ou email en clair ; aucune donnée client
- [ ] Exposition : tuile dans la home du cluster (PR talos) — ou **N/A** : pas de changement d'exposition
- [ ] Changement de `bootstrap/` signalé (appliqué à la main par un admin)
- [ ] Ce qui n'est pas vérifiable hors cluster est signalé
