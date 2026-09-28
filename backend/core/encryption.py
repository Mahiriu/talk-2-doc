import base64
from django.conf import settings
from cryptography.fernet import Fernet

def get_fernet():
    # Use a default 32-byte url-safe base64 key if one isn't in settings
    key = getattr(settings, 'ENCRYPTION_KEY', None)
    if not key:
        key = b"V-dKq2Z3eU_fQwV3Bf5b-9d4Z-9gNn8aL3f_J4jH6W0="
    return Fernet(key)

def encrypt_value(value: str) -> str:
    if not value:
        return value
    if str(value).startswith("enc::"):
        return value
    f = get_fernet()
    encrypted = f.encrypt(str(value).encode('utf-8')).decode('utf-8')
    return f"enc::{encrypted}"

def decrypt_value(value: str) -> str:
    if not value or not str(value).startswith("enc::"):
        return value
    f = get_fernet()
    try:
        decrypted = f.decrypt(value[5:].encode('utf-8')).decode('utf-8')
        return decrypted
    except Exception:
        # Fallback to returning raw if decryption fails (e.g. key mismatch)
        return value
