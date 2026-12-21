-- Vacances scolaires des zones A, B et C (métropole), une ligne par zone et période.
-- Les dates publiées sont des horodatages UTC de minuit heure de Paris : `debut` est le
-- premier jour de vacances, `fin` le jour de la reprise (exclu).
with periodes as (
    select distinct
        zones as zone,
        description,
        (start_date::timestamptz at time zone 'Europe/Paris')::date as debut,
        (end_date::timestamptz at time zone 'Europe/Paris')::date as fin
    from {{ source('raw_ext', 'vacances') }}
    where zones in ('Zone A', 'Zone B', 'Zone C')
      -- les lignes « Enseignants » décalent la rentrée d'un jour : on suit les élèves
      and coalesce(population, '-') in ('-', 'Élèves')
      and start_date is not null and end_date is not null
)

select zone, description, debut, fin
from periodes
-- une « vacance » de plus de 100 jours est une ligne mal saisie, pas des vacances
where fin > debut and fin - debut <= 100
