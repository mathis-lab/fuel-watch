-- Ruptures de stock déclarées par les stations (temporaires ou définitives).
select
    pdv_id,
    carburant_id,
    carburant,
    debut at time zone 'Europe/Paris' as debut,
    fin at time zone 'Europe/Paris' as fin,
    type,
    (fin is null or fin at time zone 'Europe/Paris' > now()) as en_cours
from {{ source('raw_fuel', 'rupture') }}
