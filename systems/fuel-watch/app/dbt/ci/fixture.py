"""Fichier de test pour `dbt build` en CI : quelques stations, 40 jours de prix jusqu'à
aujourd'hui (les marts lisent des fenêtres glissantes), au format publié.

    python dbt/ci/fixture.py /tmp/fixture.xml && fuelwatch charger /tmp/fixture.xml
"""

import random
import sys
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

# Deux grappes de stations : Bourg-en-Bresse (01) et Ajaccio (2A), dont des voisines à < 10 km.
SITES = [("01000", 46.205, 5.225), ("20000", 41.919, 8.738)]
CARBURANTS = [(1, "Gazole", 1.70), (5, "E10", 1.78), (6, "SP98", 1.92)]


def main(dest: Path) -> None:
    rng = random.Random(42)
    now = datetime.now(ZoneInfo("Europe/Paris")).replace(tzinfo=None, microsecond=0)
    lines = ['<?xml version="1.0" encoding="ISO-8859-1"?>', "<pdv_liste>"]
    pdv_id = 1000000
    for cp, lat, lon in SITES:
        for i in range(6):
            pdv_id += 1
            la = round((lat + rng.uniform(-0.05, 0.05)) * 100000)
            lo = round((lon + rng.uniform(-0.05, 0.05)) * 100000)
            pop = "A" if i == 0 else "R"
            lines.append(
                f'<pdv id="{pdv_id}" latitude="{la}" longitude="{lo}" cp="{cp}" pop="{pop}">'
            )
            lines.append(f"<adresse>{i + 1} RUE DE LA GARE</adresse><ville>VILLE {cp}</ville>")
            for cid, nom, base in CARBURANTS:
                prix = base + rng.uniform(-0.05, 0.05)
                for jour in range(40, -1, -1):
                    if rng.random() < 0.5:
                        continue
                    prix += rng.uniform(-0.02, 0.02)
                    maj = now - timedelta(days=jour, hours=rng.randint(0, 6))
                    lines.append(
                        f'<prix nom="{nom}" id="{cid}" maj="{maj:%Y-%m-%d %H:%M:%S}"'
                        f' valeur="{prix:.3f}"/>'
                    )
            if i == 1:
                debut = now - timedelta(days=1)
                lines.append(
                    f'<rupture id="6" nom="SP98" debut="{debut:%Y-%m-%d %H:%M:%S}" fin=""/>'
                )
            lines.append("</pdv>")
    # une saisie aberrante, écartée des marts
    lines.append('<pdv id="1999999" latitude="4620000" longitude="522000" cp="01000" pop="R">')
    lines.append(f'<prix nom="Gazole" id="1" maj="{now:%Y-%m-%d %H:%M:%S}" valeur="0.001"/></pdv>')
    lines.append("</pdv_liste>")
    dest.write_bytes("\n".join(lines).encode("iso-8859-1"))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
