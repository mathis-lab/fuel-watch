-- Le voisinage est symétrique et borné par le rayon du marché local.
select a.pdv_id, a.voisin_id, a.distance_km
from {{ ref('station_voisine') }} as a
left join {{ ref('station_voisine') }} as b
    on b.pdv_id = a.voisin_id and b.voisin_id = a.pdv_id
where b.pdv_id is null
   or a.distance_km > {{ var('rayon_marche_km') }}
   or a.distance_km <> b.distance_km
