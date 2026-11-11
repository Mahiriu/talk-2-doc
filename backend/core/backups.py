"""Encrypted backups of the database and uploaded files.

A backup is one file, ``talk2doc-<UTC time>.tar.gz.enc``: a tar.gz holding

  * ``database.dump`` - ``pg_dump --format=custom`` of the whole database
  * ``media/...``     - every uploaded file (IDs, licences, prescriptions, chat
                        attachments, scribe audio, profile pictures)
  * ``manifest.json`` - when it was made and what is inside

encrypted with a passphrase (BACKUP_ENCRYPTION_PASSPHRASE), so the place the
backups are kept (Backblaze B2) only ever holds unreadable data.

Encryption is AES-256-GCM in 1 MiB chunks (the "STREAM" construction): each
chunk is authenticated on its own, its position is part of the nonce and the
last chunk is marked, so a changed, reordered or cut-off file fails to
decrypt instead of restoring silently wrong data. The key comes from the
passphrase through scrypt with a random salt kept in the file header.

See DISASTER_RECOVERY.md for how to run a backup and a restore.
"""
import json
import os
import shutil
import struct
import subprocess
import tarfile
from datetime import datetime, timezone
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

MAGIC = b"T2DBAK1\n"
SALT_SIZE = 16
NONCE_PREFIX_SIZE = 7
HEADER_SIZE = len(MAGIC) + SALT_SIZE + NONCE_PREFIX_SIZE
CHUNK_SIZE = 1024 * 1024
TAG_SIZE = 16
MIN_PASSPHRASE_LENGTH = 20
# scrypt cost: about 64 MB of memory and a fraction of a second, once per file.
SCRYPT_N, SCRYPT_R, SCRYPT_P = 2**16, 8, 1

BACKUP_SUFFIX = ".tar.gz.enc"


class BackupError(Exception):
    """Something the person running the backup or restore has to fix."""


# --- encryption ---------------------------------------------------------------

def _derive_key(passphrase, salt):
    if not passphrase or len(passphrase) < MIN_PASSPHRASE_LENGTH:
        raise BackupError(
            f"BACKUP_ENCRYPTION_PASSPHRASE must be at least {MIN_PASSPHRASE_LENGTH} characters."
        )
    kdf = Scrypt(salt=salt, length=32, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P)
    return kdf.derive(passphrase.encode("utf-8"))


def _nonce(prefix, counter, last):
    return prefix + struct.pack(">I", counter) + (b"\x01" if last else b"\x00")


def encrypt_file(src_path, dst_path, passphrase):
    salt = os.urandom(SALT_SIZE)
    prefix = os.urandom(NONCE_PREFIX_SIZE)
    header = MAGIC + salt + prefix
    aes = AESGCM(_derive_key(passphrase, salt))
    with open(src_path, "rb") as src, open(dst_path, "wb") as dst:
        dst.write(header)
        counter = 0
        chunk = src.read(CHUNK_SIZE)
        while True:
            following = src.read(CHUNK_SIZE)
            last = not following
            dst.write(aes.encrypt(_nonce(prefix, counter, last), chunk, header))
            if last:
                break
            chunk = following
            counter += 1
            if counter >= 2**32:
                raise BackupError("Backup is too large to encrypt in one file.")


def decrypt_file(src_path, dst_path, passphrase):
    with open(src_path, "rb") as src, open(dst_path, "wb") as dst:
        header = src.read(HEADER_SIZE)
        if len(header) < HEADER_SIZE or not header.startswith(MAGIC):
            raise BackupError("This is not a Talk2Doc backup file (or it is damaged).")
        salt = header[len(MAGIC):len(MAGIC) + SALT_SIZE]
        prefix = header[len(MAGIC) + SALT_SIZE:]
        aes = AESGCM(_derive_key(passphrase, salt))
        counter = 0
        sealed = src.read(CHUNK_SIZE + TAG_SIZE)
        while True:
            following = src.read(CHUNK_SIZE + TAG_SIZE)
            last = not following
            try:
                dst.write(aes.decrypt(_nonce(prefix, counter, last), sealed, header))
            except InvalidTag:
                raise BackupError(
                    "Could not decrypt the backup: wrong passphrase, or the file is damaged or incomplete."
                ) from None
            if last:
                return
            sealed = following
            counter += 1


# --- postgres tools -----------------------------------------------------------

def pg_tool(name):
    """Path of pg_dump / pg_restore: from PG_BIN if set, else from PATH."""
    exe = name + (".exe" if os.name == "nt" else "")
    pg_bin = os.getenv("PG_BIN", "").strip()
    if pg_bin:
        path = Path(pg_bin) / exe
        if path.exists():
            return str(path)
        raise BackupError(f"{exe} was not found in PG_BIN ({pg_bin}).")
    found = shutil.which(name)
    if not found:
        raise BackupError(
            f"{name} was not found. Install the PostgreSQL command line tools "
            "(the same major version as the database or newer) or set PG_BIN to their bin folder."
        )
    return found


def pg_env(db):
    """Connection details for pg_dump/pg_restore as environment variables, so
    the password never shows up in the process list or in logs. ``db`` is a
    Django DATABASES entry."""
    if "postgresql" not in db.get("ENGINE", ""):
        raise BackupError("The database is not PostgreSQL (DATABASE_URL is empty or points to SQLite).")
    env = os.environ.copy()
    env.update({
        "PGHOST": str(db.get("HOST") or "localhost"),
        "PGPORT": str(db.get("PORT") or "5432"),
        "PGUSER": str(db.get("USER") or ""),
        "PGPASSWORD": str(db.get("PASSWORD") or ""),
        "PGDATABASE": str(db.get("NAME") or ""),
    })
    env.setdefault("PGSSLMODE", "prefer")
    return env


