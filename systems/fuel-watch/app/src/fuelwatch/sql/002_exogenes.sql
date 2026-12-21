-- Données externes de la prévision (PR 3a) : Brent (EIA), EUR/USD (BCE), vacances scolaires
-- (Éducation nationale), telles que publiées. Une série datée (brent, eurusd) est complète à
-- chaque téléchargement et peut être révisée : on garde la dernière valeur publiée par jour.
-- Le calendrier scolaire est remplacé en entier à chaque chargement.
CREATE SCHEMA IF NOT EXISTS raw_ext;

CREATE TABLE IF NOT EXISTS raw_ext.brent (
    jour          date   PRIMARY KEY,
    valeur        text   NOT NULL, -- dollars par baril, tel que publié
    import_run_id bigint NOT NULL REFERENCES meta.import_run (id)
);

CREATE TABLE IF NOT EXISTS raw_ext.eurusd (
    jour          date   PRIMARY KEY,
    valeur        text   NOT NULL, -- dollars pour un euro (taux de référence BCE)
    import_run_id bigint NOT NULL REFERENCES meta.import_run (id)
);

CREATE TABLE IF NOT EXISTS raw_ext.vacances (
    description    text,
    population     text,
    start_date     text, -- horodatage UTC publié (minuit heure de Paris)
    end_date       text,
    location       text,
    zones          text,
    annee_scolaire text,
    import_run_id  bigint NOT NULL REFERENCES meta.import_run (id)
);

-- Nouvelle source du journal. Contrainte réécrite une seule fois (pas à chaque job : un
-- ALTER TABLE prend un verrou exclusif sur le journal).
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT FROM pg_constraint
        WHERE conname = 'import_run_source_check'
          AND pg_get_constraintdef(oid) LIKE '%exogene%'
    ) THEN
        ALTER TABLE meta.import_run DROP CONSTRAINT IF EXISTS import_run_source_check;
        ALTER TABLE meta.import_run ADD CONSTRAINT import_run_source_check
            CHECK (source IN ('instantane', 'jour', 'annee', 'fichier', 'exogene'));
    END IF;
END
$$;
