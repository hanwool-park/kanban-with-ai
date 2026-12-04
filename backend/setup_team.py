"""First-run team setup, run by the start scripts: replace the default admin password and create the invite code.

Safe to run on every start: it only asks while the admin password is still the public default, and keeps the code.
"""
import os
import secrets
from getpass import getpass

import database as db
from ai_settings import settings_path
from security import hash_password, verify_password

DEFAULT_PASSWORD = "password"


def ask_password() -> str:
    while True:
        try:
            first = getpass("새 관리자 비밀번호 (8~128자): ")
            if not 8 <= len(first) <= 128 or first == DEFAULT_PASSWORD:
                print("8~128자로, 기본 비밀번호와 다르게 입력해 주세요.")
            elif getpass("한 번 더 입력: ") != first:
                print("두 입력이 다릅니다.")
            else:
                return first
        except UnicodeDecodeError:  # e.g. backspacing over a Hangul character leaves half of its bytes
            print("글자가 깨졌습니다. 한/영 키를 영문으로 바꾸고 다시 입력해 주세요.")


def main(folder: str | None = None) -> None:
    folder = folder or os.path.dirname(settings_path())
    db.init_database()
    admin = db.get_user_by_username("user")
    if admin and verify_password(DEFAULT_PASSWORD, admin["password_hash"]):
        print("관리자 아이디는 user 입니다. 기본 비밀번호는 누구나 알고 있으니 새로 정해 주세요.")
        db.set_password(admin["id"], hash_password(ask_password()))
        db.delete_sessions(admin["id"])

    path = os.path.join(folder, "team.env")
    if not os.path.exists(path):
        os.makedirs(folder, exist_ok=True)
        with open(os.open(path, os.O_WRONLY | os.O_CREAT, 0o600), "w", encoding="utf-8") as handle:
            handle.write(f"SIGNUP_CODE={secrets.token_hex(6)}\n")
    with open(path, encoding="utf-8") as handle:
        code = handle.read().strip().removeprefix("SIGNUP_CODE=")
    print(f"팀원 가입용 초대 코드: {code}")


if __name__ == "__main__":  # pragma: no cover
    main()
