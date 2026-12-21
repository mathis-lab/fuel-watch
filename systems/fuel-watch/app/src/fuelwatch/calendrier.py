"""Jours fériés en métropole (Code du travail, art. L3133-1), calculés.

Onze jours : neuf à date fixe, plus le lundi de Pâques, l'Ascension et le lundi de Pentecôte
(depuis la date de Pâques, comput grégorien). Ils servent de seed dbt
(`dbt/seeds/jours_feries.csv`) : `python -m fuelwatch.calendrier > dbt/seeds/jours_feries.csv`
la régénère, tests/test_calendrier.py vérifie qu'elle est à jour. Le lundi de Pentecôte reste
férié même s'il est « journée de solidarité » pour une partie des salariés.
"""

import sys
from datetime import date, timedelta

PREMIERE_ANNEE = 2007
DERNIERE_ANNEE = 2040

_FIXES = (
    (1, 1, "Jour de l'an"),
    (5, 1, "Fête du travail"),
    (5, 8, "Victoire 1945"),
    (7, 14, "Fête nationale"),
    (8, 15, "Assomption"),
    (11, 1, "Toussaint"),
    (11, 11, "Armistice 1918"),
    (12, 25, "Noël"),
)


def paques(annee: int) -> date:
    """Dimanche de Pâques (algorithme de Meeus / Jones / Butcher)."""
    a, b, c = annee % 19, annee // 100, annee % 100
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    ll = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * ll) // 451
    mois, jour = divmod(h + ll - 7 * m + 114, 31)
    return date(annee, mois, jour + 1)


def jours_feries(annee: int) -> list[tuple[date, str]]:
    p = paques(annee)
    jours = [(date(annee, m, j), nom) for m, j, nom in _FIXES]
    jours += [
        (p + timedelta(days=1), "Lundi de Pâques"),
        (p + timedelta(days=39), "Ascension"),
        (p + timedelta(days=50), "Lundi de Pentecôte"),
    ]
    # L'Ascension tombe parfois un 1er ou un 8 mai (2008, 2059…) : une ligne par jour.
    noms: dict[date, list[str]] = {}
    for d, nom in sorted(jours):
        noms.setdefault(d, []).append(nom)
    return [(d, " / ".join(n)) for d, n in noms.items()]


def seed_csv() -> str:
    lignes = ["jour,nom"]
    for annee in range(PREMIERE_ANNEE, DERNIERE_ANNEE + 1):
        lignes += [f"{d.isoformat()},{nom}" for d, nom in jours_feries(annee)]
    return "\n".join(lignes) + "\n"


if __name__ == "__main__":
    sys.stdout.write(seed_csv())
