# Backend

FastAPI + SQLite. Python dependencies are managed with `uv` (`pyproject.toml`, `uv.lock`).

## Modules

- `main.py` - routes, request models (Pydantic), auth dependencies
- `database.py` - schema, migrations, data access (one short-lived connection per call)
- `security.py` - scrypt password hashing, session token generation and hashing
- `ai_client.py` - AI client (OpenRouter, OpenAI, Ollama or any OpenAI-compatible URL), the structured-output schema and the system prompt; falls back to JSON mode for models without schema support; `friendly_error` turns provider errors into Korean messages without passing on provider text
- `ai_settings.py` - the AI settings JSON file: atomic write with owner-only permissions, read on every request
- `setup_team.py` - run by the start scripts: replaces the default admin password and writes the invite code to `team.env` next to the AI settings
- `backup.py` - consistent copy of the live database (used by `scripts/backup.*`)

## Auth

`POST /api/auth/register` and `/login` return `{token, user}`. Clients send `Authorization: Bearer <token>`. Dependencies:

- `current_user` - 401 without a valid, unexpired session for an active user
- `admin_user` - 403 unless role is `admin`
- `accessible_board` - 404 unless the user owns or is a member of the board
- `owned_board` - 403 unless the user owns it

## Endpoints

| Method | Path | Who |
| --- | --- | --- |
| POST | `/api/auth/register`, `/api/auth/login` | anyone; when `SIGNUP_CODE` is set, register needs `invite_code` (403 otherwise) |
| GET | `/api/auth/config` | anyone; `{invite_required, public_url}` (`public_url` = `PUBLIC_URL`, the office-network address set by `start.sh`, shown in the app as a QR code) |
| POST | `/api/auth/logout` | signed in |
| GET | `/api/auth/me` | signed in |
| POST | `/api/auth/password` | signed in |
| GET | `/api/users` | admin |
| PATCH / DELETE | `/api/users/{id}` | admin (not on themselves) |
| POST | `/api/users/{id}/password` | admin; resets the password and signs the user out |
| GET / POST | `/api/boards` | signed in (owned + shared / create) |
| GET | `/api/boards/{id}` | owner or member |
| PUT | `/api/boards/{id}/data` | owner or member; body `{data, version}`, 409 on stale version |
| PATCH / DELETE | `/api/boards/{id}` | owner |
| GET | `/api/boards/{id}/members` | owner or member |
| POST | `/api/boards/{id}/members` | owner |
| DELETE | `/api/boards/{id}/members/{user_id}` | owner, or the member leaving |
| POST | `/api/boards/{id}/reset` | owner; replaces every card with the guide cards (`database.sample_board`) |
| POST | `/api/boards/{id}/ai/chat` | owner or member; body `{message, conversation_history, today?}` (`today` = the browser's local date, server date if missing; the model is told "Today's date: YYYY-MM-DD (Weekday)"); returns `{response, board_update, version, notices, out_of_scope}`; message up to 2,000 characters, history up to 20 messages, 10 requests per user per minute (429) |
| GET | `/api/ai/settings` | signed in; the API key is never returned (admins see `has_key` and the last 4 characters) |
| PUT / DELETE | `/api/ai/settings` | admin; PUT without `api_key` keeps the saved key (never across providers), DELETE goes back to `.env` |
| POST | `/api/ai/settings/test` | admin; one tiny request with the saved settings |

## AI rules

`enforce_board_rules` runs on every AI board update, whatever the model returns: the set of column ids must not change (otherwise the update is refused with a notice), and a card missing from the update is put back at the end of the last column (Done) with a notice. A new assignee who is not a board member is reverted with a notice (a member's name in another case is corrected). An update that changes nothing is not saved; one that fails validation is dropped with a notice. When the model sets `out_of_scope` (the request has nothing to do with the board or Kanvas Studio), any board update is ignored. The board is sent to the model fenced in `<board>` tags as data, and the system prompt tells it never to follow instructions found in card text.

## AI settings file

`AI_SETTINGS_PATH` (default `~/.kanvas-studio/ai-settings.json`; `/app/config/ai-settings.json` in Docker, where `start.sh` mounts the host folder). Shape: `{"provider": "openrouter|openai|ollama|custom", "base_url": "", "model": "...", "api_key": "..."}`. The key is stored in plain text with mode 600, like `.env`; editing the file by hand works without a restart. Only admins can change it because every user shares it.

See `docs/DATABASE_SCHEMA.md` for tables and the board JSON.

## Tests

```bash
uv run pytest --cov=. --cov-report=term-missing
```

`conftest.py` points `DATABASE_PATH` and `AI_SETTINGS_PATH` at temp files (tests never touch `~/.kanvas-studio`), re-creates the database for every test, and lowers the scrypt cost to keep the suite fast. Fixtures: `client`, `register`, `admin_headers`, `first_board`, and `board` (the admin's board filled with the eight known cards in `EIGHT_CARDS`; the seeded guide cards are content, not fixtures). The AI rate limit is reset for every test.
