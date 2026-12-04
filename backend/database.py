import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import date, timedelta
from typing import Iterator, Optional

from security import hash_password, is_password_hash

DATABASE_PATH = os.getenv("DATABASE_PATH", "kanban.db")
SESSION_DAYS = 30

DEFAULT_COLUMNS = [
    ("col-backlog", "Backlog"),
    ("col-todo", "To-do"),
    ("col-progress", "In progress"),
    ("col-done", "Done"),
]


def dump_board(data: dict) -> str:
    """Board JSON as stored text. Keeping Korean as-is (not \\uXXXX escapes) saves space and AI tokens."""
    return json.dumps(data, ensure_ascii=False)


def empty_board() -> dict:
    return {
        "columns": [{"id": cid, "title": title, "cardIds": []} for cid, title in DEFAULT_COLUMNS],
        "cards": {},
    }


# Guide cards, written in the card format they explain (Obsidian-style Markdown, see frontend Markdown.tsx).
GUIDE_START = """**Kanvas Studio**에 오신 것을 환영합니다. 이 카드들은 사용법을 알려 주는 예시예요. 다 읽었다면 카드의 휴지통 버튼으로 지워도 됩니다.

## 카드 다루기
- **만들기**: 컬럼 아래쪽의 *새 카드 추가*를 누릅니다
- **편집**: 카드를 누르면 설명, 마감일, 우선순위, 담당자, 라벨을 바꿀 수 있어요
- **이동**: 카드를 끌어 다른 컬럼에 놓습니다 (휴대폰은 카드를 길게 누른 뒤 끕니다)
- **컬럼 이름**: 컬럼 제목을 눌러 바로 고칩니다

> [!tip] 키보드로 옮기기
> 카드에 포커스를 두고 스페이스 키로 집은 뒤, 방향키로 옮기고 스페이스 키로 놓습니다.

다음으로 읽을 카드: [[옵시디언 문법으로 설명 쓰기]], API 키가 없다면 [[무료 AI로 카드 만들기]]"""

GUIDE_FORMAT = """카드 설명은 ==옵시디언 문법==(마크다운)으로 씁니다. 카드를 열고 글자를 누르면 그 자리의 원래 기호를 볼 수 있어요.

## 글자 꾸미기
**굵게**, *기울임*, ~~취소선~~, ==형광펜==, `코드`

## 할 일 목록
- [x] 체크박스를 눌러 체크합니다
- [ ] 바꾼 뒤에는 **저장**을 누릅니다

## 링크와 태그
- 카드 링크: [[Kanvas Studio 시작하기]] (누르면 그 카드가 열려요)
- 태그: #가이드 #옵시디언
- 웹 링크: [마크다운 기본 문법](https://www.markdownguide.org/basic-syntax/)

> [!note] 콜아웃
> `> [!note]`, `> [!tip]`, `> [!warning]`으로 강조 상자를 만듭니다.

%%이 문장은 주석이라 보드의 카드에는 보이지 않습니다.%%
더 궁금한 문법은 AI 채팅에 "옵시디언 문법 알려줘"라고 물어보세요."""

GUIDE_AI = """오른쪽 위 **AI 채팅**을 열고 평소 말투로 요청하세요. 아래 문장을 그대로 써 봐도 됩니다.

- Backlog에 "회의록 정리" 카드를 추가해 줘
- 마감일이 지난 카드를 알려줘
- 옵시디언 문법 도움말 알려줘

> [!warning] AI 채팅으로 할 수 없는 일
> 카드 삭제(대신 Done으로 옮겨요), 컬럼 추가·삭제, 계정·보드·멤버 관리, API 키나 비밀번호 확인, Kanvas Studio와 관계없는 질문

AI 모델과 API 키는 관리자가 채팅 창의 톱니바퀴에서 설정합니다. API 키가 없다면 [[무료 AI로 카드 만들기]]를 보세요."""

GUIDE_SHARE = """- **보드 공유**: 보드 이름 옆 톱니바퀴(보드 설정)에서 아이디로 멤버를 초대합니다
- **보드 바꾸기·만들기**: 왼쪽 위 보드 이름을 누릅니다
- **비밀번호 변경·로그아웃**: 오른쪽 위 내 프로필을 눌러 설정을 엽니다
- **휴대폰에서 쓰기**: 설정에 홈 화면에 추가하는 방법과 QR 코드가 있어요
- **뒤로·앞으로·저장**: 위쪽 화살표로 보던 카드와 보드를 오가고, 저장 버튼이나 Ctrl+S로 바로 저장합니다

다 읽은 카드는 이 카드처럼 **Done**으로 옮겨 두세요. 가이드 카드는 보드 설정의 *샘플 데이터로 초기화*로 언제든 다시 만들 수 있어요(지금 카드는 모두 바뀝니다)."""


