-- Prix en vigueur chaque jour, par station et carburant, sur `historique_station_jours`
-- glissants : historique des graphiques et données d'entraînement de la prévision.
-- Incrémental : chaque nuit, les 3 derniers jours sont recalculés (un fichier du jour arrive
-- le lendemain et complète la veille) — depuis `recalcul_depuis` quand le passage a chargé
-- un fichier plus ancien —, et ce qui sort de la fenêtre est supprimé.
{{ config(
    materialized='incremental',
    incremental_strategy='delete+insert',
    unique_key=['pdv_id', 'carburant', 'jour'],
    indexes=[{'columns': ['pdv_id', 'carburant', 'jour'], 'unique': True}, {'columns': ['jour']}],
    post_hook="delete from {{ this }} where jour < " ~ aujourdhui() ~ " - " ~ var('historique_station_jours'),
) }}

{% if is_incremental() %}
    {% set depuis = "(select coalesce(max(jour), " ~ aujourdhui() ~ ") - 2 from " ~ this ~ ")" %}
    {% if var('recalcul_depuis') %}
        {# Pas avant la fenêtre : ce qui la précède serait aussitôt supprimé par le post_hook. #}
        {% set depuis = "least(" ~ depuis ~ ", greatest('" ~ var('recalcul_depuis') ~ "'::date, "
            ~ aujourdhui() ~ " - " ~ var('historique_station_jours') ~ "))" %}
    {% endif %}
{% else %}
    {% set depuis = aujourdhui() ~ " - " ~ var('historique_station_jours') %}
{% endif %}

with en_vigueur as (
    {{ prix_en_vigueur(depuis) }}
)

select pdv_id, carburant, jour, prix, jours_depuis_maj
from en_vigueur
