-- Taux de référence BCE : dollars pour un euro.
select jour, valeur::numeric(8, 5) as usd_par_eur
from {{ source('raw_ext', 'eurusd') }}
where valeur::numeric > 0
