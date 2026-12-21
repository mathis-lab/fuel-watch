-- Fraîcheur du pipeline, une ligne : chiffres live de la carte Fuel Watch sur la home.
{{ config(tags=['live']) }}

with runs as (
    select source, max(finished_at) as dernier
    from {{ source('meta', 'import_run') }}
    where status = 'succeeded'
    group by source
)

select
    (select dernier from runs where source = 'instantane') as dernier_instantane,
    (select dernier from runs where source = 'jour') as dernier_fichier_jour,
    (select max(maj) from {{ ref('prix_actuel') }}) as dernier_prix,
    (select count(distinct pdv_id) from {{ ref('prix_actuel') }}) as stations_actives,
    (select count(*) from {{ ref('prix_actuel') }}) as prix_en_vigueur,
    (select min(maj)::date from {{ source('raw_fuel', 'prix') }}) as premier_jour,
    -- estimation du planificateur : un count(*) exact sur ~80 M de lignes toutes les 10 min
    -- coûterait plus que le reste du run
    (select greatest(reltuples, 0)::bigint from pg_class
        where oid = '{{ source('raw_fuel', 'prix') }}'::regclass) as prix_historiques,
    now() as calcule_le
