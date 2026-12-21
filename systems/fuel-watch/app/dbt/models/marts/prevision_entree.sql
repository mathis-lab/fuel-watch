-- Variables d'entrée de la prévision J+7 : un jour × un carburant, au niveau national.
-- Cible : la médiane nationale (prix_zone_jour, zone FR). Exogènes : le dernier Brent et le
-- dernier EUR/USD publiés à ce jour (avec leur date : EIA publie chaque semaine, la valeur
-- a souvent plusieurs jours), et le Brent converti en euros par litre (1 baril = 158,987 l).
-- Les décalages (ce qui était connu au moment de prévoir) se font dans l'entraînement
-- (systems/fuel-forecast), pas ici.
with prix as (
    select jour, carburant, prix_median, prix_moyen, prix_d1, prix_d9, stations
    from {{ ref('prix_zone_jour') }}
    where zone = 'FR'
),

jours as (
    select distinct jour from prix
),

brent as (
    select j.jour, b.jour as brent_jour, b.usd_baril
    from jours as j
    left join lateral (
        select jour, usd_baril from {{ ref('stg_brent') }}
        where jour <= j.jour order by jour desc limit 1
    ) as b on true
),

eurusd as (
    select j.jour, e.jour as eurusd_jour, e.usd_par_eur
    from jours as j
    left join lateral (
        select jour, usd_par_eur from {{ ref('stg_eurusd') }}
        where jour <= j.jour order by jour desc limit 1
    ) as e on true
)

select
    p.jour,
    p.carburant,
    p.prix_median,
    p.prix_moyen,
    p.prix_d1,
    p.prix_d9,
    p.stations,
    b.usd_baril as brent_usd_baril,
    b.brent_jour,
    e.usd_par_eur as eurusd,
    e.eurusd_jour,
    (b.usd_baril / e.usd_par_eur / 158.987)::numeric(8, 4) as brent_eur_litre,
    c.jour_semaine,
    c.est_ferie,
    c.zones_en_vacances,
    c.vacances_connues
from prix as p
left join brent as b on b.jour = p.jour
left join eurusd as e on e.jour = p.jour
left join {{ ref('calendrier_jour') }} as c on c.jour = p.jour
