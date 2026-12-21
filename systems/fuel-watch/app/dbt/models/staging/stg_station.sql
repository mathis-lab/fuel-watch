-- Points de vente : coordonnées en degrés WGS84, département, type de route.
with source as (
    select * from {{ source('raw_fuel', 'station') }}
),

nombres as (
    select
        *,
        case when latitude ~ '^-?[0-9]+(\.[0-9]+)?$' then latitude::numeric end as lat_publiee,
        case when longitude ~ '^-?[0-9]+(\.[0-9]+)?$' then longitude::numeric end as lon_publiee
    from source
),

final as (
    select
        pdv_id,
        -- PTV_GEODECIMAL (degrés × 100 000) ; quelques fiches anciennes sont déjà en degrés
        (case when abs(lat_publiee) > 90 then lat_publiee / 100000 else lat_publiee end)::double precision
            as latitude,
        (case when abs(lon_publiee) > 180 then lon_publiee / 100000 else lon_publiee end)::double precision
            as longitude,
        cp,
        case
            when cp ~ '^97' then left(cp, 3)
            when cp ~ '^20' then case when cp < '20200' then '2A' else '2B' end
            else left(cp, 2)
        end as departement,
        case pop when 'A' then 'autoroute' when 'R' then 'route' end as type_route,
        adresse,
        ville,
        automate_24_24,
        horaires,
        coalesce(services, '{}') as services,
        vu_le
    from nombres
)

select
    *,
    -- France métropolitaine et Corse (le périmètre de l'open data) ; le reste = coordonnées fausses
    coalesce(latitude between 41.0 and 51.5 and longitude between -5.5 and 10.0, false)
        as coordonnees_valides
from final
