-- Chaque jour, la France compte autant de stations que la somme de ses départements.
select f.carburant, f.jour, f.stations, sum(d.stations) as somme_departements
from {{ ref('prix_zone_jour') }} as f
inner join {{ ref('prix_zone_jour') }} as d
    on d.carburant = f.carburant and d.jour = f.jour and d.niveau = 'departement'
where f.niveau = 'france'
group by f.carburant, f.jour, f.stations
having f.stations <> sum(d.stations)