def _run(args, env):
    result = subprocess.run(args, env=env, capture_output=True, text=True)
    if result.returncode != 0:
        # pg_dump's own messages never contain the password (it comes from the
        # environment), so they are safe to show.
        raise BackupError(f"{Path(args[0]).name} failed:\n{result.stderr.strip()}")
    return result


# Only the app's own tables. Supabase's internal schemas (auth, storage,
# realtime, ...) are managed by Supabase, aren't used by this app, and can't
# be restored over another Supabase project's.
DUMP_SCHEMA = "public"


def dump_database(db, dst_path):
    env = pg_env(db)
    tool = pg_tool("pg_dump")
    _run([tool, "--format=custom", "--no-owner", "--no-privileges", f"--schema={DUMP_SCHEMA}",
          f"--file={dst_path}"], env)
    return _run([tool, "--version"], os.environ.copy()).stdout.strip()


def _without_schema_entries(listing):
    """A dump of one schema also creates (and with --clean drops) the schema
    itself; every database already has "public", so those entries are left
    out and only what's inside it is restored."""
    kept = []
    for line in listing.splitlines():
        parts = line.split(";", 1)[-1].split()
        # e.g. "4; 2615 2200 SCHEMA - public postgres" / "... COMMENT - SCHEMA public ..."
        if parts[2:5] == ["SCHEMA", "-", DUMP_SCHEMA] or parts[2:6] == ["COMMENT", "-", "SCHEMA", DUMP_SCHEMA]:
            continue
        kept.append(line)
    return "\n".join(kept) + "\n"


def restore_database(db, dump_path, clean=False):
    """All or nothing: on any error the target database is left as it was."""
    env = pg_env(db)
    tool = pg_tool("pg_restore")
    list_path = Path(dump_path).with_suffix(".list")
    list_path.write_text(_without_schema_entries(_run([tool, "--list", str(dump_path)], env).stdout), encoding="utf-8")
    args = [tool, "--no-owner", "--no-privileges", "--single-transaction", "--exit-on-error",
            f"--use-list={list_path}", f"--dbname={env['PGDATABASE']}"]
    if clean:
        args += ["--clean", "--if-exists"]
    _run(args + [str(dump_path)], env)


# --- uploaded files -----------------------------------------------------------

def list_storage_files(storage, prefix=""):
    """Every file name in a Django storage, walking its folders."""
    dirs, files = storage.listdir(prefix)
    for name in files:
        yield f"{prefix}/{name}" if prefix else name
    for name in dirs:
        yield from list_storage_files(storage, f"{prefix}/{name}" if prefix else name)


# --- the archive --------------------------------------------------------------

def backup_name(now=None):
    now = now or datetime.now(timezone.utc)
    return f"talk2doc-{now.strftime('%Y%m%dT%H%M%SZ')}{BACKUP_SUFFIX}"


def build_archive(archive_path, dump_path, storage, manifest):
    """Writes the tar.gz with the database dump and every stored file, and
    returns the number of files included."""
    count = 0
    with tarfile.open(archive_path, "w:gz") as tar:
        if dump_path:
            tar.add(dump_path, arcname="database.dump")
        if storage is not None:
            for name in list_storage_files(storage):
                with storage.open(name, "rb") as fh:
                    data_path = Path(archive_path).with_suffix(".part")
                    with open(data_path, "wb") as out:
                        shutil.copyfileobj(fh, out)
                tar.add(data_path, arcname=f"media/{name}")
                data_path.unlink()
                count += 1
        manifest = {**manifest, "media_files": count}
        manifest_path = Path(archive_path).with_suffix(".manifest")
        manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        tar.add(manifest_path, arcname="manifest.json")
        manifest_path.unlink()
    return count


def safe_extract(archive_path, dst_dir):
    """Unpacks a backup, refusing any entry that would land outside dst_dir."""
    with tarfile.open(archive_path, "r:gz") as tar:
        tar.extractall(dst_dir, filter="data")


# --- the backup bucket (Backblaze B2, or any S3-compatible store) -------------

def backup_bucket_client():
    import boto3
    from botocore.config import Config

    missing = [name for name in ("BACKUP_S3_ENDPOINT", "BACKUP_S3_ACCESS_KEY_ID",
                                 "BACKUP_S3_SECRET_ACCESS_KEY", "BACKUP_S3_BUCKET")
               if not os.getenv(name, "").strip()]
    if missing:
        raise BackupError("Missing settings for the backup bucket: " + ", ".join(missing))
    endpoint = os.environ["BACKUP_S3_ENDPOINT"].strip()
    if not endpoint.startswith("http"):
        endpoint = "https://" + endpoint
    client = boto3.client(
        "s3",
        endpoint_url=endpoint,
        region_name=os.getenv("BACKUP_S3_REGION", "").strip() or None,
        aws_access_key_id=os.environ["BACKUP_S3_ACCESS_KEY_ID"].strip(),
        aws_secret_access_key=os.environ["BACKUP_S3_SECRET_ACCESS_KEY"].strip(),
        config=Config(signature_version="s3v4"),
    )
    return client, os.environ["BACKUP_S3_BUCKET"].strip()


def backup_prefix():
    return os.getenv("BACKUP_S3_PREFIX", "talk2doc/").strip()


def latest_backup_key(client, bucket):
    newest = None
    for page in client.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=backup_prefix()):
        for item in page.get("Contents", []):
            if item["Key"].endswith(BACKUP_SUFFIX) and (newest is None or item["Key"] > newest):
                newest = item["Key"]
    if newest is None:
        raise BackupError("There are no backups in the bucket yet.")
    return newest