GUIDE_PROMPT = """API 키가 없어도 ChatGPT, Claude, Gemini **무료 버전**으로 회의 메모나 대화 내용을 카드로 만들 수 있어요.

1. 오른쪽 위 **AI 채팅**을 열고 도움말의 *API 키 없이 무료 AI로 카드 만들기*에서 **프롬프트 복사**를 누릅니다
2. 무료 AI에 프롬프트를 붙여 넣고, 맨 아래에 회의 메모나 대화 내용을 넣어 보냅니다
3. AI가 준 답(코드 블록)을 복사해 **AI 채팅**에 붙여 넣고 보내면 카드가 만들어져요

> [!example] 무료 AI의 답은 이렇게 생겼어요
> ```
> [카드] 주간 회의록 정리
> 컬럼: To-do
> 우선순위: 높음
> 내용:
> - [ ] 결정 사항 공유
> ```

> [!warning] 무료 AI에 넣은 내용은 그 회사로 전송돼요
> 회사 기밀과 개인정보는 빼고 넣으세요.

이렇게 만든 카드의 예: [[주간 회의록 정리]]"""

SAMPLE_MEETING = """무료 AI로 회의 메모를 정리해 만든 카드의 예시예요. 마감일, 우선순위, 담당자, 라벨이 모두 채워져 있어요.

## 할 일
- [x] 회의 메모를 무료 AI에 붙여 넣기
- [ ] 결정 사항을 팀원에게 공유
- [ ] 다음 회의 안건 정리

> [!note] 결정 사항
> ==다음 주부터 주간 보고는 이 보드로 대신합니다=="""


def sample_board(username: str) -> dict:
    """A new account's first board: guide cards that show how Kanvas Studio works, and an example card."""

    def card(card_id: str, title: str, details: str, **fields) -> dict:
        return {"id": card_id, "title": title, "details": details, "dueDate": None, "priority": None,
                "labels": ["가이드"], "assignee": None, **fields}

    by_column = {
        "col-backlog": [
            card("card-guide-start", "Kanvas Studio 시작하기", GUIDE_START, priority="high"),
            card("card-guide-prompt", "무료 AI로 카드 만들기", GUIDE_PROMPT, labels=["가이드", "무료 AI"]),
        ],
        "col-todo": [
            card("card-guide-format", "옵시디언 문법으로 설명 쓰기", GUIDE_FORMAT,
                 labels=["가이드", "옵시디언"], dueDate=(date.today() + timedelta(days=7)).isoformat()),
            card("card-sample-meeting", "주간 회의록 정리", SAMPLE_MEETING, labels=["회의", "샘플"], priority="high",
                 dueDate=(date.today() + timedelta(days=2)).isoformat(), assignee=username),
        ],
        "col-progress": [card("card-guide-ai", "AI 채팅으로 보드 관리하기", GUIDE_AI, priority="medium", assignee=username)],
        "col-done": [card("card-guide-share", "보드 공유와 계정", GUIDE_SHARE)],
    }
    return {
        "columns": [
            {"id": cid, "title": title, "cardIds": [c["id"] for c in by_column[cid]]} for cid, title in DEFAULT_COLUMNS
        ],
        "cards": {c["id"]: c for cards in by_column.values() for c in cards},
    }

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS boards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    name TEXT NOT NULL DEFAULT '내 보드',
    board_data TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_boards_user_id ON boards(user_id);
