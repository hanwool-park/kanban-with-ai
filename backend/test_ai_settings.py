import json
import os
import stat
from unittest.mock import MagicMock, patch

import httpx
import openai
import pytest

import ai_client
import ai_settings
from ai_client import AISettings
from conftest import bearer


@pytest.fixture(autouse=True)
def no_env_default(monkeypatch):
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    monkeypatch.delenv("OLLAMA_BASE_URL", raising=False)


def _put(client, headers, **body):
    return client.put("/api/ai/settings", json=body, headers=headers)


def _saved():
    with open(ai_settings.settings_path(), encoding="utf-8") as handle:
        return json.load(handle)


OPENROUTER = {"provider": "openrouter", "model": "openai/gpt-oss-120b", "api_key": "sk-or-secret-1234"}


# Reading settings

def test_settings_require_sign_in(client):
    assert client.get("/api/ai/settings").status_code == 401
    assert client.put("/api/ai/settings", json=OPENROUTER).status_code == 401


def test_admin_sees_not_configured_state(client, admin_headers):
    view = client.get("/api/ai/settings", headers=admin_headers).json()
    assert view["source"] == "none"
    assert view["can_edit"] is True
    assert view["has_key"] is False
    assert [p["id"] for p in view["providers"]] == ["openrouter", "openai", "ollama", "custom"]


def test_server_default_from_env_is_reported(client, admin_headers, monkeypatch):
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-env")
    monkeypatch.setenv("OPENROUTER_MODEL", "some/model")
    view = client.get("/api/ai/settings", headers=admin_headers).json()
    assert (view["source"], view["provider"], view["model"], view["has_key"]) == ("default", "openrouter", "some/model", True)
    assert "sk-env" not in json.dumps(view)

    monkeypatch.delenv("OPENROUTER_API_KEY")
    monkeypatch.setenv("OLLAMA_BASE_URL", "http://localhost:11434")
    view = client.get("/api/ai/settings", headers=admin_headers).json()
    assert (view["source"], view["provider"]) == ("default", "ollama")


def test_members_only_see_the_model(client, register, admin_headers):
    _put(client, admin_headers, **OPENROUTER)
    view = client.get("/api/ai/settings", headers=register("alice")).json()
    assert view == {"source": "file", "provider": "openrouter", "model": "openai/gpt-oss-120b",
                    "can_edit": False, "error": None}


# Writing settings

def test_admin_saves_settings_to_a_private_json_file(client, admin_headers):
    response = _put(client, admin_headers, **OPENROUTER)
    assert response.status_code == 200
    view = response.json()
    assert (view["source"], view["has_key"], view["key_hint"]) == ("file", True, "…1234")
    assert "sk-or-secret-1234" not in response.text  # the key never goes back to the browser

    assert _saved() == {"provider": "openrouter", "base_url": "", "model": "openai/gpt-oss-120b",
                        "api_key": "sk-or-secret-1234"}
    if os.name == "posix":
        assert stat.S_IMODE(os.stat(ai_settings.settings_path()).st_mode) == 0o600
    assert "sk-or-secret-1234" not in client.get("/api/ai/settings", headers=admin_headers).text


def test_members_cannot_change_settings(client, register, admin_headers):
    alice = register("alice")
    assert _put(client, alice, **OPENROUTER).status_code == 403
    assert client.delete("/api/ai/settings", headers=alice).status_code == 403
    assert client.post("/api/ai/settings/test", headers=alice).status_code == 403
    assert not os.path.exists(ai_settings.settings_path())


def test_saving_without_a_key_keeps_the_saved_one(client, admin_headers):
    _put(client, admin_headers, **OPENROUTER)
    _put(client, admin_headers, provider="openrouter", model="openai/gpt-4o-mini")
    assert _saved()["api_key"] == "sk-or-secret-1234"
    assert _saved()["model"] == "openai/gpt-4o-mini"


def test_changing_provider_never_reuses_the_old_key(client, admin_headers):
    _put(client, admin_headers, **OPENROUTER)
    response = _put(client, admin_headers, provider="openai", model="gpt-4o-mini")
    assert response.status_code == 400
    assert _saved()["provider"] == "openrouter"  # unchanged
    assert _put(client, admin_headers, provider="openai", model="gpt-4o-mini", api_key="sk-openai").status_code == 200


def test_a_key_is_required_for_providers_that_need_one(client, admin_headers):
    assert _put(client, admin_headers, provider="openrouter", model="m").status_code == 400
    assert _put(client, admin_headers, provider="openrouter", model="m", api_key="   ").status_code == 400


def test_empty_key_clears_it_for_local_providers(client, admin_headers):
    _put(client, admin_headers, provider="custom", model="m", base_url="http://localhost:8080/v1", api_key="abc")
    _put(client, admin_headers, provider="custom", model="m", base_url="http://localhost:8080/v1", api_key="")
    assert _saved()["api_key"] == ""


