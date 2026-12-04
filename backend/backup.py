"""Copy the live database to a single consistent file (used by scripts/backup.*)."""
import os
import sqlite3
import sys

import database as db


def main(target: str) -> None:
    source = sqlite3.connect(db.DATABASE_PATH)
    copy = sqlite3.connect(target)
    try:
        source.backup(copy)
    finally:
        copy.close()
        source.close()


if __name__ == "__main__":  # pragma: no cover
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(db.DATABASE_PATH), "backup.db"))
