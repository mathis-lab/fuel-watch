-- Prix en vigueur maintenant, par station et carburant, situé par rapport au marché local
-- (médiane des stations à moins de `rayon_marche_km`) et national. Rafraîchi toutes les
-- 10 min (tag live). Lu par la home : prix du jour, stations les moins chères autour de moi.
{{ config(
    tags=['live'],
    indexes=[
        {'columns': ['pdv_id', 'carburant'], 'unique': True},
        {'columns': ['carburant', 'prix']},
    ],
) }}

with dernier as (
    select distinct on (pdv_id, carburant)
        pdv_id, carburant, prix, maj
    from {{ ref('stg_prix') }}
    where prix_plausible
      and maj_locale >= {{ aujourdhui() }} - {{ var('jours_validite_prix') }}
    order by pdv_id, carburant, maj desc
),

ruptures as (
    select distinct pdv_id, carburant
    from {{ ref('stg_rupture') }}
    where en_cours
),

local as (
    select
        v.pdv_id,
        d.carburant,
        percentile_cont(0.5) within group (order by d.prix) as mediane,
        count(*) as concurrents
    from {{ ref('station_voisine') }} as v
    inner join dernier as d on d.pdv_id = v.voisin_id
    group by v.pdv_id, d.carburant
),

national as (
    select carburant, percentile_cont(0.5) within group (order by prix) as mediane
    from dernier
    group by carburant
)

select
    d.pdv_id,
    d.carburant,
    d.prix,
    d.maj,
    round((extract(epoch from now() - d.maj) / 3600)::numeric, 1) as age_heures,
    r.pdv_id is not null as en_rupture,
    s.latitude,
    s.longitude,
    s.coordonnees_valides,
    s.departement,
    s.ville,
    s.type_route,
    l.mediane::numeric(6, 3) as mediane_locale,
    coalesce(l.concurrents, 0) as concurrents_locaux,
    (d.prix - l.mediane)::numeric(6, 3) as ecart_local,
    n.mediane::numeric(6, 3) as mediane_nationale,
    (d.prix - n.mediane)::numeric(6, 3) as ecart_national
from dernier as d
inner join {{ ref('station') }} as s on s.pdv_id = d.pdv_id
inner join national as n on n.carburant = d.carburant
left join local as l on l.pdv_id = d.pdv_id and l.carburant = d.carburant
left join ruptures as r on r.pdv_id = d.pdv_id and r.carburant = d.carburant
