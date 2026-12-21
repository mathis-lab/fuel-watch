import os
import zipfile
from collections.abc import Iterator
from pathlib import Path

import psycopg
import pytest

from fuelwatch.db import connect, init_schema

FIXTURES = Path(__file__).parent / "fixtures"
DATABASE_URL = os.environ.get(
    "FUELWATCH_DATABASE_URL", "postgresql://fuelwatch:fuelwatch@localhost:5432/fuelwatch"
)


def zipped(tmp_path: Path, name: str) -> Path:
    """La fixture `name` zippée comme le publie le serveur."""
    dest = tmp_path / f"{Path(name).stem}.zip"
    with zipfile.ZipFile(dest, "w") as zf:
        zf.write(FIXTURES / name, arcname=f"PrixCarburants_{Path(name).stem}.xml")
    return dest


@pytest.fixture
def conn() -> Iterator[psycopg.Connection]:
    """Base vide (schémas raw_fuel, raw_ext et meta recréés) ; test sauté sans Postgres."""
    try:
        c = connect(DATABASE_URL)
    except psycopg.OperationalError:
        pytest.skip("Postgres injoignable (FUELWATCH_DATABASE_URL)")
    with c.cursor() as cur:
        cur.execute("DROP SCHEMA IF EXISTS raw_fuel, raw_ext, meta CASCADE")
    c.commit()
    init_schema(c)
    yield c
    c.close()
