-- Prix chaque jour, par carburant, en France (zone 'FR') et par département, depuis
-- `historique_depuis` (2007) : stations comptées, moyenne, médiane, déciles 1 et 9.
-- Incrémental : chaque nuit, les 3 derniers jours sont recalculés, et depuis
-- `recalcul_depuis` quand le passage a chargé un fichier plus ancien (année reprise).
{{ config(
    materialized='incremental',
    incremental_strategy='delete+insert',
    unique_key=['zone', 'carburant', 'jour'],
    indexes=[{'columns': ['zone', 'carburant', 'jour'], 'unique': True}],
) }}

{% if is_incremental() %}
    {% set depuis = "(select coalesce(max(jour), " ~ aujourdhui() ~ ") - 2 from " ~ this ~ ")" %}
    {% if var('recalcul_depuis') %}
        {% set depuis = "least(" ~ depuis ~ ", '" ~ var('recalcul_depuis') ~ "'::date)" %}
    {% endif %}
{% else %}
    {% set depuis = "'" ~ var('historique_depuis') ~ "'" %}
{% endif %}

with en_vigueur as (
    {{ prix_en_vigueur(depuis) }}
),

stations as (
    select pdv_id, departement from {{ ref('stg_station') }}
)

select
    case when grouping(s.departement) = 1 then 'FR' else s.departement end as zone,
    case when grouping(s.departement) = 1 then 'france' else 'departement' end as niveau,
    e.carburant,
    e.jour,
    count(*) as stations,
    avg(e.prix)::numeric(6, 3) as prix_moyen,
    (percentile_cont(0.5) within group (order by e.prix))::numeric(6, 3) as prix_median,
    (percentile_cont(0.1) within group (order by e.prix))::numeric(6, 3) as prix_d1,
    (percentile_cont(0.9) within group (order by e.prix))::numeric(6, 3) as prix_d9
from en_vigueur as e
inner join stations as s on s.pdv_id = e.pdv_id
where s.departement is not null
group by grouping sets ((e.carburant, e.jour, s.departement), (e.carburant, e.jour))
