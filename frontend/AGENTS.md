# Frontend Architecture

NextJS 16 (static export, `output: 'export'`) + React 19, Tailwind CSS 4, @dnd-kit for drag and drop. Served by FastAPI from `frontend/out` in Docker. No other UI libraries: icons are inline SVGs, dialogs are a small shared `Modal`.

## Structure

```
src/
├── app/
│   ├── layout.tsx            # Root layout, fonts, web app tags (appleWebApp, theme color)
│   ├── manifest.ts           # Web app manifest (/manifest.webmanifest); icons in public/ and icon.svg, apple-icon.png
│   ├── page.tsx              # Auth gate: restore session from token -> Login or Workspace
│   └── globals.css           # CSS variables (color scheme)
├── components/
│   ├── Login.tsx             # Sign in / create account
│   ├── Workspace.tsx         # App shell: header (back/forward, board switcher, save, AI chat, settings), views, dialogs
│   ├── SettingsDialog.tsx    # Account actions, add-to-home-screen steps with a QR code, coffee for the developer
│   ├── BoardSwitcher.tsx     # Board menu (your boards / shared with you) + create board
│   ├── KanbanBoard.tsx       # One board: load, debounced versioned saves, DnD, card modal, AI chat
│   ├── KanbanColumn.tsx      # Column drop zone, rename, add card
│   ├── KanbanCard.tsx        # Draggable card + CardMeta badges (priority, due, labels, assignee)
│   ├── KanbanCardPreview.tsx # Drag overlay
│   ├── CardModal.tsx         # Edit card fields / delete card; keeps typed edits when left by back/forward or a link
│   ├── MarkdownEditor.tsx    # Details editor: CodeMirror with Obsidian-style live preview
│   ├── Markdown.tsx          # Obsidian-style Markdown for card details and AI answers
│   ├── NewCardForm.tsx       # Inline add-card form
│   ├── AIChat.tsx            # Docked AI chat sidebar: FAQ, unsupported-request notices, model line
│   ├── AISettingsDialog.tsx  # AI provider, model and API key (admins edit, members read)
│   ├── AdminUsers.tsx        # Admin-only user management table
│   ├── dialogs.tsx           # BoardSettingsDialog (rename, members, reset, delete/leave), PasswordDialog
│   ├── ui.tsx                # Modal, HistoryButtons, Avatar, useDismiss, shared class names
│   └── icons.tsx             # Inline SVG icons
└── lib/
    ├── aiHelp.ts             # FAQ items, the list of things the AI cannot do, detectUnsupported()
    ├── api.ts                # Typed API client, bearer token in localStorage, ApiError
    ├── cardImport.ts         # "[카드]" blocks from a free AI: parseCardBlocks, importCards, buildCardPrompt
    ├── route.ts              # The place in the address (#board=3&card=c-1, #users) and useRoute (back/forward)
    └── kanban.ts             # Board types, moveCard, date/label helpers, sample data
tests/                        # Playwright E2E (auth, boards, sharing, admin, ai-chat, navigation, mobile) + helpers
```

## Data flow

- `api.ts` calls `NEXT_PUBLIC_API_URL` (empty in the Docker build = same origin), stores the session token under `kanvas_token` and sends `Authorization: Bearer`. A 401 on an authenticated request clears the token and calls the handler registered by `page.tsx`, which returns to the sign-in screen.
- `Workspace` loads the board list and members of the current board and renders `KanbanBoard` keyed by board id (switching boards remounts it). Which board, which card and whether the admin Users screen is open come from `useRoute` (`lib/route.ts`): the address hash, pushed with `history.pushState`, so the browser's and the app's back/forward buttons move between them and a reload keeps them. `history.state.kanvas` numbers the entries and sessionStorage holds the newest, so the buttons know when to disable. An address without a board you can open falls back to the last board used (`kanvas_last_board`) or the first. The save button and Ctrl/Cmd+S call `flush()`; it resolves to false when the save failed.
- `KanbanBoard`:
  - User edits go through `updateBoard`, which marks the board dirty and updates the board ref at once; a 500ms debounce queues a save.
  - Saves run one at a time and always send the latest board with the latest known version.
  - A `409` replaces the board with the server's latest version and shows a notice; other failures show a warning and retry on the next edit.
  - Server-originated boards (load, conflict, AI update) are applied without being saved back.
  - Pending edits are flushed when the board unmounts, before each AI request, and (via the `flush()` ref handle) before sign-out.
  - Idle boards refresh on window focus, when the page becomes visible again (a home-screen app on a phone sends `visibilitychange`, not `focus`) and every 15 seconds to pick up other members' changes. The board list refreshes on the same two events.
  - A 404 on load, save or refresh calls `onLost`; `Workspace` drops the board and shows a notice.
  - The open card (`openCardId`) is owned by `Workspace`. `CardModal` saves what was typed when it unmounts without being settled by its own buttons (back, forward, a card link); cancel, close and delete settle it. A card deleted meanwhile is not brought back.

