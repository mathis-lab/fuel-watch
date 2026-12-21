-- Brent daté (Europe Brent Spot Price FOB, EIA) en dollars par baril.
select jour, valeur::numeric(8, 3) as usd_baril
from {{ source('raw_ext', 'brent') }}
where valeur::numeric > 0
