"""Explicit additive migration for platform-to-Meridian task bindings."""
from .db import engine
from .evaluation_tasks import EvaluationBinding

def main():
    with engine.begin() as conn:
        EvaluationBinding.__table__.create(conn, checkfirst=True)

if __name__ == '__main__':
    main()
