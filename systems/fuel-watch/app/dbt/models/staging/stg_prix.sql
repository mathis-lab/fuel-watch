-- Changements de prix : euros (les fichiers anciens publient des millièmes), horodatage UTC.
with source as (
    select * from {{ source('raw_fuel', 'prix') }}
),

valeurs as (
    select
        *,
        case when valeur ~ '^[0-9]+(\.[0-9]+)?$' then valeur::numeric end as valeur_publiee
    from source
),

final as (
    select
        pdv_id,
        carburant_id,
        carburant,
        maj as maj_locale,
        maj at time zone 'Europe/Paris' as maj,
        (case when valeur_publiee >= 100 then valeur_publiee / 1000 else valeur_publiee end)::numeric(6, 3)
            as prix
    from valeurs
)

select
    *,
    -- Saisies aberrantes (0,001 €, 9,999 €…) : gardées en brut, écartées des marts.
    coalesce(prix between 0.3 and 4.0, false) as prix_plausible
from final
