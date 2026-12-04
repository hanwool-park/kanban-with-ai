# Kanvas Studio

Kanvas Studio (Kanban + Canvas) is a team work board with an AI assistant. One computer in the office runs it; everyone else opens it in a browser, or adds it to an iPhone or iPad home screen or a Mac's Dock and uses it like an app.

## What it does

- Accounts: sign up with the team's invite code, sign in, change your password; sessions survive a reload
- Admins manage users: roles, disable/enable, delete, password reset
- Each user owns any number of boards and shares them with other users as members
- A board has four fixed columns that can be renamed: Backlog, To-do, In progress, Done
- Cards move by drag and drop (mouse, a long press on touch screens, or the keyboard) and hold a title, details (Obsidian-style Markdown shown formatted while typing), due date, priority, labels and an assignee
- The AI chat sidebar answers questions about the current board and creates, edits or moves its cards. It offers quick requests and explains what it cannot do (account or board management, adding or removing columns). It never deletes a card: a "delete" request moves it to Done
- Admins set the AI provider, model and API key in the chat settings. They are kept in a JSON file on the server computer (`~/.kanvas-studio/ai-settings.json`), not in the database; without the file the server uses `.env`
- Back, forward and save buttons in the header and the card editor, because an app on the home screen has no browser toolbar. The address keeps the board, the open card and the Users screen
- The settings dialog (avatar button): account actions, how to add the app to a home screen with a QR code for phones, and a coffee-for-the-developer KakaoPay link with its QR code
- The "Kanvas Studio" logo in the header returns to the board screen

## Where the data lives

Everything runs in one Docker container on the server computer, with one SQLite file in the `kanvas-studio-data` volume. Phones, tablets and other computers only open the page; their browsers keep nothing but the sign-in token, the last board used and the back/forward position.

A fresh database seeds the admin account `user`. The start scripts make the admin replace its default password before the app starts, and create the invite code (`~/.kanvas-studio/team.env`).

Shared boards are not live-pushed: they refresh when the window regains focus or every 15 seconds. Conflicting saves are detected with a board version; the later save is rejected and the board reloads.

## Stack

- Next.js frontend (static export), served by the Python FastAPI backend at `/`
- SQLite, created and migrated on start
- `uv` for Python packages
- One Docker image (`kanvas-studio`); start, stop and backup scripts for Mac and Windows in `scripts/`
- AI through any OpenAI-compatible API: OpenRouter (`openai/gpt-oss-120b` by default), OpenAI, or a local Ollama

## Color Scheme

Palette "White + Black, cobalt pop" (60 / 30 / 10). CSS variables are in `frontend/src/app/globals.css`.

- Base `#FDFBFE` (`--base`, 60%): page and surface background
- Support `#000000` (`--support`, 30%): text, cards, borders and UI. Muted text, borders and tints are this color at lower strength (`--muted`, `--stroke`, `--tint`)
- Accent `#2F3281` (`--accent`, 10%): primary buttons, the word "Kanvas" in the logo, and the app icon. Never on black (contrast 1.9); text on it is the base color (contrast 10.8)
- `--danger` `#B42318`: errors, destructive actions and overdue dates only. It is the one functional color outside the palette

## Language

The UI is Korean. User-facing strings live in the components and in the API error messages (`backend/main.py`), because the frontend shows API errors as they are. New boards use Korean default column names. The AI assistant replies in the language the user writes in (Korean by default).

## Coding standards

1. Use current library versions and their idiomatic APIs
2. Keep it simple: no over-engineering, no speculative features, no defensive code without a reason
3. Be concise and keep the README short. No emojis
4. When something breaks, find the root cause with evidence before changing code

## Documentation

`docs/PLAN.md` lists what is built and what is open; `docs/DATABASE_SCHEMA.md` describes the tables and the board JSON. Each folder has its own AGENTS.md.
