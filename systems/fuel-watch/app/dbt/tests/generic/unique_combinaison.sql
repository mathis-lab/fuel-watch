{# Aucune ligne en double sur la combinaison de colonnes donnée (clé d'un mart). #}
{% test unique_combinaison(model, columns) %}
    select {{ columns | join(', ') }}, count(*) as n
    from {{ model }}
    group by {{ columns | join(', ') }}
    having count(*) > 1
{% endtest %}
