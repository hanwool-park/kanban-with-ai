import json
import re
import sqlite3
from datetime import date, timedelta

import database as db
from security import hash_password, hash_token, is_password_hash, new_token, verify_password

LEGACY_SCHEMA = """
CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE boards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    board_data TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
"""


def test_upgrades_single_user_database_without_losing_data(tmp_path, monkeypatch):
    path = tmp_path / "legacy.db"
    legacy_board = {"columns": [{"id": "c1", "title": "Mine", "cardIds": ["x"]}],
                    "cards": {"x": {"id": "x", "title": "Keep me", "details": ""}}}
    conn = sqlite3.connect(path)
    conn.executescript(LEGACY_SCHEMA)
    conn.execute("INSERT INTO users (username, password_hash) VALUES ('user', 'password')")
    conn.execute("INSERT INTO boards (user_id, board_data) VALUES (1, ?)", (json.dumps(legacy_board),))
    conn.commit()
    conn.close()

    monkeypatch.setattr(db, "DATABASE_PATH", str(path))
    db.init_database()

    user = db.get_user_by_username("user")
    assert user["role"] == "admin"
    assert user["is_active"] == 1
    assert is_password_hash(user["password_hash"])
    assert verify_password("password", user["password_hash"])

    boards = db.list_boards_for_user(user["id"])
    assert len(boards) == 1
    assert boards[0]["name"] == "내 보드"
    assert boards[0]["version"] == 1
    assert json.loads(boards[0]["board_data"]) == legacy_board


