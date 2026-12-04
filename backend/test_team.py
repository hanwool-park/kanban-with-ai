"""Team install: sign-up needs the invite code, the default admin password is replaced, data can be backed up."""
import os
import sqlite3

import pytest

import backup
import database as db
import setup_team
from security import verify_password


def _register(client, **extra):
    return client.post("/api/auth/register", json={"username": "alice", "password": "password123", **extra})


def test_sign_up_is_open_without_a_code(client):
    assert client.get("/api/auth/config").json() == {"invite_required": False, "public_url": None}
    assert _register(client).status_code == 201


@pytest.mark.parametrize("extra", [{}, {"invite_code": "wrong"}, {"invite_code": "틀린코드"}])
def test_sign_up_with_a_code_refuses_others(client, monkeypatch, extra):
    monkeypatch.setenv("SIGNUP_CODE", "team-code")
    assert client.get("/api/auth/config").json()["invite_required"] is True
    response = _register(client, **extra)
    assert response.status_code == 403
    assert response.json()["detail"] == "초대 코드가 올바르지 않습니다"
    assert db.get_user_by_username("alice") is None


def test_config_gives_the_team_address_for_phones(client, monkeypatch):
    # start.sh passes the server's address on the office network, so the app can show it as a QR code.
    monkeypatch.setenv("PUBLIC_URL", " http://192.168.0.10:8000 ")
    assert client.get("/api/auth/config").json()["public_url"] == "http://192.168.0.10:8000"


def test_sign_up_with_the_right_code(client, monkeypatch):
    monkeypatch.setenv("SIGNUP_CODE", "team-code")
    assert _register(client, invite_code=" team-code ").status_code == 201


def _answers(monkeypatch, *values):
    replies = iter(values)
    monkeypatch.setattr(setup_team, "getpass", lambda prompt: next(replies))


def test_setup_replaces_the_default_password_and_writes_a_code(client, admin_headers, monkeypatch, tmp_path, capsys):
    _answers(monkeypatch, "short", "password", "good-password", "typo-password", "good-password", "good-password")
    setup_team.main(str(tmp_path))
    assert verify_password("good-password", db.get_user_by_username("user")["password_hash"])
    assert client.get("/api/auth/me", headers=admin_headers).status_code == 401  # old sessions are signed out
    code = (tmp_path / "team.env").read_text().strip().removeprefix("SIGNUP_CODE=")
    assert len(code) >= 10 and code in capsys.readouterr().out
    assert (tmp_path / "team.env").stat().st_mode & 0o777 == 0o600


def test_setup_asks_again_when_the_terminal_sends_broken_characters(monkeypatch, tmp_path):
    broken = UnicodeDecodeError("utf-8", b"\xe3", 0, 1, "invalid continuation byte")
    replies = iter([broken, "good-password", "good-password"])

    def typed(prompt):
        reply = next(replies)
        if isinstance(reply, Exception):
            raise reply
        return reply

    monkeypatch.setattr(setup_team, "getpass", typed)
    setup_team.main(str(tmp_path))
    assert verify_password("good-password", db.get_user_by_username("user")["password_hash"])


def test_setup_run_again_asks_nothing_and_keeps_the_code(monkeypatch, tmp_path):
    _answers(monkeypatch, "good-password", "good-password")
    setup_team.main(str(tmp_path))
    first = (tmp_path / "team.env").read_text()
    _answers(monkeypatch)  # any prompt would raise
    setup_team.main(str(tmp_path))
    assert (tmp_path / "team.env").read_text() == first


def test_backup_is_a_complete_copy(client, tmp_path):
    _register(client)
    target = str(tmp_path / "copy.db")
    backup.main(target)
    with sqlite3.connect(target) as copy:
        assert [r[0] for r in copy.execute("SELECT username FROM users ORDER BY id")] == ["user", "alice"]
    assert os.path.getsize(target) > 0
