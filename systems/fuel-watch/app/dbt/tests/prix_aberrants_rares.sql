-- Les prix écartés comme aberrants (hors 0,30–4,00 €) restent rares sur 30 jours (< 0,5 %) :
-- au-delà, c'est l'unité publiée qui a changé, pas quelques saisies fausses.
{{ config(severity='warn') }}

select count(*) filter (where not prix_plausible) as aberrants, count(*) as total
from {{ ref('stg_prix') }}
where maj_locale >= {{ aujourdhui() }} - 30
having count(*) filter (where not prix_plausible) > 0.005 * count(*)
