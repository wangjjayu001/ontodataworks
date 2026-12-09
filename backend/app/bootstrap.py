"""Explicit fresh-database bootstrap, reusing the application's actual migrations."""
import asyncio

from .main import app, lifespan
from .migrate_v4 import main as migrate_v4
from .migrate_v5 import main as migrate_v5
from .migrate_guest import main as migrate_guest


async def initialize_baseline():
    async with lifespan(app):
        pass


def main():
    asyncio.run(initialize_baseline())
    migrate_v4()
    migrate_v5()
    migrate_guest()
    from .migrate_evaluation import main as migrate_evaluation
    migrate_evaluation()
    print("OntoDataWorks schema 6 initialized; no business data or approvals imported.")


if __name__ == "__main__":
    main()