def test_local_providers_need_a_valid_address(client, admin_headers):
    for url in ["", "localhost:11434", "ftp://host/v1", "http://user:pass@host/v1", "http://"]:
        response = _put(client, admin_headers, provider="custom", model="m", base_url=url)
        assert response.status_code == 400, url
    response = _put(client, admin_headers, provider="ollama", model="llama3.1", base_url="http://localhost:11434/")
    assert response.status_code == 200
    assert _saved()["base_url"] == "http://localhost:11434/v1"  # trailing slash dropped, /v1 added
    assert response.json()["base_url"] == "http://localhost:11434/v1"


def test_preset_providers_ignore_a_typed_address(client, admin_headers):
    _put(client, admin_headers, **OPENROUTER, base_url="http://evil.example")
    assert _saved()["base_url"] == ""


def test_invalid_fields_are_rejected(client, admin_headers):
    assert _put(client, admin_headers, provider="nope", model="m", api_key="k").status_code == 422
    assert _put(client, admin_headers, provider="openrouter", model="", api_key="k").status_code == 422


def test_reset_deletes_the_file(client, admin_headers):
    _put(client, admin_headers, **OPENROUTER)
    assert client.delete("/api/ai/settings", headers=admin_headers).status_code == 204
    assert not os.path.exists(ai_settings.settings_path())
    assert client.get("/api/ai/settings", headers=admin_headers).json()["source"] == "none"
    assert client.delete("/api/ai/settings", headers=admin_headers).status_code == 204  # idempotent


def test_hand_edited_file_is_used_immediately(client, admin_headers):
    path = ai_settings.settings_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump({"provider": "openai", "model": "gpt-4o-mini", "api_key": "sk-by-hand-9999"}, handle)
    view = client.get("/api/ai/settings", headers=admin_headers).json()
    assert (view["source"], view["provider"], view["key_hint"]) == ("file", "openai", "…9999")


@pytest.mark.parametrize("content", ["{not json", "[]", '{"provider": "nope", "model": "m"}', '{"provider": "openai"}'])
def test_unusable_file_is_reported_and_blocks_ai_calls(client, admin_headers, content):
    path = ai_settings.settings_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(content)
    view = client.get("/api/ai/settings", headers=admin_headers).json()
    assert view["error"] and view["source"] == "none"
    assert client.get("/api/ai/settings", headers=bearer("x")).status_code == 401

    board = client.get("/api/boards", headers=admin_headers).json()[0]["id"]
    chat = client.post(f"/api/boards/{board}/ai/chat", json={"message": "hi"}, headers=admin_headers)
    assert chat.status_code == 503 and "설정 파일" in chat.json()["detail"]
    # Saving replaces a broken file.
    assert _put(client, admin_headers, **OPENROUTER).status_code == 200


# Using the settings

def test_chat_uses_the_saved_settings(client, admin_headers):
    _put(client, admin_headers, provider="openai", model="gpt-4o-mini", api_key="sk-openai")
    board = client.get("/api/boards", headers=admin_headers).json()[0]["id"]
    with patch("main.structured_chat", return_value={"response": "ok", "board_update": None}) as mock:
        client.post(f"/api/boards/{board}/ai/chat", json={"message": "hi"}, headers=admin_headers)
    assert mock.call_args[0][1] == AISettings("openai", "https://api.openai.com/v1", "sk-openai", "gpt-4o-mini")


def test_chat_without_a_file_uses_the_server_default(client, admin_headers):
    board = client.get("/api/boards", headers=admin_headers).json()[0]["id"]
    with patch("main.structured_chat", return_value={"response": "ok", "board_update": None}) as mock:
        client.post(f"/api/boards/{board}/ai/chat", json={"message": "hi"}, headers=admin_headers)
    assert mock.call_args[0][1] is None


def test_connection_test(client, admin_headers):
    _put(client, admin_headers, **OPENROUTER)
    with patch("main.chat", return_value="ok") as mock:
        response = client.post("/api/ai/settings/test", headers=admin_headers)
    assert response.json() == {"ok": True, "model": "openai/gpt-oss-120b", "reply": "ok"}
    assert mock.call_args[0][1].api_key == "sk-or-secret-1234"


def test_connection_test_reports_friendly_errors(client, admin_headers):
    _put(client, admin_headers, **OPENROUTER)
    error = openai.AuthenticationError(
        "secret provider text", response=httpx.Response(401, request=httpx.Request("POST", "http://x")), body=None
    )
    with patch("main.chat", side_effect=error):
        response = client.post("/api/ai/settings/test", headers=admin_headers)
    assert response.status_code == 503
    assert "API 키가 올바르지 않" in response.json()["detail"]
    assert "secret provider text" not in response.text


def test_connection_test_without_any_setup(client, admin_headers):
    response = client.post("/api/ai/settings/test", headers=admin_headers)
    assert response.status_code == 503
    assert "설정" in response.json()["detail"]


