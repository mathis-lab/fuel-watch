{# Date du jour à Paris : les prix publiés sont en heure de Paris, la base tourne en UTC. #}
{% macro aujourdhui() -%}
    (now() at time zone 'Europe/Paris')::date
{%- endmacro %}

{# Distance orthodromique (haversine) en km entre deux points en degrés WGS84. #}
{% macro distance_km(lat1, lon1, lat2, lon2) -%}
    2 * 6371 * asin(sqrt(
        power(sin(radians({{ lat2 }} - {{ lat1 }}) / 2), 2)
        + cos(radians({{ lat1 }})) * cos(radians({{ lat2 }}))
        * power(sin(radians({{ lon2 }} - {{ lon1 }}) / 2), 2)
    ))
{%- endmacro %}

{#
  Prix en vigueur chaque jour, par station et carburant, à partir du jour `depuis` (expression
  SQL de type date) : le dernier prix publié le jour même ou avant, tant qu'il a moins de
  `jours_validite_prix` jours. Une station qui ne publie plus sort des moyennes au bout de ce
  délai au lieu d'y peser avec un prix figé.
  Colonnes : pdv_id, carburant, jour, prix, jours_depuis_maj.
#}
{% macro prix_en_vigueur(depuis) -%}
    {%- set validite = var('jours_validite_prix') -%}
    with changements as (
        select pdv_id, carburant, maj_locale, prix
        from {{ ref('stg_prix') }}
        where prix_plausible
          and maj_locale >= ({{ depuis }})::date - {{ validite }}
    ),

    fin_de_jour as (
        -- dernier prix publié de chaque jour
        select distinct on (pdv_id, carburant, maj_locale::date)
            pdv_id, carburant, maj_locale::date as jour_maj, prix
        from changements
        order by pdv_id, carburant, maj_locale::date, maj_locale desc
    ),

    intervalles as (
        select
            *,
            lead(jour_maj) over (partition by pdv_id, carburant order by jour_maj) as jour_suivant
        from fin_de_jour
    )

    select
        i.pdv_id,
        i.carburant,
        j.jour::date as jour,
        i.prix,
        (j.jour::date - i.jour_maj) as jours_depuis_maj
    from intervalles as i
    cross join lateral generate_series(
        greatest(i.jour_maj, ({{ depuis }})::date)::timestamp,
        least(
            coalesce(i.jour_suivant - 1, {{ aujourdhui() }}),
            i.jour_maj + {{ validite }},
            {{ aujourdhui() }}
        )::timestamp,
        interval '1 day'
    ) as j (jour)
{%- endmacro %}
