// Contenu de la section Legidata : ce que le projet fait et comment, tiré du repo
// mathis-lab/legidata-opendata (README, kube/systems/pipeline/README.md, manifests ; relu le 26/10/2026).
// Les chiffres, eux, sont live : Query.legidata.

/** Sources officielles, par clé de `meta.import_run` (registre `legidata sources`). */
export const sources: Record<string, { name: string; publisher: string; content: string }> = {
  "senat-dosleg": {
    name: "Dosleg",
    publisher: "Sénat",
    content: "dossiers législatifs et textes déposés",
  },
  "senat-ameli": { name: "Ameli", publisher: "Sénat", content: "amendements et leur sort" },
  an: {
    name: "Open data AN",
    publisher: "Assemblée nationale",
    content: "dossiers, amendements, scrutins, acteurs, organes",
  },
  "an-unitaires": {
    name: "Open data AN, fichiers unitaires",
    publisher: "Assemblée nationale",
    content: "les mêmes jeux en un fichier par objet, pour les mises à jour du jour",
  },
  "dila-dole": {
    name: "DOLE",
    publisher: "DILA",
    content: "dossiers des lois publiées : le pont Parlement → JO",
  },
  "dila-jorf": { name: "JORF", publisher: "DILA", content: "textes publiés au Journal officiel" },
  "dila-legi": { name: "LEGI", publisher: "DILA", content: "chaque version de chaque article" },
  "textes-an": {
    name: "Textes amendés",
    publisher: "Assemblée nationale",
    content: "texte des projets et propositions, pour l'avant / après",
  },
  "textes-senat": {
    name: "Textes amendés",
    publisher: "Sénat",
    content: "texte des projets et propositions, pour l'avant / après",
  },
};

/** Au-delà, l'alerte LegidataArchiveStale se déclenche (archive-alerts.yaml). */
export const staleAfterHours = 36;

export const uses = [
  {
    title: "Suivre un dossier",
    text:
      "Recherche sans accents ni casse, puis la frise de la navette : dépôt, lectures à " +
      "l'Assemblée et au Sénat, CMP, promulgation et publication au Journal officiel.",
  },
  {
    title: "Lire un amendement",
    text:
      "Auteur, groupe, avis, sort, et l'article visé avant / après en vue diff, reconstitué " +
      "depuis le dispositif de l'amendement.",
  },
  {
    title: "Mesurer le débat",
    text:
      "Pour chaque dossier : amendements par sort, groupe, article visé, auteur, semaine de " +
      "dépôt et organe d'examen, filtrables et partageables par l'URL.",
  },
];

export const pipeline = [
  {
    step: "Sources officielles",
    command: "data.senat.fr · data.assemblee-nationale.fr · echanges.dila.gouv.fr",
    text: "Huit jeux de trois éditeurs, aussi loin que chacun remonte. Aucune republication tierce.",
  },
  {
    step: "Archive brute",
    command: "legidata archive",
    text:
      "Chaque fichier gardé sur un volume avec sa fiche (URL, sha256, en-têtes HTTP), " +
      "avant tout chargement. Tout est rejouable depuis là.",
  },
  {
    step: "Chargement brut",
    command: "legidata ingest",
    text:
      "Une source = un schéma raw_*, tel que publié. Chaque lot en une transaction (un échec " +
      "garde la version d'avant), chaque passage journalisé dans meta.import_run.",
  },
  {
    step: "Liaison dbt",
    command: "staging → intermediate → marts",
    text:
      "XML lu en SQL avec xpath(), correspondances AN ↔ Sénat ↔ JO, alinéas des textes. " +
      "Modèles et tests à chaque build.",
  },
  {
    step: "API + front",
    command: "FastAPI · Preact",
    text: "Lecture seule sur marts, avec un rôle Postgres qui ne voit rien d'autre.",
  },
];