def test_a_missing_key_in_the_file_is_reported(client, admin_headers):
    path = ai_settings.settings_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump({"provider": "openrouter", "model": "m"}, handle)
    assert "API 키" in client.post("/api/ai/settings/test", headers=admin_headers).json()["detail"]
    with open(path, "w", encoding="utf-8") as handle:
        json.dump({"provider": "custom", "model": "m"}, handle)
    assert "주소" in client.post("/api/ai/settings/test", headers=admin_headers).json()["detail"]


# Units

def test_key_hint():
    assert ai_settings.key_hint("") == ""
    assert ai_settings.key_hint("short") == "…"
    assert ai_settings.key_hint("sk-1234567890") == "…7890"


def test_default_path_is_under_the_home_folder(monkeypatch):
    monkeypatch.delenv("AI_SETTINGS_PATH")
    assert ai_settings.settings_path() == os.path.expanduser("~/.kanvas-studio/ai-settings.json")


def test_save_leaves_no_temp_files_and_cleans_up_on_failure(tmp_path, monkeypatch):
    monkeypatch.setenv("AI_SETTINGS_PATH", str(tmp_path / "cfg" / "ai-settings.json"))
    ai_settings.save("openai", "", "m", "k")
    assert os.listdir(tmp_path / "cfg") == ["ai-settings.json"]
    with patch("ai_settings.os.replace", side_effect=OSError("disk full")):
        with pytest.raises(OSError):
            ai_settings.save("openai", "", "m2", "k2")
    assert os.listdir(tmp_path / "cfg") == ["ai-settings.json"]
    assert ai_settings.load()["model"] == "m"


# ai_client

def _status_error(cls, status):
    return cls("provider body", response=httpx.Response(status, request=httpx.Request("POST", "http://x")), body=None)


@pytest.mark.parametrize(
    "error, expected",
    [
        (_status_error(openai.AuthenticationError, 401), "API 키"),
        (_status_error(openai.PermissionDeniedError, 403), "API 키"),
        (_status_error(openai.NotFoundError, 404), "모델을 찾을 수 없습니다"),
        (_status_error(openai.RateLimitError, 429), "한도"),
        (openai.APIConnectionError(request=httpx.Request("POST", "http://x")), "연결할 수 없습니다"),
        (openai.APITimeoutError(request=httpx.Request("POST", "http://x")), "연결할 수 없습니다"),
        (ValueError("bad json"), "형식"),
        (RuntimeError("our own message"), "our own message"),
        (KeyError("anything else"), "AI 요청에 실패했습니다"),
    ],
)
def test_friendly_error(error, expected):
    message = ai_client.friendly_error(error)
    assert expected in message
    assert "provider body" not in message


def _completion(content):
    completion = MagicMock()
    completion.choices[0].message.content = content
    return completion


def test_settings_build_a_client_for_that_provider():
    settings = AISettings("custom", "http://localhost:8080/v1", "", "my-model")
    with patch("ai_client.OpenAI") as mock_openai:
        mock_openai.return_value.chat.completions.create.return_value = _completion("hello")
        assert ai_client.chat([{"role": "user", "content": "hi"}], settings) == "hello"
    mock_openai.assert_called_once_with(base_url="http://localhost:8080/v1", api_key="none")
    assert mock_openai.return_value.chat.completions.create.call_args.kwargs["model"] == "my-model"


def test_structured_chat_falls_back_to_json_mode_for_models_without_schema_support():
    bad_request = _status_error(openai.BadRequestError, 400)
    client = MagicMock()
    client.chat.completions.create.side_effect = [bad_request, _completion('{"response": "ok", "board_update": null}')]
    with patch("ai_client._resolve", return_value=(client, "m")):
        result = ai_client.structured_chat([{"role": "user", "content": "hi"}])
    assert result == {"response": "ok", "board_update": None}
    first, second = client.chat.completions.create.call_args_list
    assert first.kwargs["response_format"]["type"] == "json_schema"
    assert second.kwargs["response_format"] == {"type": "json_object"}
    assert any("single JSON object" in m["content"] for m in second.kwargs["messages"] if m["role"] == "system")


@pytest.mark.parametrize("content", ["not json", "[1, 2]", "", None])
def test_structured_chat_rejects_non_object_answers(content):
    client = MagicMock()
    client.chat.completions.create.return_value = _completion(content)
    with patch("ai_client._resolve", return_value=(client, "m")):
        with pytest.raises(ValueError):
            ai_client.structured_chat([{"role": "user", "content": "hi"}])


def test_default_helpers(monkeypatch):
    assert ai_client.default_available() is False
    monkeypatch.setenv("OLLAMA_BASE_URL", "http://x")
    monkeypatch.setenv("OLLAMA_MODEL", "llama-x")
    assert (ai_client.default_available(), ai_client.default_provider_name(), ai_client.default_model_name()) == (True, "ollama", "llama-x")
