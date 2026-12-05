"""Cryptographic helpers for token encryption and signed OAuth/session payloads."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
from typing import Any, Optional

from cryptography.fernet import Fernet, InvalidToken


class CryptoConfigurationError(RuntimeError):
    """Raised when required encryption or signing keys are not configured."""


def _normalize_fernet_key(raw_key: str) -> bytes:
    """Return a valid 32-byte URL-safe base64 Fernet key from config input."""
    cleaned = (raw_key or "").strip()
    if not cleaned:
        raise CryptoConfigurationError(
            "INTEGRATION_TOKEN_ENCRYPTION_KEY is not configured. Generate one with: "
            "python -c \"from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())\""
        )
    try:
        raw_bytes = base64.urlsafe_b64decode(cleaned.encode("utf-8"))
        if len(raw_bytes) == 32:
            # Validate by constructing Fernet
            Fernet(cleaned.encode("utf-8"))
            return cleaned.encode("utf-8")
    except Exception:
        pass
    # Reject arbitrary short strings unless user provided valid 32-byte key material
    if len(cleaned) < 32:
        raise CryptoConfigurationError(
            "INTEGRATION_TOKEN_ENCRYPTION_KEY must be a valid Fernet key (44-char base64) or at least 32 characters."
        )
    digest = hashlib.sha256(cleaned.encode("utf-8")).digest()
    return base64.urlsafe_b64encode(digest)


def generate_fernet_key() -> str:
    """Generate a fresh URL-safe base64 Fernet key."""
    return Fernet.generate_key().decode("utf-8")


def encrypt_secret(plaintext: Optional[str], encryption_key: str) -> Optional[str]:
    """Encrypt a credential string with AEAD Fernet encryption."""
    if plaintext is None or plaintext == "":
        return None
    fernet = Fernet(_normalize_fernet_key(encryption_key))
    return fernet.encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_secret(ciphertext: Optional[str], encryption_key: str) -> Optional[str]:
    """Decrypt a stored Fernet ciphertext string."""
    if ciphertext is None or ciphertext == "":
        return None
    fernet = Fernet(_normalize_fernet_key(encryption_key))
    try:
        return fernet.decrypt(ciphertext.encode("utf-8")).decode("utf-8")
    except InvalidToken as exc:
        raise CryptoConfigurationError(
            "Stored integration credential could not be decrypted with the current INTEGRATION_TOKEN_ENCRYPTION_KEY."
        ) from exc


def sign_payload(payload: dict[str, Any], secret: str) -> str:
    """Create a compact HMAC-SHA256 signed token (`<b64>.<sig>`)."""
    if not secret or len(secret) < 16:
        raise CryptoConfigurationError("AUTH_SESSION_SECRET must be set (at least 16 characters).")
    body = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    encoded = base64.urlsafe_b64encode(body).decode("ascii").rstrip("=")
    sig = hmac.new(secret.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{encoded}.{sig}"


def verify_signed_payload(token: str, secret: str) -> Optional[dict[str, Any]]:
    """Verify an HMAC-SHA256 signed token and return the decoded dict or None."""
    if not token or not secret or "." not in token:
        return None
    try:
        encoded, provided_sig = token.rsplit(".", 1)
        expected_sig = hmac.new(secret.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(provided_sig, expected_sig):
            return None
        padded = encoded + "=" * (-len(encoded) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def generate_pkce_pair() -> tuple[str, str]:
    """Generate RFC 7636 PKCE (code_verifier, code_challenge S256)."""
    verifier = secrets.token_urlsafe(64)[:96]
    challenge_bytes = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(challenge_bytes).decode("ascii").rstrip("=")
    return verifier, challenge


def redact_sensitive(text: Optional[str]) -> str:
    """Mask likely token or secret strings before logging or returning errors."""
    if not text:
        return ""
    value = str(text)
    for prefix in ("ya29.", "1//", "ghp_", "gho_", "xoxb-", "xoxp-", "sb_secret_", "AQ.", "AIza"):
        if prefix in value:
            idx = value.find(prefix)
            end = min(len(value), idx + len(prefix) + 6)
            return value[:idx] + prefix + "***REDACTED***" + ("..." if end < len(value) else "")
    return value
