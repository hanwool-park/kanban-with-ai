# Kanvas Studio: Plan and Record

What is built, what each part promises, and what is still open.

## Decisions

- One Docker container: FastAPI serves the API and the static Next.js export; SQLite lives in a Docker volume
- A board's columns and cards are one JSON blob with a version number, so concurrent edits are detected and the later one reloads
- Real accounts (scrypt password hashes, session tokens). The seeded admin must replace its default password at install
- The AI provider is configurable (OpenRouter, OpenAI, Ollama or any OpenAI-compatible URL) and answers with structured output, with a JSON-mode fallback
- A web app, not a store app: people add it to a home screen or the Dock from the browser
- Tests: pytest with 100% backend coverage; Vitest and Testing Library for the frontend; Playwright end to end on desktop Chrome, iPhone and iPad (WebKit) and an Android phone (Chrome)

## Features

### Foundation
- [x] Docker image with the frontend build and the backend; start, stop and backup scripts for Mac and Windows
- [x] SQLite created and migrated on startup (`docs/DATABASE_SCHEMA.md`)
- [x] `/health` for the start-up check

### Accounts and sharing
- [x] Sign up, sign in, sign out, change password; sessions survive a reload
- [x] Admin user management: roles, disable/enable, delete, password reset (signs the user out)
- [x] Any number of boards per user, shared with members; owners rename, reset and delete, members leave
- [x] Invite code for sign-up on team installs

### Board
- [x] Four fixed, renamable columns; cards with title, details, due date, priority, labels and assignee
- [x] Drag and drop by mouse, touch (long press) and keyboard, with screen reader announcements
- [x] Debounced, versioned saves; a conflict reloads the latest board; idle boards refresh every 15 seconds
- [x] Card details in Obsidian-style Markdown (highlight, [[card links]], #tags, callouts, comments, task lists), formatted while typing in the card editor and the new-card form
- [x] Six sample cards on a new account's first board (five guides and an example card with every field filled); a board can be reset to them

### AI chat
- [x] Sidebar chat that reads the current board and creates, edits and moves cards
- [x] Server-side rules: columns never change, cards are never deleted (moved to Done), assignees must be members
- [x] Quick requests, explanations of what it cannot do, unrelated questions declined
- [x] Admin-only provider, model and key in `~/.kanvas-studio/ai-settings.json`; the key never goes back to the browser
- [x] The browser's date goes with every request, so "overdue" is right
- [x] Limits: 2,000-character messages, 20 messages of history, 10 requests per user per minute

### Team install
- [x] `scripts/start.*` builds the image, asks for a new admin password while it is the default, creates the invite code, and runs the container with `--restart unless-stopped`
- [x] `scripts/backup.*` copies the live database to `backups/`
- [x] Korean README with separate Mac and Windows steps

### Web app: iPhone, iPad and Mac
- [x] Manifest, icons and iOS tags: added to a home screen or the Dock, it opens in its own window
- [x] Phone layout: compact header, one column per screen with swipe snapping, 16px fields so Safari does not zoom in
- [x] A home-screen app shows other members' changes as soon as it comes back on screen (`visibilitychange`); it signs in once on its own, apart from Safari
- [x] Back and forward: the address keeps the board, the open card and the Users screen; buttons in the header and the card editor; leaving a card by back, forward or a card link keeps what was typed
- [x] Save: a header button and Ctrl/Cmd+S save at once (saving is automatic too)
- [x] Settings dialog: account actions, install steps with a QR code of the office-network address (`PUBLIC_URL` from `start.sh`), and the developer's coffee link with a QR code

### Cards from a free AI (no API key)
- [x] The AI chat help explains it in three steps, with the prompt (this board's columns and today's date) and a copy button that also works on plain http
- [x] A message of `[카드]` blocks pasted into the AI chat makes the cards on the spot: no AI request, no API key, at most 30 at a time
- [x] The prompt and the guide warn not to put company secrets or personal data into a free AI

## Open

- [ ] Not run on a Windows machine yet (`scripts/*.bat`)
- [ ] Not run on a real iPhone or iPad yet; checked with Playwright's WebKit iPhone 15 and iPad Pro 11 profiles
- [ ] No HTTPS: for trusted office networks only. Without HTTPS browsers allow no offline mode (service workers)
- [ ] The Windows start script does not find the office-network address, so the QR code there needs the page opened by its IP address

## Success criteria

- [x] The whole app runs in one Docker container
- [x] Boards persist and can be shared
- [x] The AI chat changes the board within its rules
- [x] Backend coverage 100%; frontend unit and end-to-end tests pass
- [x] Usable on iPhone, iPad and Mac, in the browser and from the home screen