/** Une nuit de CronJobs, heure de Paris (archive-cronjobs, ingest-cronjobs, dbt-cronjob). */
export const night = [
  { at: "23 h 30", what: "Archive DILA (JORF, LEGI, DOLE)" },
  { at: "2 h", what: "Chargement DILA : dernier dump global puis ses deltas, dans l'ordre" },
  { at: "4 h", what: "Archive Sénat (Dosleg, Ameli)" },
  { at: "5 h", what: "Archive AN · chargement Sénat" },
  { at: "6 h", what: "Archive des textes amendés, une page toutes les 5 s" },
  { at: "7 h 30", what: "Chargement AN puis des pages de textes" },
  { at: "9 h 30", what: "dbt build : modèles et tests" },
];

export const problems = [
  {
    title: "Trois institutions, aucune clé commune",
    text:
      "Un dossier de l'Assemblée, un dossier du Sénat et une loi du JO ne partagent aucun " +
      "identifiant. dbt les relie par une cascade de clés : chemin Sénat cité par l'AN, URL AN " +
      "citée par le Sénat, puis NOR, numéro de loi et cidTexte. Un test alerte si moins de 90 % " +
      "des lois promulguées depuis 1990 sont reliées au JO.",
  },
  {
    title: "Des données qui disparaissent",
    text:
      "Les deltas de la DILA quittent son serveur au bout d'une dizaine de mois : ils sont " +
      "archivés pour toujours. Les instantanés Sénat et AN ne sont gardés que si leur sha256 " +
      "change, puis élagués (7 dernières versions et une par mois), ce qui évite ~200 Go par an.",
  },
  {
    title: "Des formats hostiles",
    text:
      "Le Sénat publie des pg_dump PostgreSQL 8.4 en LATIN1 : lus ligne à ligne et jamais " +
      "exécutés, chaque bloc COPY versé tel quel. Les zips de l'AN, jusqu'à un seul XML géant " +
      "par législature, sont découpés en flux (lxml.iterparse) à mémoire bornée.",
  },
  {
    title: "Un réseau qui coupe",
    text:
      "Le CDN de l'AN coupe les zips de 400 Mo et plus : reprise HTTP Range jusqu'à 12 fois " +
      "avec attente croissante, et le morceau reçu reste sur le disque pour la nuit suivante. " +
      "Écriture atomique : un fichier présent est complet.",
  },
  {
    title: "L'avant / après d'un amendement",
    text:
      "Le texte amendé n'est pas dans l'open data. Il est archivé depuis les sites des " +
      "assemblées (une page toutes les 5 s, 5 h par nuit au plus), découpé en articles et " +
      "alinéas par dbt, et le dispositif (« remplacer… par… », « insérer… ») est appliqué dessus.",
  },
  {
    title: "Des sources officielles, garanties par le code",
    text:
      "Les données viennent uniquement de l'Assemblée, du Sénat et de la DILA, jamais d'un " +
      "site qui les republie. Ce n'est pas qu'une règle écrite : un test automatique bloque " +
      "l'ajout de toute autre source, et les jobs de téléchargement n'ont accès qu'aux sites " +
      "officiels, si bien qu'une redirection vers un autre site échoue.",
  },
];

export const ops = [
  "PostgreSQL 18 par l'opérateur CloudNativePG ; archive sur un volume Longhorn de 30 Gi, agrandi à chaud",
  "Une CiliumNetworkPolicy par rôle : l'archivage sort vers les seuls hôtes officiels sans voir Postgres, le chargement et dbt ne voient que Postgres",
  "Alerte Prometheus si un CronJob n'a pas réussi depuis 36 h, en plus de l'échec de Job",
  "CI : ruff, mypy, pytest, dbt build sur une loi réelle de bout en bout, puis kubectl diff sur chaque PR",
  "Déploiement au merge via le tailnet : identité éphémère, droits bornés au namespace, sans accès aux Secrets",
  "Versions épinglées partout (uv.lock, package.json exact, images taguées) ; exposé sur le tailnet",
];

export const stack = [
  { group: "Données", items: ["Python 3.13", "uv", "lxml", "psycopg 3", "dbt", "PostgreSQL 18"] },
  { group: "Service", items: ["FastAPI", "Preact", "Vite", "TypeScript"] },
  {
    group: "Infra",
    items: [
      "Kubernetes",
      "CloudNativePG",
      "Longhorn",
      "Cilium",
      "Tailscale",
      "Prometheus",
      "GitHub Actions",
    ],
  },
];
