-- Points de vente, avec les carburants publiés ces 30 derniers jours. Lu par la home (carte).
{{ config(
    tags=['live'],
    indexes=[{'columns': ['pdv_id'], 'unique': True}, {'columns': ['departement']}],
) }}

with recents as (
    select
        pdv_id,
        array_agg(distinct carburant order by carburant) as carburants,
        max(maj) as derniere_maj
    from {{ ref('stg_prix') }}
    where prix_plausible
      and maj_locale >= {{ aujourdhui() }} - 30
    group by pdv_id
)

select
    s.pdv_id,
    s.latitude,
    s.longitude,
    s.coordonnees_valides,
    s.cp,
    s.departement,
    s.ville,
    s.adresse,
    s.type_route,
    s.automate_24_24,
    s.services,
    s.horaires,
    coalesce(r.carburants, '{}') as carburants,
    r.derniere_maj,
    -- a publié un prix ces 30 derniers jours
    r.pdv_id is not null as est_active
from {{ ref('stg_station') }} as s
left join recents as r on r.pdv_id = s.pdv_id
