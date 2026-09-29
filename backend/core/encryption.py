import os
import base64
from django.conf import settings
from cryptography.fernet import Fernet

DEFAULT_KEY = b"V-dKq2Z3eU_fQwV3Bf5b-9d4Z-9gNn8aL3f_J4jH6W0="

def get_fernet():
    # Load key from Django settings or environment variable
    key = None
    try:
        key = getattr(settings, 'ENCRYPTION_KEY', None)
    except Exception:
        pass
    if not key:
        key = os.getenv('ENCRYPTION_KEY', None)
    if not key:
        key = DEFAULT_KEY
    elif isinstance(key, str):
        key = key.strip().encode('utf-8')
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
    
    ciphertext = value[5:].encode('utf-8')
    f = get_fernet()
    try:
        return f.decrypt(ciphertext).decode('utf-8')
    except Exception:
        # Fallback to legacy default key in case data was encrypted prior to key rotation
        try:
            legacy_f = Fernet(DEFAULT_KEY)
            return legacy_f.decrypt(ciphertext).decode('utf-8')
        except Exception:
            # Fallback to returning raw if decryption fails
            return value

