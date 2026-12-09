"""Additive schema 6 migration for explicit guest demo snapshots."""
from .db import engine, SessionLocal, SchemaVersion
from .guest_models import GuestSnapshot


def main():
    GuestSnapshot.__table__.create(engine, checkfirst=True)
    with SessionLocal() as db:
        if not db.get(SchemaVersion, 6):
            db.add(SchemaVersion(version=6))
            db.commit()
    print('Schema 6 guest snapshot storage ready; no visitor data was published.')


if __name__ == '__main__':
    main()
