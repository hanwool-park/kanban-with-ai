"""AI provider, model and API key, kept in a JSON file on the owner's own computer.

The file lives outside the database and the project (default ~/.kanvas-studio/ai-settings.json; the Docker
start script mounts that folder at /app/config). It is read on every request, so editing it by hand takes
effect immediately. Without the file the server falls back to the environment variables (.env).

{
  "provider": "openrouter",      // openrouter | openai | ollama | custom
  "base_url": "",                // only for ollama / custom
  "model": "openai/gpt-oss-120b",
  "api_key": "sk-or-..."
}
"""

import json
import os
import tempfile
from typing import Optional
from urllib.parse import urlparse

from ai_client import PROVIDERS, AISettings

DEFAULT_PATH = os.path.join("~", ".kanvas-studio", "ai-settings.json")


class SettingsFileError(RuntimeError):
    """The settings file exists but cannot be used."""


def settings_path() -> str:
    return os.path.expanduser(os.environ.get("AI_SETTINGS_PATH") or DEFAULT_PATH)


def normalize_base_url(provider: str, base_url: str) -> str:
    """Preset providers use their own address; ollama / custom need a valid http(s) URL."""
    if not PROVIDERS[provider]["needs_url"]:
        return ""
    url = base_url.strip().rstrip("/")
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("주소는 http:// 또는 https:// 로 시작하는 올바른 URL이어야 합니다")
    if provider == "ollama" and not url.endswith("/v1"):
        url += "/v1"
    return url


def load() -> Optional[dict]:
    """The saved settings, or None when there is no file. Raises SettingsFileError if it is unusable."""
    path = settings_path()
    if not os.path.exists(path):
        return None
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, json.JSONDecodeError) as error:
        raise SettingsFileError("설정 파일을 읽을 수 없습니다. 파일 형식을 확인해 주세요") from error
    if not isinstance(data, dict) or data.get("provider") not in PROVIDERS or not str(data.get("model", "")).strip():
        raise SettingsFileError("설정 파일에 provider 또는 model 값이 올바르지 않습니다")
    return {
        "provider": data["provider"],
        "base_url": str(data.get("base_url") or ""),
        "model": str(data["model"]).strip(),
        "api_key": str(data.get("api_key") or ""),
    }


def save(provider: str, base_url: str, model: str, api_key: str) -> None:
    """Write atomically with owner-only permissions (the file holds a secret)."""
    path = settings_path()
    folder = os.path.dirname(path)
    os.makedirs(folder, mode=0o700, exist_ok=True)
    fd, temp = tempfile.mkstemp(dir=folder, prefix=".ai-settings-", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(
                {"provider": provider, "base_url": base_url, "model": model, "api_key": api_key},
                handle, ensure_ascii=False, indent=2,
            )
            handle.write("\n")
        os.chmod(temp, 0o600)
        os.replace(temp, path)
    except BaseException:
        if os.path.exists(temp):
            os.remove(temp)
        raise


def delete() -> None:
    path = settings_path()
    if os.path.exists(path):
        os.remove(path)


def resolve() -> Optional[AISettings]:
    """Settings for AI calls: the file when present, else None (the server-wide .env default)."""
    data = load()
    if data is None:
        return None
    meta = PROVIDERS[data["provider"]]
    if meta["needs_key"] and not data["api_key"]:
        raise RuntimeError("API 키가 설정되지 않았습니다. 채팅 설정(톱니바퀴)에서 키를 입력해 주세요")
    base_url = data["base_url"] if meta["needs_url"] else meta["base_url"]
    if not base_url:
        raise RuntimeError("AI 서버 주소가 설정되지 않았습니다. 채팅 설정에서 주소를 입력해 주세요")
    return AISettings(provider=data["provider"], base_url=base_url, api_key=data["api_key"], model=data["model"])


def key_hint(api_key: str) -> str:
    """Last four characters only, so the key is never sent back to the browser."""
    return f"…{api_key[-4:]}" if len(api_key) >= 8 else ("…" if api_key else "")