CREATE TABLE IF NOT EXISTS board_members (
    board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (board_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_board_members_user_id ON board_members(user_id);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
"""

# Columns added after the original single-user schema; added in place so existing data survives.
MIGRATIONS = {
    "users": {
        "role": "TEXT NOT NULL DEFAULT 'member'",
        "is_active": "INTEGER NOT NULL DEFAULT 1",
    },
    "boards": {
        "name": "TEXT NOT NULL DEFAULT '내 보드'",
        "version": "INTEGER NOT NULL DEFAULT 1",
    },
}


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    """Connection that commits on success, rolls back on error, and always closes."""
    conn = get_connection()
    try:
        with conn:
            yield conn
    finally:
        conn.close()


LEGACY_COLUMN_IDS = ["col-backlog", "col-discovery", "col-progress", "col-review", "col-done"]
# Titles the old defaults used (English and Korean); anything else is the user's own and is kept.
LEGACY_TITLES = {
    "col-backlog": {"Backlog", "백로그"},
    "col-discovery": {"Discovery", "탐색"},
    "col-progress": {"In Progress", "진행 중"},
    "col-done": {"Done", "완료"},
}
FOUR_COLUMN_TITLES = {
    "col-backlog": "Backlog",
    "col-todo": "To-do",
    "col-progress": "In progress",
    "col-done": "Done",
}


def to_four_columns(data: dict) -> Optional[dict]:
    """Backlog / Discovery / In Progress / Review / Done  ->  Backlog / To-do / In progress / Done.

    Discovery cards become To-do and Review cards join In progress. Only boards that still have exactly the
    old default columns are converted; any other layout is left alone. Returns None when nothing changes.
    """
    columns = data.get("columns", [])
    if [column.get("id") for column in columns] != LEGACY_COLUMN_IDS:
        return None
    old = {column["id"]: column for column in columns}

    def column(new_id: str, old_id: str, card_ids: list) -> dict:
        title = old[old_id]["title"]
        if title in LEGACY_TITLES[old_id]:
            title = FOUR_COLUMN_TITLES[new_id]
        return {"id": new_id, "title": title, "cardIds": card_ids}

    return {
        **data,
        "columns": [
            column("col-backlog", "col-backlog", old["col-backlog"]["cardIds"]),
            column("col-todo", "col-discovery", old["col-discovery"]["cardIds"]),
            column("col-progress", "col-progress", old["col-progress"]["cardIds"] + old["col-review"]["cardIds"]),
            column("col-done", "col-done", old["col-done"]["cardIds"]),
        ],
    }


def init_database() -> None:
    with connect() as conn:
        conn.executescript(SCHEMA)
        for table, columns in MIGRATIONS.items():
            existing = {row["name"] for row in conn.execute(f"PRAGMA table_info({table})")}
            for column, definition in columns.items():
                if column not in existing:
                    conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")

        # The original schema stored the demo password in plain text.
        for row in conn.execute("SELECT id, password_hash FROM users").fetchall():
            if not is_password_hash(row["password_hash"]):
                conn.execute(
                    "UPDATE users SET password_hash = ? WHERE id = ?",
                    (hash_password(row["password_hash"]), row["id"]),
                )

        if conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0:
            user_id = conn.execute(
                "INSERT INTO users (username, password_hash, role) VALUES (?, ?, 'admin')",
                ("user", hash_password("password")),
            ).lastrowid
            conn.execute(
                "INSERT INTO boards (user_id, name, board_data) VALUES (?, ?, ?)",
                (user_id, "내 보드", dump_board(sample_board("user"))),
            )

        for row in conn.execute("SELECT id, board_data FROM boards").fetchall():
            converted = to_four_columns(json.loads(row["board_data"]))
            if converted:
                # version + 1 so a browser that still has the old layout open reloads instead of overwriting it.
                conn.execute(
                    "UPDATE boards SET board_data = ?, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                    (dump_board(converted), row["id"]),
                )

        # Upgraded databases have no admin yet: promote the demo user, else the oldest account.
        if not conn.execute("SELECT 1 FROM users WHERE role = 'admin'").fetchone():
            conn.execute(
                """UPDATE users SET role = 'admin' WHERE id = COALESCE(
                       (SELECT id FROM users WHERE username = 'user'),
                       (SELECT MIN(id) FROM users))"""
            )


# Users

def create_user(username: str, password_hash: str, role: str = "member") -> int:
    with connect() as conn:
        return conn.execute(
            "INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)",
            (username, password_hash, role),
        ).lastrowid


def get_user(user_id: int) -> Optional[sqlite3.Row]:
    with connect() as conn:
        return conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()


def get_user_by_username(username: str) -> Optional[sqlite3.Row]:
    with connect() as conn:
        return conn.execute(
            "SELECT * FROM users WHERE username = ? COLLATE NOCASE", (username,)
        ).fetchone()


def list_users() -> list[sqlite3.Row]:
    with connect() as conn:
        return conn.execute(
            """SELECT u.*, (SELECT COUNT(*) FROM boards b WHERE b.user_id = u.id) AS board_count
               FROM users u ORDER BY u.username COLLATE NOCASE"""
        ).fetchall()


def update_user(user_id: int, role: Optional[str] = None, is_active: Optional[bool] = None) -> None:
    with connect() as conn:
        if role is not None:
            conn.execute(
                "UPDATE users SET role = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                (role, user_id),
            )
        if is_active is not None:
            conn.execute(
                "UPDATE users SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                (int(is_active), user_id),
            )
    if is_active is False:
        delete_sessions(user_id)


def set_password(user_id: int, password_hash: str) -> None:
    with connect() as conn:
        conn.execute(
            "UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (password_hash, user_id),
        )


def delete_user(user_id: int) -> None:
    with connect() as conn:
        conn.execute("DELETE FROM users WHERE id = ?", (user_id,))


# Sessions

def create_session(user_id: int, token_hash: str) -> None:
    with connect() as conn:
        # Expired sessions are useless; clearing them here keeps the table from growing forever.
        conn.execute(
            f"DELETE FROM sessions WHERE created_at <= datetime('now', '-{SESSION_DAYS} days')"
        )
        conn.execute(
            "INSERT INTO sessions (token_hash, user_id) VALUES (?, ?)", (token_hash, user_id)
        )


def delete_sessions(user_id: int, keep_token_hash: Optional[str] = None) -> None:
    """Sign a user out everywhere, optionally keeping one session (the caller's own)."""
    with connect() as conn:
        conn.execute(
            "DELETE FROM sessions WHERE user_id = ? AND token_hash IS NOT ?",
            (user_id, keep_token_hash),
        )


def get_user_by_session(token_hash: str) -> Optional[sqlite3.Row]:
    with connect() as conn:
        return conn.execute(
            f"""SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = ? AND u.is_active = 1
                  AND s.created_at > datetime('now', '-{SESSION_DAYS} days')""",
            (token_hash,),
        ).fetchone()


def delete_session(token_hash: str) -> None:
    with connect() as conn:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))


# Boards

BOARD_ACCESS_SQL = """
SELECT b.*, owner.username AS owner_username, (b.user_id = :user_id) AS is_owner
FROM boards b JOIN users owner ON owner.id = b.user_id
WHERE (b.user_id = :user_id
       OR EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = b.id AND m.user_id = :user_id))
"""


def create_board(owner_id: int, name: str, data: dict) -> int:
    with connect() as conn:
        return conn.execute(
            "INSERT INTO boards (user_id, name, board_data) VALUES (?, ?, ?)",
            (owner_id, name, dump_board(data)),
        ).lastrowid


def list_boards_for_user(user_id: int) -> list[sqlite3.Row]:
    with connect() as conn:
        return conn.execute(
            BOARD_ACCESS_SQL + " ORDER BY is_owner DESC, b.name COLLATE NOCASE, b.id",
            {"user_id": user_id},
        ).fetchall()


def get_board_for_user(board_id: int, user_id: int) -> Optional[sqlite3.Row]:
    """The board if the user owns it or is a member, else None."""
    with connect() as conn:
        return conn.execute(
            BOARD_ACCESS_SQL + " AND b.id = :board_id",
            {"user_id": user_id, "board_id": board_id},
        ).fetchone()


def save_board_data(board_id: int, data: dict, expected_version: int) -> Optional[int]:
    """Save only if nobody saved since `expected_version`; returns the new version or None on conflict."""
    with connect() as conn:
        updated = conn.execute(
            """UPDATE boards SET board_data = ?, version = version + 1, updated_at = CURRENT_TIMESTAMP
               WHERE id = ? AND version = ?""",
            (dump_board(data), board_id, expected_version),
        ).rowcount
        return expected_version + 1 if updated else None


def rename_board(board_id: int, name: str) -> None:
    with connect() as conn:
        conn.execute(
            "UPDATE boards SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            (name, board_id),
        )


def delete_board(board_id: int) -> None:
    with connect() as conn:
        conn.execute("DELETE FROM boards WHERE id = ?", (board_id,))


# Members

def list_members(board_id: int) -> list[sqlite3.Row]:
    """Owner first, then members by name."""
    with connect() as conn:
        return conn.execute(
            """SELECT u.id, u.username, 1 AS is_owner FROM boards b JOIN users u ON u.id = b.user_id
               WHERE b.id = :board_id
               UNION ALL
               SELECT u.id, u.username, 0 AS is_owner FROM board_members m JOIN users u ON u.id = m.user_id
               WHERE m.board_id = :board_id
               ORDER BY is_owner DESC, username COLLATE NOCASE""",
            {"board_id": board_id},
        ).fetchall()


def add_member(board_id: int, user_id: int) -> None:
    with connect() as conn:
        conn.execute(
            "INSERT INTO board_members (board_id, user_id) VALUES (?, ?)", (board_id, user_id)
        )


def remove_member(board_id: int, user_id: int) -> None:
    with connect() as conn:
        conn.execute(
            "DELETE FROM board_members WHERE board_id = ? AND user_id = ?", (board_id, user_id)
        )