## Layout

- Full-viewport shell (`h-dvh`): compact header, then board + docked AI chat side by side. Below `sm` the header shows icons only, and user management moves into the settings dialog (below `md`).
- Columns sit in one row (`grid-flow-col`, `minmax(14rem, 1fr)`), fill wide screens and scroll horizontally when narrow; each column scrolls vertically and is a drop target over its full height. On phones (below `sm`) a column is 85vw wide and the board snaps to it (not while dragging).
- Cards move by mouse, touch (a 250ms press picks a card up, so a swipe still scrolls) or keyboard (Space picks up and drops, arrows move, Escape cancels; Enter opens the editor). Announcements name cards and columns (`boardAnnouncements`).
- On touch screens fields use 16px text (`globals.css`), so Safari does not zoom in when one is focused.
- Below `md` the AI chat opens full screen.

## Color Scheme and Language

- Palette (White + Black, cobalt pop, 60/30/10): `--base #fdfbfe`, `--support #000000`, `--accent #2f3281`, plus `--muted`, `--stroke`, `--tint` (support at lower strength) and `--danger` for errors only. See `src/app/globals.css`.
- `--accent` is reserved for primary buttons and one headline word (the login title). Do not use it for links, focus rings, badges or icons, and never place it on black.
- Priority is shown by weight, not hue: high is solid black, medium is outlined, low is quiet gray.
- The logo (`home-link`) is a button back to the board screen; "Kanvas" in it uses `--accent`.
- AI chat: `detectUnsupported` (in `aiHelp.ts`) answers requests for account, password, board, member, API key or column changes on the spot with guidance and no AI call (a message about *creating a card* passes through). Answers can carry `notices` (for example a card moved to Done instead of deleted); notices and blocked requests are shown to the user but never sent back as history. Read-only FAQ items send right away; items that change the board only draft the sentence. Blocked requests and `out_of_scope` answers are followed by the first four FAQ items as suggestions. Assistant messages render as Markdown without clickable links; at most the last 20 messages go out as history. Each request carries the browser's local date (`todayIso()`, the same day the overdue badges use), because the server runs in UTC.
- Cards from a free AI (no API key): the help's "API 키 없이 무료 AI로 카드 만들기" (`<details>`, open when no AI is set up) shows `buildCardPrompt(columnTitles, todayIso())` with a copy button (clipboard API, then `document.execCommand("copy")` for plain-http pages, then the visible text). A message holding `[카드]` blocks (the free AI's answer) is read by `parseCardBlocks` before `detectUnsupported` and never reaches the AI: `onImportCards` makes the cards through `importCards` and `updateBoard` (at most 30 per message; an unknown column means the first column and an assignee who is not a member is left empty, both named in the notice). The cards are made before `setMessages`, never inside its updater, which React may run twice.
- Card details: `Markdown` renders GitHub-flavored Markdown plus ==highlight==, [[card links]] (`[[title|label]]`, `[[title#heading]]`), #tags, `> [!type]` callouts (`-`/`+` fold) and hidden `%%comments%%`. Raw HTML stays text and images are never loaded. `interactive` (callout and table boxes inside the card editor) enables links, ticking task boxes (`toggleTask` edits the source at the item's offset) and opening linked cards, which saves the current card first. Board cards show the first four lines, not clickable. In the card dialog, `MarkdownEditor` keeps the plain Markdown as the text and draws it formatted (CodeMirror decorations); the symbols show only at the cursor, and callouts and tables are drawn by `Markdown` until the cursor enters them. There are no write/preview tabs. The "new card" form uses the same editor.
- The settings dialog never shows the saved key (only `…last4`); saving without typing a key keeps the saved one.
- The UI is Korean. Font: Noto Sans KR (`next/font/google`, loaded in `layout.tsx`); text uses `word-break: keep-all` and buttons do not wrap their labels.
- The chat input ignores Enter while an IME is composing (`isComposing`), so Korean input is not cut short or duplicated.
- Test queries use the Korean text. Playwright matches names as case-insensitive substrings, so use `exact: true` where one label contains another (for example "활성" inside "비활성").

## Testing

```bash
npm run test:unit                 # Vitest + Testing Library (API module mocked)
npx vitest run --coverage         # coverage for src/
npm run test:e2e                  # Playwright
```

Playwright projects: `chromium` (desktop) runs everything but `mobile.spec.ts`; `iphone`, `ipad` (WebKit) and `android` (Chrome, which can send real touches through CDP) run `mobile.spec.ts`. Playwright starts its own servers: the backend via `uv run uvicorn` on port 8001 with a temp `DATABASE_PATH`, and `next dev` on port 3100 pointed at it. Tests register unique users (`tests/helpers.ts`), so they run in parallel and never touch real data. The AI endpoint is mocked with `page.route`.
