import database as db
from conftest import bearer
from security import verify_password


# Utility endpoints

def test_health_endpoint(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "kanvas-studio"}


def test_startup_creates_database(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from main import app

    monkeypatch.setattr(db, "DATABASE_PATH", str(tmp_path / "startup.db"))
    with TestClient(app) as started:
        assert started.post("/api/auth/login", json={"username": "user", "password": "password"}).status_code == 200


# Registration

def test_register_returns_token_and_creates_first_board(client):
    response = client.post("/api/auth/register", json={"username": "alice", "password": "password123"})
    assert response.status_code == 201
    body = response.json()
    assert body["user"]["username"] == "alice"
    assert body["user"]["role"] == "member"
    assert body["token"]

    boards = client.get("/api/boards", headers=bearer(body["token"])).json()
    assert [b["name"] for b in boards] == ["내 보드"]
    board = client.get(f"/api/boards/{boards[0]['id']}", headers=bearer(body["token"])).json()
    assert [c["title"] for c in board["data"]["columns"]] == [
        "Backlog", "To-do", "In progress", "Done",
    ]
    # Guide cards and an example card show a first-time user how things work.
    assert [len(c["cardIds"]) for c in board["data"]["columns"]] == [2, 2, 1, 1]
    assert board["data"]["cards"]["card-guide-ai"]["assignee"] == "alice"


def test_register_rejects_invalid_username(client):
    for username in ["ab", "has space", "a" * 33, "bad!chars"]:
        response = client.post("/api/auth/register", json={"username": username, "password": "password123"})
        assert response.status_code == 400, username


def test_register_rejects_short_password(client):
    response = client.post("/api/auth/register", json={"username": "alice", "password": "short"})
    assert response.status_code == 400


def test_register_rejects_duplicate_username_case_insensitively(client, register):
    register("alice")
    response = client.post("/api/auth/register", json={"username": "ALICE", "password": "password123"})
    assert response.status_code == 409


def test_register_stores_hashed_password(client, register):
    register("alice", "password123")
    stored = db.get_user_by_username("alice")["password_hash"]
    assert stored != "password123"
    assert verify_password("password123", stored)


# Login / session

def test_login_with_seeded_demo_admin(client):
    response = client.post("/api/auth/login", json={"username": "user", "password": "password"})
    assert response.status_code == 200
    assert response.json()["user"]["role"] == "admin"


def test_login_is_case_insensitive_on_username(client, register):
    register("Alice")
    response = client.post("/api/auth/login", json={"username": "alice", "password": "password123"})
    assert response.status_code == 200
    assert response.json()["user"]["username"] == "Alice"


def test_login_rejects_wrong_password_and_unknown_user(client):
    assert client.post("/api/auth/login", json={"username": "user", "password": "nope"}).status_code == 401
    assert client.post("/api/auth/login", json={"username": "ghost", "password": "x"}).status_code == 401


def test_me_requires_valid_token(client, admin_headers):
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": "Basic abc"}).status_code == 401
    assert client.get("/api/auth/me", headers=bearer("not-a-real-token")).status_code == 401
    response = client.get("/api/auth/me", headers=admin_headers)
    assert response.status_code == 200
    assert response.json()["username"] == "user"


def test_logout_invalidates_token(client, admin_headers):
    assert client.post("/api/auth/logout", headers=admin_headers).status_code == 204
    assert client.get("/api/auth/me", headers=admin_headers).status_code == 401


def test_logout_requires_token(client):
    assert client.post("/api/auth/logout").status_code == 401


def test_expired_session_is_rejected(client, admin_headers):
    with db.connect() as conn:
        conn.execute("UPDATE sessions SET created_at = datetime('now', '-31 days')")
    assert client.get("/api/auth/me", headers=admin_headers).status_code == 401


def test_change_password(client, register):
    headers = register("alice", "password123")
    wrong = client.post(
        "/api/auth/password",
        json={"current_password": "wrong-password", "new_password": "newpassword1"},
        headers=headers,
    )
    assert wrong.status_code == 400
    too_short = client.post(
        "/api/auth/password",
        json={"current_password": "password123", "new_password": "short"},
        headers=headers,
    )
    assert too_short.status_code == 400
    ok = client.post(
        "/api/auth/password",
        json={"current_password": "password123", "new_password": "newpassword1"},
        headers=headers,
    )
    assert ok.status_code == 204
    assert client.post("/api/auth/login", json={"username": "alice", "password": "password123"}).status_code == 401
    assert client.post("/api/auth/login", json={"username": "alice", "password": "newpassword1"}).status_code == 200


# User management

def test_list_users_requires_admin(client, register, admin_headers):
    member = register("alice")
    assert client.get("/api/users", headers=member).status_code == 403
    users = client.get("/api/users", headers=admin_headers).json()
    assert [u["username"] for u in users] == ["alice", "user"]
    assert {u["username"]: u["board_count"] for u in users} == {"alice": 1, "user": 1}


def _user_id(client, admin_headers, username):
    return next(u["id"] for u in client.get("/api/users", headers=admin_headers).json() if u["username"] == username)


def test_admin_can_promote_and_demote(client, register, admin_headers):
    register("alice")
    alice_id = _user_id(client, admin_headers, "alice")
    response = client.patch(f"/api/users/{alice_id}", json={"role": "admin"}, headers=admin_headers)
    assert response.status_code == 200
    assert response.json()["role"] == "admin"
    response = client.patch(f"/api/users/{alice_id}", json={"role": "member"}, headers=admin_headers)
    assert response.json()["role"] == "member"


def test_admin_rejects_unknown_role(client, register, admin_headers):
    register("alice")
    alice_id = _user_id(client, admin_headers, "alice")
    assert client.patch(f"/api/users/{alice_id}", json={"role": "owner"}, headers=admin_headers).status_code == 422


def test_disabling_user_ends_sessions_and_blocks_login(client, register, admin_headers):
    alice = register("alice")
    alice_id = _user_id(client, admin_headers, "alice")
    response = client.patch(f"/api/users/{alice_id}", json={"is_active": False}, headers=admin_headers)
    assert response.json()["is_active"] is False
    assert client.get("/api/auth/me", headers=alice).status_code == 401
    login = client.post("/api/auth/login", json={"username": "alice", "password": "password123"})
    assert login.status_code == 403

    client.patch(f"/api/users/{alice_id}", json={"is_active": True}, headers=admin_headers)
    login = client.post("/api/auth/login", json={"username": "alice", "password": "password123"})
    assert login.status_code == 200


def test_admin_cannot_demote_or_disable_self(client, admin_headers):
    admin_id = client.get("/api/auth/me", headers=admin_headers).json()["id"]
    assert client.patch(f"/api/users/{admin_id}", json={"role": "member"}, headers=admin_headers).status_code == 400
    assert client.patch(f"/api/users/{admin_id}", json={"is_active": False}, headers=admin_headers).status_code == 400


def test_update_unknown_user_returns_404(client, admin_headers):
    assert client.patch("/api/users/9999", json={"role": "admin"}, headers=admin_headers).status_code == 404


def test_member_cannot_manage_users(client, register):
    alice = register("alice")
    register("bob")
    assert client.patch("/api/users/1", json={"role": "member"}, headers=alice).status_code == 403
    assert client.delete("/api/users/1", headers=alice).status_code == 403


def test_admin_deletes_user_and_their_data(client, register, admin_headers):
    alice = register("alice")
    alice_id = _user_id(client, admin_headers, "alice")
    assert client.delete(f"/api/users/{alice_id}", headers=admin_headers).status_code == 204
    assert client.get("/api/auth/me", headers=alice).status_code == 401
    assert db.get_user_by_username("alice") is None
    with db.connect() as conn:
        assert conn.execute("SELECT COUNT(*) FROM boards WHERE user_id = ?", (alice_id,)).fetchone()[0] == 0


def test_admin_cannot_delete_self_or_unknown_user(client, admin_headers):
    admin_id = client.get("/api/auth/me", headers=admin_headers).json()["id"]
    assert client.delete(f"/api/users/{admin_id}", headers=admin_headers).status_code == 400
    assert client.delete("/api/users/9999", headers=admin_headers).status_code == 404


def _login(client, username, password):
    response = client.post("/api/auth/login", json={"username": username, "password": password})
    assert response.status_code == 200, response.text
    return bearer(response.json()["token"])


def test_changing_password_signs_out_other_sessions(client, register):
    current = register("alice", "password123")
    other_device = _login(client, "alice", "password123")
    response = client.post(
        "/api/auth/password",
        json={"current_password": "password123", "new_password": "newpassword1"},
        headers=current,
    )
    assert response.status_code == 204
    assert client.get("/api/auth/me", headers=current).status_code == 200
    assert client.get("/api/auth/me", headers=other_device).status_code == 401


def test_admin_resets_a_forgotten_password(client, register, admin_headers):
    alice = register("alice", "password123")
    alice_id = _user_id(client, admin_headers, "alice")
    response = client.post(f"/api/users/{alice_id}/password", json={"new_password": "temporary1"}, headers=admin_headers)
    assert response.status_code == 204
    assert client.get("/api/auth/me", headers=alice).status_code == 401
    assert client.post("/api/auth/login", json={"username": "alice", "password": "password123"}).status_code == 401
    _login(client, "alice", "temporary1")


def test_password_reset_validation_and_permissions(client, register, admin_headers):
    alice = register("alice")
    alice_id = _user_id(client, admin_headers, "alice")
    assert client.post(f"/api/users/{alice_id}/password", json={"new_password": "short"}, headers=admin_headers).status_code == 400
    assert client.post("/api/users/9999/password", json={"new_password": "temporary1"}, headers=admin_headers).status_code == 404
    assert client.post(f"/api/users/{alice_id}/password", json={"new_password": "temporary1"}, headers=alice).status_code == 403


def test_signing_in_clears_expired_sessions(client, register):
    register("alice")
    with db.connect() as conn:
        conn.execute("UPDATE sessions SET created_at = datetime('now', '-31 days')")
    _login(client, "alice", "password123")
    with db.connect() as conn:
        assert conn.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 1


def test_simultaneous_registration_reports_conflict(client, register, monkeypatch):
    register("alice")
    # Simulate the race: the duplicate check runs before the other request commits.
    monkeypatch.setattr(db, "get_user_by_username", lambda _username: None)
    response = client.post("/api/auth/register", json={"username": "alice", "password": "password123"})
    assert response.status_code == 409


def _has_hangul(text) -> bool:
    return any("가" <= ch <= "힣" for ch in str(text))


def test_user_facing_errors_are_korean(client, register, admin_headers):
    """The UI shows API error text as-is, so every error path a user can hit must be Korean."""
    alice = register("alice")
    alice_id = _user_id(client, admin_headers, "alice")
    board_id = client.get("/api/boards", headers=alice).json()[0]["id"]
    admin_id = client.get("/api/auth/me", headers=admin_headers).json()["id"]
    cases = [
        client.get("/api/auth/me"),
        client.get("/api/auth/me", headers=bearer("bad-token")),
        client.post("/api/auth/login", json={"username": "user", "password": "wrong"}),
        client.post("/api/auth/register", json={"username": "x", "password": "password123"}),
        client.post("/api/auth/register", json={"username": "alice", "password": "password123"}),
        client.post("/api/auth/register", json={"username": "valid-name", "password": "short"}),
        client.post("/api/auth/password", json={"current_password": "nope", "new_password": "password456"}, headers=alice),
        client.get("/api/users", headers=alice),
        client.patch("/api/users/9999", json={"role": "admin"}, headers=admin_headers),
        client.patch(f"/api/users/{admin_id}", json={"role": "member"}, headers=admin_headers),
        client.delete(f"/api/users/{admin_id}", headers=admin_headers),
        client.get("/api/boards/9999", headers=alice),
        client.patch(f"/api/boards/{board_id}", json={"name": "ok"}, headers=register("bob")),
        client.post(f"/api/boards/{board_id}/members", json={"username": "ghost"}, headers=alice),
        client.post(f"/api/boards/{board_id}/members", json={"username": "alice"}, headers=alice),
        client.put(f"/api/boards/{board_id}/data", json={"data": {"columns": [], "cards": {}}, "version": 1}, headers=alice),
    ]
    for response in cases:
        assert response.status_code >= 400
        detail = response.json()["detail"]
        assert _has_hangul(detail), (response.request.method, response.request.url.path, detail)
    stale = client.put(
        f"/api/boards/{board_id}/data",
        json={"data": {"columns": [{"id": "c", "title": "C", "cardIds": []}], "cards": {}}, "version": 99},
        headers=alice,
    )
    assert stale.status_code == 409 and _has_hangul(stale.json()["detail"]["message"])
