# Database Schema

## Overview

SQLite, one file (`DATABASE_PATH`, default `backend/kanban.db`; `/app/data/kanban.db` in Docker on the `kanvas-studio-data` volume). Users, sessions and board membership are relational tables. Each board's columns and cards stay a JSON blob, so the frontend's `BoardData` shape and the AI structured output map onto it directly.

The database is created and migrated by `init_database()` on startup (`backend/database.py`).

## Tables

### users

```sql
CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,          -- looked up case-insensitively
    password_hash TEXT NOT NULL,            -- "scrypt$<salt hex>$<hash hex>"
    role TEXT NOT NULL DEFAULT 'member',    -- 'admin' | 'member'
    is_active INTEGER NOT NULL DEFAULT 1,   -- disabled users cannot sign in
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

### sessions

```sql
CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,            -- sha256 of the bearer token; raw tokens are never stored
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

Sessions expire after 30 days. Logging out deletes the row; disabling a user deletes all of their sessions.

### boards

```sql
CREATE TABLE boards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,               -- the owner
    name TEXT NOT NULL DEFAULT 'My Board',
    board_data TEXT NOT NULL,               -- JSON, see below
    version INTEGER NOT NULL DEFAULT 1,     -- bumped on every save (optimistic concurrency)
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX idx_boards_user_id ON boards(user_id);
```

### board_members

```sql
CREATE TABLE board_members (
    board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (board_id, user_id)
);
CREATE INDEX idx_board_members_user_id ON board_members(user_id);
```

The owner is not stored here. A user can access a board if they own it or have a row in `board_members`. `PRAGMA foreign_keys = ON` is set on every connection, so deleting a user removes their sessions, owned boards and memberships.

## Board JSON

```json
{
  "columns": [
    { "id": "col-backlog", "title": "Backlog", "cardIds": ["card-1"] }
  ],
  "cards": {
    "card-1": {
      "id": "card-1",
      "title": "Align roadmap themes",
      "details": "Draft quarterly themes.",
      "dueDate": "2026-12-31",
      "priority": "high",
      "labels": ["strategy"],
      "assignee": "alice"
    }
  }
}
```

- `dueDate`: `YYYY-MM-DD` or `null`
- `priority`: `"low" | "medium" | "high" | null`
- `labels`: up to 10 strings
- `assignee`: a username or `null`
- Card titles 1-200 chars, details up to 5000, column titles up to 100.

Saves are validated with Pydantic; `cardIds` that point at missing cards (or repeat a card) are dropped before storing.

## Concurrency

`PUT /api/boards/{id}/data` sends the version it was based on. The update only applies `WHERE version = ?`; otherwise the API returns `409` with the latest board, and the frontend shows that version.

## Default columns

New boards (and the sample data) have four columns: `col-backlog` Backlog, `col-todo` To-do, `col-progress` In progress, `col-done` Done.

## Migrations

`init_database()` is idempotent and upgrades the original single-user schema in place:

1. Create missing tables.
2. Add missing columns (`users.role`, `users.is_active`, `boards.name`, `boards.version`).
3. Re-hash any plain-text passwords from the old schema.
4. On an empty database, seed the demo admin `user` / `password` with the sample board. It is not re-created after being deleted.
5. If no admin exists (an upgraded database), promote `user`, or the oldest account.
6. Boards that still have exactly the old five columns (`col-backlog`, `col-discovery`, `col-progress`, `col-review`, `col-done`) are converted to four: Discovery cards become To-do and Review cards join In progress (order kept, no card lost). Titles that were the old defaults (English or Korean) become the new names; titles the user chose are kept. The board version is bumped, so a browser with the old layout open reloads instead of overwriting it. Boards with any other layout are left alone, and running the migration again changes nothing.

The AI provider, model and API key are not in the database; see `backend/AGENTS.md`.
