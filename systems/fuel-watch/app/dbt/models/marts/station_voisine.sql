-- Marché local : chaque paire de stations actives à moins de `rayon_marche_km`. Jointure
-- sur une grille (cellules de ~11 km, voisines comprises) pour ne pas comparer toutes les
-- paires de France.
{{ config(
    tags=['live'],
    indexes=[{'columns': ['pdv_id', 'voisin_id'], 'unique': True}],
) }}

with stations as (
    select
        pdv_id,
        latitude,
        longitude,
        floor(latitude / 0.1)::int as cy,
        floor(longitude / 0.15)::int as cx
    from {{ ref('station') }}
    where coordonnees_valides and est_active
),

paires as (
    select
        a.pdv_id,
        b.pdv_id as voisin_id,
        {{ distance_km('a.latitude', 'a.longitude', 'b.latitude', 'b.longitude') }} as distance
    from stations as a
    cross join generate_series(-1, 1) as dy (d)
    cross join generate_series(-1, 1) as dx (d)
    inner join stations as b
        on b.cy = a.cy + dy.d and b.cx = a.cx + dx.d and b.pdv_id <> a.pdv_id
)

select
    pdv_id,
    voisin_id,
    round(distance::numeric, 2) as distance_km
from paires
where distance <= {{ var('rayon_marche_km') }}