def test_init_is_idempotent(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DATABASE_PATH", str(tmp_path / "fresh.db"))
    db.init_database()
    stored = db.get_user_by_username("user")["password_hash"]
    db.init_database()
    assert len(db.list_users()) == 1
    assert db.get_user_by_username("user")["password_hash"] == stored


def test_demo_user_is_not_recreated_after_deletion():
    other_admin = db.create_user("root", hash_password("password123"), role="admin")
    db.delete_user(db.get_user_by_username("user")["id"])
    db.init_database()
    assert db.get_user_by_username("user") is None
    assert db.get_user(other_admin)["role"] == "admin"


def test_upgrade_promotes_oldest_user_when_demo_user_is_missing(tmp_path, monkeypatch):
    path = tmp_path / "legacy.db"
    conn = sqlite3.connect(path)
    conn.executescript(LEGACY_SCHEMA)
    conn.execute("INSERT INTO users (username, password_hash) VALUES ('first', 'pw-one-plain')")
    conn.execute("INSERT INTO users (username, password_hash) VALUES ('second', 'pw-two-plain')")
    conn.commit()
    conn.close()

    monkeypatch.setattr(db, "DATABASE_PATH", str(path))
    db.init_database()
    assert db.get_user_by_username("first")["role"] == "admin"
    assert db.get_user_by_username("second")["role"] == "member"


def test_password_hashing():
    stored = hash_password("s3cret-pass")
    assert stored.startswith("scrypt$")
    assert stored != hash_password("s3cret-pass")  # salted
    assert verify_password("s3cret-pass", stored)
    assert not verify_password("wrong", stored)
    assert not verify_password("s3cret-pass", "plain-text")
    assert not verify_password("s3cret-pass", "md5$abc$def")


def test_tokens():
    assert new_token() != new_token()
    assert hash_token("abc") == hash_token("abc")
    assert hash_token("abc") != "abc"


# Five columns -> four columns

LEGACY_BOARD = {
    "columns": [
        {"id": "col-backlog", "title": "Backlog", "cardIds": ["a"]},
        {"id": "col-discovery", "title": "Discovery", "cardIds": ["b", "c"]},
        {"id": "col-progress", "title": "In Progress", "cardIds": ["d"]},
        {"id": "col-review", "title": "Review", "cardIds": ["e", "f"]},
        {"id": "col-done", "title": "Done", "cardIds": ["g"]},
    ],
    "cards": {cid: {"id": cid, "title": cid.upper(), "details": ""} for cid in "abcdefg"},
}


def _titles_and_cards(data):
    return [(c["id"], c["title"], c["cardIds"]) for c in data["columns"]]


def test_to_four_columns_converts_the_old_defaults():
    converted = db.to_four_columns(LEGACY_BOARD)
    assert _titles_and_cards(converted) == [
        ("col-backlog", "Backlog", ["a"]),
        ("col-todo", "To-do", ["b", "c"]),            # Discovery cards become To-do
        ("col-progress", "In progress", ["d", "e", "f"]),  # Review cards join In progress, order kept
        ("col-done", "Done", ["g"]),
    ]
    assert converted["cards"] == LEGACY_BOARD["cards"]  # no card is lost or changed


def test_to_four_columns_converts_korean_default_titles_too():
    korean = json.loads(json.dumps(LEGACY_BOARD))
    for column, title in zip(korean["columns"], ["백로그", "탐색", "진행 중", "검토", "완료"]):
        column["title"] = title
    assert [c[1] for c in _titles_and_cards(db.to_four_columns(korean))] == ["Backlog", "To-do", "In progress", "Done"]


def test_to_four_columns_keeps_titles_the_user_chose():
    custom = json.loads(json.dumps(LEGACY_BOARD))
    custom["columns"][0]["title"] = "Ideas"
    custom["columns"][1]["title"] = "Research"
    custom["columns"][4]["title"] = "Shipped"
    titles = [c[1] for c in _titles_and_cards(db.to_four_columns(custom))]
    assert titles == ["Ideas", "Research", "In progress", "Shipped"]


def test_to_four_columns_leaves_other_layouts_alone():
    assert db.to_four_columns(LEGACY_BOARD | {"columns": LEGACY_BOARD["columns"][:4]}) is None
    reordered = {**LEGACY_BOARD, "columns": list(reversed(LEGACY_BOARD["columns"]))}
    assert db.to_four_columns(reordered) is None
    assert db.to_four_columns(db.sample_board("user")) is None
    assert db.to_four_columns({"columns": [], "cards": {}}) is None


# Guide cards for a first sign-in

def test_sample_board_is_a_valid_four_column_board_of_guide_cards():
    from main import BoardData, normalize_board

    board = db.sample_board("alice")
    assert [c["id"] for c in board["columns"]] == ["col-backlog", "col-todo", "col-progress", "col-done"]
    placed = [cid for column in board["columns"] for cid in column["cardIds"]]
    assert sorted(placed) == sorted(board["cards"])  # every card sits in exactly one column
    assert normalize_board(BoardData.model_validate(board)) == board  # saves exactly as stored, no fields lost

    assert [column["cardIds"] for column in board["columns"]] == [
        ["card-guide-start", "card-guide-prompt"],
        ["card-guide-format", "card-sample-meeting"],
        ["card-guide-ai"],
        ["card-guide-share"],
    ]
    cards = board["cards"]
    assert cards["card-guide-start"]["title"] == "Kanvas Studio 시작하기"
    assert cards["card-guide-ai"]["assignee"] == "alice"
    assert cards["card-guide-format"]["dueDate"] > date.today().isoformat()  # an upcoming date, never overdue
    assert all("가이드" in card["labels"] for card_id, card in cards.items() if card_id != "card-sample-meeting")
    # The free-AI guide shows the answer format the AI chat reads, and points at the chat.
    assert "[카드]" in cards["card-guide-prompt"]["details"] and "AI 채팅" in cards["card-guide-prompt"]["details"]
    # The example card is filled in the way such a card comes out: every field and a checklist.
    meeting = cards["card-sample-meeting"]
    assert meeting["priority"] == "high"
    assert meeting["dueDate"] == (date.today() + timedelta(days=2)).isoformat()
    assert meeting["labels"] == ["회의", "샘플"]
    assert meeting["assignee"] == "alice"
    assert "- [ ]" in meeting["details"]
    # The guides demonstrate the card format they explain, and their card links point at real cards.
    assert "==옵시디언 문법==" in cards["card-guide-format"]["details"]
    titles = {card["title"] for card in cards.values()}
    for card in cards.values():
        for target in re.findall(r"\[\[([^\]|#]+)", card["details"]):
            assert target in titles, target


def test_sample_board_is_fresh_each_time():
    first = db.sample_board("a")
    first["cards"]["card-guide-start"]["labels"].append("changed")
    assert db.sample_board("a")["cards"]["card-guide-start"]["labels"] == ["가이드"]


def test_fresh_database_seeds_the_demo_admin_with_guide_cards():
    user = db.get_user_by_username("user")
    board = json.loads(db.list_boards_for_user(user["id"])[0]["board_data"])
    assert board["cards"].keys() == db.sample_board("user")["cards"].keys()


def test_startup_converts_existing_boards_once_and_bumps_the_version():
    user = db.get_user_by_username("user")
    board_id = db.list_boards_for_user(user["id"])[0]["id"]
    with db.connect() as conn:
        conn.execute("UPDATE boards SET board_data = ?, version = 5 WHERE id = ?", (json.dumps(LEGACY_BOARD), board_id))
        other = conn.execute(
            "INSERT INTO boards (user_id, name, board_data) VALUES (?, 'Custom', ?)",
            (user["id"], json.dumps({"columns": [{"id": "x", "title": "Mine", "cardIds": []}], "cards": {}})),
        ).lastrowid

    db.init_database()
    converted = db.get_board_for_user(board_id, user["id"])
    assert converted["version"] == 6
    assert [c["id"] for c in json.loads(converted["board_data"])["columns"]] == ["col-backlog", "col-todo", "col-progress", "col-done"]
    assert db.get_board_for_user(other, user["id"])["version"] == 1  # a custom layout is untouched

    db.init_database()  # running again changes nothing
    assert db.get_board_for_user(board_id, user["id"])["version"] == 6
