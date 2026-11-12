import logging

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

logger = logging.getLogger(__name__)

# Only for local development: settings.py uses it when DEBUG=True and no
# ENCRYPTION_KEY is set. This key is public - it's in the git history - so
# production must never use it: with DEBUG=False a missing key is an error.
DEV_KEY = b"V-dKq2Z3eU_fQwV3Bf5b-9d4Z-9gNn8aL3f_J4jH6W0="

PREFIX = "enc::"


def get_fernet():
    key = (getattr(settings, "ENCRYPTION_KEY", "") or "").strip()
    if not key:
        raise ImproperlyConfigured("ENCRYPTION_KEY must be set when DEBUG is False.")
    return Fernet(key.encode("utf-8"))


def encrypt_value(value: str) -> str:
    if not value:
        return value
    if str(value).startswith(PREFIX):
        return value
    encrypted = get_fernet().encrypt(str(value).encode("utf-8")).decode("utf-8")
    return f"{PREFIX}{encrypted}"


def decrypt_value(value: str) -> str:
    if not value or not str(value).startswith(PREFIX):
        return value
    try:
        return get_fernet().decrypt(value[len(PREFIX):].encode("utf-8")).decode("utf-8")
    except InvalidToken:
        # Returned as stored (not blanked) so a save from the form can't wipe
        # the value: encrypt_value leaves an "enc::" string untouched.
        logger.error("Could not decrypt a stored value: wrong ENCRYPTION_KEY or damaged data.")
        return value
