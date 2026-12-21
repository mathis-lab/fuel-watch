-- Schéma forecast : ce que la prévision écrit, lu par la home (rôle fuel_home) et par le suivi
-- d'erreur (J+1..J+7 comparés au prix réalisé).
CREATE SCHEMA IF NOT EXISTS forecast;

-- Une prévision publiée : depuis le jour `origine` (dernier prix connu), pour `jour_cible`
-- = origine + horizon. Rejouer le même jour remplace la ligne (dernier modèle).
CREATE TABLE IF NOT EXISTS forecast.prediction (
    origine     date        NOT NULL,
    carburant   text        NOT NULL,
    horizon     smallint    NOT NULL CHECK (horizon BETWEEN 1 AND 7),
    jour_cible  date        NOT NULL,
    valeur      numeric(6, 3) NOT NULL, -- prévision servie (modèle ou naïf, cf. `modele`)
    p10         numeric(6, 3) NOT NULL, -- bornes à 80 %, depuis les erreurs du backtest
    p90         numeric(6, 3) NOT NULL,
    naif        numeric(6, 3) NOT NULL, -- prix du jour d'origine (modèle naïf)
    modele      text        NOT NULL,   -- lightgbm | naif
    version     text        NOT NULL,   -- version du modèle dans le registre MLflow
    calcule_le  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (origine, carburant, horizon)
);

-- Backtest de chaque version : erreur absolue moyenne du modèle et du naïf, par carburant
-- (et `tous`) et horizon, sur l'année écoulée.
CREATE TABLE IF NOT EXISTS forecast.backtest (
    version     text        NOT NULL,
    carburant   text        NOT NULL,
    horizon     smallint    NOT NULL,
    n           integer     NOT NULL,
    mae_modele  numeric(8, 5) NOT NULL,
    mae_naif    numeric(8, 5) NOT NULL,
    calcule_le  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (version, carburant, horizon)
);

-- Erreur réalisée : chaque prévision dont le jour cible est terminé, face à la médiane nationale
-- publiée ce jour-là (marts.prevision_entree). Écrite par le job (`fuelforecast suivre`) plutôt
-- qu'en vue : dbt recrée les marts à chaque passage (drop cascade), une vue dépendante sauterait.
CREATE TABLE IF NOT EXISTS forecast.erreur (
    origine         date        NOT NULL,
    carburant       text        NOT NULL,
    horizon         smallint    NOT NULL,
    jour_cible      date        NOT NULL,
    modele          text        NOT NULL,
    version         text        NOT NULL,
    reel            numeric(6, 3) NOT NULL,
    err             numeric(6, 3) NOT NULL, -- |prévision servie - réel|
    err_naif        numeric(6, 3) NOT NULL, -- |naïf - réel|
    dans_intervalle boolean     NOT NULL,   -- réel entre p10 et p90
    calcule_le      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (origine, carburant, horizon)
);

-- Lecture pour l'exporter de CloudNativePG (requêtes de systems/fuel-watch/monitoring.yaml) :
-- rôle créé par l'opérateur, membre de pg_monitor seulement, droits table par table.
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'cnpg_metrics_exporter') THEN
        GRANT USAGE ON SCHEMA forecast TO cnpg_metrics_exporter;
        GRANT SELECT ON forecast.prediction, forecast.erreur TO cnpg_metrics_exporter;
    END IF;
END
$$;

-- Lecture seule pour la home (rôle créé par CloudNativePG, cf. systems/fuel-watch).
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'fuel_home') THEN
        GRANT USAGE ON SCHEMA forecast TO fuel_home;
        GRANT SELECT ON ALL TABLES IN SCHEMA forecast TO fuel_home;
        ALTER DEFAULT PRIVILEGES IN SCHEMA forecast GRANT SELECT ON TABLES TO fuel_home;
    END IF;
END
$$;
