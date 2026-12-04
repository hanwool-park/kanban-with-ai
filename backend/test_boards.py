import pytest

import database as db


def _board(client, headers, board_id):
    return client.get(f"/api/boards/{board_id}", headers=headers)


def _save(client, headers, board_id, data, version):
    return client.put(
        f"/api/boards/{board_id}/data", json={"data": data, "version": version}, headers=headers
    )


SIMPLE_BOARD = {
    "columns": [{"id": "c1", "title": "Todo", "cardIds": ["a"]}],
    "cards": {"a": {"id": "a", "title": "Task A", "details": ""}},
}


@pytest.fixture
def alice(register):
    return register("alice")


@pytest.fixture
def bob(register):
    return register("bob")


@pytest.fixture
def shared_board(client, alice, bob, first_board):
    """Alice's board with bob added as a member."""
    board_id = first_board(alice)
    response = client.post(f"/api/boards/{board_id}/members", json={"username": "bob"}, headers=alice)
    assert response.status_code == 201
    return board_id


# Board CRUD

def test_boards_require_auth(client):
    assert client.get("/api/boards").status_code == 401
    assert client.post("/api/boards", json={"name": "x"}).status_code == 401


def test_create_list_and_get_board(client, alice):
    response = client.post("/api/boards", json={"name": "  Launch plan  "}, headers=alice)
    assert response.status_code == 201
    created = response.json()
    assert created["name"] == "Launch plan"
    assert created["is_owner"] is True
    assert created["owner"] == "alice"
    assert created["version"] == 1
    assert len(created["data"]["columns"]) == 4

    names = [b["name"] for b in client.get("/api/boards", headers=alice).json()]
    assert names == ["Launch plan", "내 보드"]
    assert _board(client, alice, created["id"]).json()["data"] == created["data"]


def test_create_board_requires_name(client, alice, first_board):
    assert client.post("/api/boards", json={"name": ""}, headers=alice).status_code == 422
    assert client.post("/api/boards", json={"name": "   "}, headers=alice).status_code == 422
    assert client.post("/api/boards", json={"name": "x" * 81}, headers=alice).status_code == 422
    board_id = first_board(alice)
    assert client.patch(f"/api/boards/{board_id}", json={"name": "  "}, headers=alice).status_code == 422


def test_cannot_see_other_users_board(client, alice, bob, first_board):
    board_id = first_board(alice)
    assert _board(client, bob, board_id).status_code == 404
    assert _save(client, bob, board_id, SIMPLE_BOARD, 1).status_code == 404
    assert client.get("/api/boards/9999", headers=alice).status_code == 404


def test_rename_board(client, alice, first_board):
    board_id = first_board(alice)
    response = client.patch(f"/api/boards/{board_id}", json={"name": "Roadmap"}, headers=alice)
    assert response.status_code == 200
    assert response.json()["name"] == "Roadmap"
    assert _board(client, alice, board_id).json()["name"] == "Roadmap"


def test_delete_board(client, alice, first_board):
    board_id = first_board(alice)
    assert client.delete(f"/api/boards/{board_id}", headers=alice).status_code == 204
    assert _board(client, alice, board_id).status_code == 404
    assert client.get("/api/boards", headers=alice).json() == []


def test_new_boards_start_empty(client, alice):
    """Only the first board of an account gets guide cards."""
    created = client.post("/api/boards", json={"name": "Clean"}, headers=alice).json()
    assert created["data"]["cards"] == {}


def test_owner_resets_board_to_guide_cards(client, alice, first_board):
    board_id = first_board(alice)
    assert _save(client, alice, board_id, SIMPLE_BOARD, 1).json() == {"version": 2}

    response = client.post(f"/api/boards/{board_id}/reset", headers=alice)
    assert response.status_code == 200
    body = response.json()
    assert body["version"] == 3  # open copies elsewhere reload instead of overwriting the reset
    assert body["data"]["cards"].keys() == db.sample_board("alice")["cards"].keys()
    assert _board(client, alice, board_id).json()["data"] == body["data"]


