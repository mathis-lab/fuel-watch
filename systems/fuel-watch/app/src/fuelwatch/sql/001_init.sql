-- Schémas : raw_fuel = l'open data tel que publié ; dbt écrit staging et marts.
CREATE SCHEMA IF NOT EXISTS raw_fuel;
CREATE SCHEMA IF NOT EXISTS meta;
CREATE SCHEMA IF NOT EXISTS marts;

-- Journal des chargements : idempotence (un fichier déjà chargé n'est pas rechargé) et
-- fraîcheur affichée par la home (marts.pipeline_etat).
CREATE TABLE IF NOT EXISTS meta.import_run (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    source        text        NOT NULL CHECK (source IN ('instantane', 'jour', 'annee', 'fichier')),
    fichier       text        NOT NULL,
    sha256        text,
    started_at    timestamptz NOT NULL DEFAULT now(),
    finished_at   timestamptz,
    status        text        NOT NULL DEFAULT 'running'
                              CHECK (status IN ('running', 'succeeded', 'failed')),
    stations      integer,
    prix_lus      bigint,
    prix_nouveaux bigint,
    error         text
);

CREATE INDEX IF NOT EXISTS import_run_source_started_idx
    ON meta.import_run (source, started_at DESC);
CREATE INDEX IF NOT EXISTS import_run_fichier_idx
    ON meta.import_run (fichier) WHERE status = 'succeeded';

-- Point de vente : dernière description connue. `vu_le` = date des données du fichier qui
-- l'a écrite ; un fichier plus ancien (reprise d'une année passée) ne l'écrase pas.
CREATE TABLE IF NOT EXISTS raw_fuel.station (
    pdv_id         integer PRIMARY KEY,
    latitude       text,
    longitude      text,
    cp             text,
    pop            text,
    adresse        text,
    ville          text,
    automate_24_24 boolean,
    horaires       jsonb,
    services       text[],
    vu_le          timestamp   NOT NULL,
    import_run_id  bigint      NOT NULL REFERENCES meta.import_run (id)
);

-- Un prix publié = un changement. `maj` est l'heure de Paris telle que publiée (sans fuseau),
-- `valeur` le texte publié (euros, ou millièmes dans les fichiers anciens).
CREATE TABLE IF NOT EXISTS raw_fuel.prix (
    pdv_id        integer   NOT NULL,
    carburant_id  smallint  NOT NULL,
    carburant     text      NOT NULL,
    maj           timestamp NOT NULL,
    valeur        text      NOT NULL,
    import_run_id bigint    NOT NULL,
    PRIMARY KEY (pdv_id, carburant_id, maj)
);

-- Lecture des derniers jours (prix_actuel toutes les 10 min, marts incrémentaux).
CREATE INDEX IF NOT EXISTS prix_maj_idx ON raw_fuel.prix (maj);

CREATE TABLE IF NOT EXISTS raw_fuel.rupture (
    pdv_id        integer   NOT NULL,
    carburant_id  smallint  NOT NULL,
    carburant     text      NOT NULL,
    debut         timestamp NOT NULL,
    fin           timestamp,
    type          text,
    import_run_id bigint    NOT NULL,
    PRIMARY KEY (pdv_id, carburant_id, debut)
);

CREATE TABLE IF NOT EXISTS raw_fuel.fermeture (
    pdv_id        integer   NOT NULL,
    debut         timestamp NOT NULL,
    fin           timestamp,
    type          text,
    import_run_id bigint    NOT NULL,
    PRIMARY KEY (pdv_id, debut)
);

-- Rôle de la home (créé par CloudNativePG, managed.roles) : lecture seule sur marts.
-- Les droits par défaut couvrent les tables que dbt (re)crée ensuite.
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'fuel_home') THEN
        GRANT USAGE ON SCHEMA marts TO fuel_home;
        GRANT SELECT ON ALL TABLES IN SCHEMA marts TO fuel_home;
        ALTER DEFAULT PRIVILEGES IN SCHEMA marts GRANT SELECT ON TABLES TO fuel_home;
    END IF;
END
$$;
