-- Marts Fuel Watch minimaux pour les tests de l'API : mêmes noms et types de colonnes que les
-- modèles dbt (systems/fuel-watch/app/dbt/models/marts/), deux stations voisines à Bourg-en-Bresse
-- et une à Ajaccio. Dates relatives à aujourd'hui (les requêtes lisent des fenêtres glissantes).
drop schema if exists marts cascade;
create schema marts;

create table marts.pipeline_etat as
select
    now() - interval '4 minutes' as dernier_instantane,
    now() - interval '1 day' as dernier_fichier_jour,
    now() - interval '20 minutes' as dernier_prix,
    3::bigint as stations_actives,
    5::bigint as prix_en_vigueur,
    date '2007-01-02' as premier_jour,
    81234567::bigint as prix_historiques,
    now() as calcule_le;

create table marts.station (
    pdv_id integer, latitude double precision, longitude double precision,
    coordonnees_valides boolean, cp text, departement text, ville text, adresse text,
    type_route text, automate_24_24 boolean, services text[], horaires jsonb,
    carburants text[], derniere_maj timestamptz, est_active boolean
);
insert into marts.station values
    (1000001, 46.20114, 5.19791, true, '01000', '01', 'SAINT-DENIS-LÈS-BOURG',
     '596 AVENUE DE TREVOUX', 'route', true, '{Lavage automatique}', null,
     '{E10,Gazole}', now(), true),
    (1000002, 46.21, 5.205, true, '01000', '01', 'BOURG-EN-BRESSE', 'AIRE DE L''AUTOROUTE',
     'autoroute', false, '{}', null, '{Gazole,SP98}', now(), true),
    (2000003, 41.919, 8.738, true, '20000', '2A', 'AJACCIO', 'ROUTE DU PORT', 'route', null,
     '{}', null, '{Gazole}', now(), true);

create table marts.prix_actuel (
    pdv_id integer, carburant text, prix numeric(6, 3), maj timestamptz, age_heures numeric,
    en_rupture boolean, latitude double precision, longitude double precision,
    coordonnees_valides boolean, departement text, ville text, type_route text,
    mediane_locale numeric(6, 3), concurrents_locaux bigint, ecart_local numeric(6, 3),
    mediane_nationale numeric(6, 3), ecart_national numeric(6, 3)
);
insert into marts.prix_actuel
    (pdv_id, carburant, prix, maj, age_heures, en_rupture, latitude, longitude,
     coordonnees_valides, departement, ville, type_route, mediane_locale, concurrents_locaux,
     ecart_local, mediane_nationale, ecart_national)
values
    (1000001, 'Gazole', 1.689, now() - interval '2 hours', 2, false, 46.20114, 5.19791, true,
     '01', 'SAINT-DENIS-LÈS-BOURG', 'route', 1.849, 1, -0.160, 1.799, -0.110),
    (1000001, 'E10', 1.759, now() - interval '1 day', 24, false, 46.20114, 5.19791, true,
     '01', 'SAINT-DENIS-LÈS-BOURG', 'route', null, 0, null, 1.759, 0.000),
    (1000002, 'Gazole', 1.849, now() - interval '3 hours', 3, false, 46.21, 5.205, true,
     '01', 'BOURG-EN-BRESSE', 'autoroute', 1.689, 1, 0.160, 1.799, 0.050),
    (1000002, 'SP98', 1.999, now() - interval '3 hours', 3, true, 46.21, 5.205, true,
     '01', 'BOURG-EN-BRESSE', 'autoroute', null, 0, null, 1.999, 0.000),
    (2000003, 'Gazole', 1.799, now() - interval '2 days', 48, false, 41.919, 8.738, true,
     '2A', 'AJACCIO', 'route', null, 0, null, 1.799, 0.000);

create table marts.prix_zone_jour (
    zone text, niveau text, carburant text, jour date, stations bigint,
    prix_moyen numeric(6, 3), prix_median numeric(6, 3), prix_d1 numeric(6, 3),
    prix_d9 numeric(6, 3)
);
insert into marts.prix_zone_jour
select 'FR', 'france', 'Gazole', (now() at time zone 'Europe/Paris')::date - d, 3,
       1.80 + d * 0.001, 1.79 + d * 0.001, 1.70, 1.85
from generate_series(0, 400) as d;

create table marts.prix_station_jour (
    pdv_id integer, carburant text, jour date, prix numeric(6, 3), jours_depuis_maj integer
);
insert into marts.prix_station_jour
select 1000001, 'Gazole', (now() at time zone 'Europe/Paris')::date - d, 1.689 + d * 0.002, 0
from generate_series(0, 120) as d;

-- Prévision (schéma écrit par systems/fuel-forecast) : deux origines pour le Gazole (la plus
-- récente est servie), le backtest de deux versions (seule la servie est rendue).
drop schema if exists forecast cascade;
create schema forecast;
create table forecast.prediction (
    origine date, carburant text, horizon smallint, jour_cible date, valeur numeric(6, 3),
    p10 numeric(6, 3), p90 numeric(6, 3), naif numeric(6, 3), modele text, version text,
    calcule_le timestamptz default now()
);
insert into forecast.prediction
select o.origine, 'Gazole', h, o.origine + h, 1.79 + h * 0.002, 1.78 + h * 0.001,
       1.80 + h * 0.003, 1.79, 'lightgbm', o.version
from (values ((now() at time zone 'Europe/Paris')::date - 1, '2'),
             ((now() at time zone 'Europe/Paris')::date - 2, '1')) as o(origine, version),
     generate_series(1, 7) as h;
create table forecast.backtest (
    version text, carburant text, horizon smallint, n integer, mae_modele numeric(8, 5),
    mae_naif numeric(8, 5), calcule_le timestamptz default now()
);
insert into forecast.backtest
select v, 'Gazole', h, 300, 0.003 * h, 0.0035 * h from unnest(array['1', '2']) as v,
       generate_series(1, 7) as h;