def test_only_the_owner_can_reset_a_board(client, bob, shared_board):
    assert client.post(f"/api/boards/{shared_board}/reset", headers=bob).status_code == 403
    assert client.post("/api/boards/9999/reset", headers=bob).status_code == 404


def test_reset_reports_a_conflicting_save(client, alice, first_board, monkeypatch):
    board_id = first_board(alice)
    monkeypatch.setattr(db, "save_board_data", lambda *_args: None)  # someone saved in between
    response = client.post(f"/api/boards/{board_id}/reset", headers=alice)
    assert response.status_code == 409
    assert "다른 사람이" in response.json()["detail"]


# Saving board data

def test_save_increments_version(client, alice, first_board):
    board_id = first_board(alice)
    response = _save(client, alice, board_id, SIMPLE_BOARD, 1)
    assert response.status_code == 200
    assert response.json() == {"version": 2}
    board = _board(client, alice, board_id).json()
    assert board["version"] == 2
    assert board["data"]["columns"] == SIMPLE_BOARD["columns"]


def test_stale_save_returns_conflict_with_latest_board(client, alice, first_board):
    board_id = first_board(alice)
    assert _save(client, alice, board_id, SIMPLE_BOARD, 1).status_code == 200
    stale = _save(client, alice, board_id, {**SIMPLE_BOARD, "cards": {}}, 1)
    assert stale.status_code == 409
    detail = stale.json()["detail"]
    assert detail["board"]["version"] == 2
    assert detail["board"]["data"]["cards"]["a"]["title"] == "Task A"


def test_save_rejects_board_without_columns(client, alice, first_board):
    board_id = first_board(alice)
    assert _save(client, alice, board_id, {"columns": [], "cards": {}}, 1).status_code == 400


def test_save_drops_dangling_and_duplicate_card_ids(client, alice, first_board):
    board_id = first_board(alice)
    data = {
        "columns": [
            {"id": "c1", "title": "One", "cardIds": ["a", "ghost", "a"]},
            {"id": "c2", "title": "Two", "cardIds": ["a"]},
        ],
        "cards": {"a": {"id": "a", "title": "A", "details": ""}},
    }
    assert _save(client, alice, board_id, data, 1).status_code == 200
    columns = _board(client, alice, board_id).json()["data"]["columns"]
    assert [c["cardIds"] for c in columns] == [["a"], []]


def test_card_fields_round_trip(client, alice, first_board):
    board_id = first_board(alice)
    card = {
        "id": "a",
        "title": "Ship it",
        "details": "Notes",
        "dueDate": "2026-12-31",
        "priority": "high",
        "labels": ["release", "web"],
        "assignee": "alice",
    }
    data = {"columns": [{"id": "c1", "title": "Todo", "cardIds": ["a"]}], "cards": {"a": card}}
    assert _save(client, alice, board_id, data, 1).status_code == 200
    assert _board(client, alice, board_id).json()["data"]["cards"]["a"] == card


def test_card_defaults_fill_missing_fields(client, alice, first_board):
    board_id = first_board(alice)
    assert _save(client, alice, board_id, SIMPLE_BOARD, 1).status_code == 200
    card = _board(client, alice, board_id).json()["data"]["cards"]["a"]
    assert card == {
        "id": "a", "title": "Task A", "details": "", "dueDate": None,
        "priority": None, "labels": [], "assignee": None,
    }


@pytest.mark.parametrize(
    "bad_card",
    [
        {"priority": "urgent"},
        {"dueDate": "next week"},
        {"title": ""},
        {"title": "   "},
        {"labels": ["x"] * 11},
        {"labels": ["x" * 31]},
        {"labels": [""]},
    ],
)
def test_save_rejects_invalid_card_fields(client, alice, first_board, bad_card):
    board_id = first_board(alice)
    card = {"id": "a", "title": "A", "details": "", **bad_card}
    data = {"columns": [{"id": "c1", "title": "Todo", "cardIds": ["a"]}], "cards": {"a": card}}
    assert _save(client, alice, board_id, data, 1).status_code == 422


# Members and sharing

