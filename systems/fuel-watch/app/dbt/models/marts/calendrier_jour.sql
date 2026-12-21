-- Calendrier de la prévision, du premier jour de l'historique à 60 jours devant : jour de la
-- semaine, jour férié (seed calculé, app/src/fuelwatch/calendrier.py), zones scolaires en
-- vacances (0 à 3). Connu à l'avance : la prévision lit ces colonnes au jour prévu.
with jours as (
    select generate_series(
        '{{ var("historique_depuis") }}'::date,
        {{ aujourdhui() }} + 60,
        interval '1 day'
    )::date as jour
),

vacances as (
    select j.jour, count(distinct v.zone) as zones_en_vacances
    from jours as j
    inner join {{ ref('stg_vacances') }} as v on j.jour >= v.debut and j.jour < v.fin
    group by j.jour
)

select
    j.jour,
    extract(isodow from j.jour)::smallint as jour_semaine,
    f.nom as ferie,
    (f.jour is not null) as est_ferie,
    coalesce(v.zones_en_vacances, 0)::smallint as zones_en_vacances,
    -- le calendrier scolaire publié ne remonte pas à 2007 : avant, « inconnu », pas « 0 »
    coalesce(j.jour >= (select min(debut) from {{ ref('stg_vacances') }}), false) as vacances_connues
from jours as j
left join {{ ref('jours_feries') }} as f on f.jour = j.jour
left join vacances as v on v.jour = j.jour
