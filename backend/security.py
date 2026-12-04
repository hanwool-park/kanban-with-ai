import hashlib
import hmac
import secrets

SCRYPT_PARAMS = {"n": 2**14, "r": 8, "p": 1}


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, **SCRYPT_PARAMS)
    return f"scrypt${salt.hex()}${digest.hex()}"


def is_password_hash(stored: str) -> bool:
    return stored.startswith("scrypt$")


def verify_password(password: str, stored: str) -> bool:
    parts = stored.split("$")
    if len(parts) != 3 or parts[0] != "scrypt":
        return False
    digest = hashlib.scrypt(password.encode(), salt=bytes.fromhex(parts[1]), **SCRYPT_PARAMS)
    return hmac.compare_digest(digest.hex(), parts[2])


def new_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """Sessions store only a hash, so a leaked database does not leak live tokens."""
    return hashlib.sha256(token.encode()).hexdigest()