def test_owner_shares_board_with_member(client, alice, bob, shared_board):
    bob_boards = client.get("/api/boards", headers=bob).json()
    shared = next(b for b in bob_boards if b["id"] == shared_board)
    assert shared["is_owner"] is False
    assert shared["owner"] == "alice"

    members = client.get(f"/api/boards/{shared_board}/members", headers=bob).json()
    assert [(m["username"], m["is_owner"]) for m in members] == [("alice", True), ("bob", False)]


def test_member_can_edit_but_not_rename_delete_or_share(client, alice, bob, shared_board):
    assert _save(client, bob, shared_board, SIMPLE_BOARD, 1).status_code == 200
    assert _board(client, alice, shared_board).json()["version"] == 2
    assert client.patch(f"/api/boards/{shared_board}", json={"name": "Mine"}, headers=bob).status_code == 403
    assert client.delete(f"/api/boards/{shared_board}", headers=bob).status_code == 403
    response = client.post(f"/api/boards/{shared_board}/members", json={"username": "alice"}, headers=bob)
    assert response.status_code == 403


def test_concurrent_edits_by_members_conflict(client, alice, bob, shared_board):
    assert _save(client, alice, shared_board, SIMPLE_BOARD, 1).status_code == 200
    assert _save(client, bob, shared_board, SIMPLE_BOARD, 1).status_code == 409


def test_add_member_errors(client, alice, register, shared_board, admin_headers):
    assert client.post(
        f"/api/boards/{shared_board}/members", json={"username": "ghost"}, headers=alice
    ).status_code == 404
    assert client.post(
        f"/api/boards/{shared_board}/members", json={"username": "BOB"}, headers=alice
    ).status_code == 409
    assert client.post(
        f"/api/boards/{shared_board}/members", json={"username": "alice"}, headers=alice
    ).status_code == 409

    register("carol")
    carol_id = next(u["id"] for u in client.get("/api/users", headers=admin_headers).json() if u["username"] == "carol")
    client.patch(f"/api/users/{carol_id}", json={"is_active": False}, headers=admin_headers)
    assert client.post(
        f"/api/boards/{shared_board}/members", json={"username": "carol"}, headers=alice
    ).status_code == 404


def _member_id(client, headers, board_id, username):
    members = client.get(f"/api/boards/{board_id}/members", headers=headers).json()
    return next(m["id"] for m in members if m["username"] == username)


def test_owner_removes_member(client, alice, bob, shared_board):
    bob_id = _member_id(client, alice, shared_board, "bob")
    assert client.delete(f"/api/boards/{shared_board}/members/{bob_id}", headers=alice).status_code == 204
    assert _board(client, bob, shared_board).status_code == 404


def test_member_can_leave_but_not_remove_others(client, alice, bob, register, shared_board):
    carol = register("carol")
    client.post(f"/api/boards/{shared_board}/members", json={"username": "carol"}, headers=alice)
    carol_id = _member_id(client, alice, shared_board, "carol")
    bob_id = _member_id(client, alice, shared_board, "bob")

    assert client.delete(f"/api/boards/{shared_board}/members/{carol_id}", headers=bob).status_code == 403
    assert client.delete(f"/api/boards/{shared_board}/members/{bob_id}", headers=bob).status_code == 204
    assert _board(client, bob, shared_board).status_code == 404
    assert _board(client, carol, shared_board).status_code == 200


def test_owner_cannot_be_removed(client, alice, bob, shared_board):
    alice_id = _member_id(client, alice, shared_board, "alice")
    assert client.delete(f"/api/boards/{shared_board}/members/{alice_id}", headers=alice).status_code == 400
    assert client.delete(f"/api/boards/{shared_board}/members/{alice_id}", headers=bob).status_code == 400


def test_deleting_owner_removes_shared_board(client, alice, bob, shared_board, admin_headers):
    alice_id = _member_id(client, alice, shared_board, "alice")
    assert client.delete(f"/api/users/{alice_id}", headers=admin_headers).status_code == 204
    assert _board(client, bob, shared_board).status_code == 404
    assert [b["owner"] for b in client.get("/api/boards", headers=bob).json()] == ["bob"]
