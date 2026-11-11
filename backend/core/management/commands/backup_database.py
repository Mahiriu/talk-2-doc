"""Makes an encrypted backup of the database and every uploaded file.

    python manage.py backup_database --upload           # to the backup bucket (what the daily job runs)
    python manage.py backup_database --output C:\\Backups # to a local folder
    python manage.py backup_database --no-media ...     # database only

Needs DATABASE_URL (PostgreSQL), BACKUP_ENCRYPTION_PASSPHRASE, pg_dump on PATH
or in PG_BIN and, for --upload, the BACKUP_S3_* settings. See core/backups.py
and DISASTER_RECOVERY.md.
"""
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from django.conf import settings
from django.core.files.storage import default_storage
from django.core.management.base import BaseCommand, CommandError

from core import backups


class Command(BaseCommand):
    help = "Encrypted backup of the database and uploaded files, to the backup bucket or a local folder."

    def add_arguments(self, parser):
        parser.add_argument("--upload", action="store_true", help="Upload to the backup bucket (BACKUP_S3_*).")
        parser.add_argument("--output", help="Also/instead save the encrypted backup in this folder.")
        parser.add_argument("--no-media", action="store_true", help="Leave out the uploaded files.")

    def handle(self, *args, upload, output, no_media, **options):
        if not upload and not output:
            raise CommandError("Say where the backup goes: --upload, --output <folder>, or both.")
        passphrase = os.getenv("BACKUP_ENCRYPTION_PASSPHRASE", "")
        try:
            # Checked before the slow part, so a missing setting fails at once.
            backups._derive_key(passphrase, b"\0" * backups.SALT_SIZE)
            client, bucket = backups.backup_bucket_client() if upload else (None, None)
            started = datetime.now(timezone.utc)
            name = backups.backup_name(started)

            with tempfile.TemporaryDirectory(prefix="t2d-backup-") as tmp:
                tmp = Path(tmp)
                dump_path = tmp / "database.dump"
                self.stdout.write("Dumping the database...")
                pg_dump_version = backups.dump_database(settings.DATABASES["default"], dump_path)

                self.stdout.write("Packing the database" + ("" if no_media else " and uploaded files") + "...")
                archive = tmp / "backup.tar.gz"
                media_count = backups.build_archive(
                    archive, dump_path, None if no_media else default_storage,
                    {"created_at": started.isoformat(), "pg_dump": pg_dump_version,
                     "database_size_bytes": dump_path.stat().st_size, "includes_media": not no_media},
                )
                dump_path.unlink()

                self.stdout.write("Encrypting...")
                encrypted = tmp / name
                backups.encrypt_file(archive, encrypted, passphrase)
                archive.unlink()
                size = encrypted.stat().st_size

                if output:
                    folder = Path(output)
                    folder.mkdir(parents=True, exist_ok=True)
                    destination = folder / name
                    destination.write_bytes(encrypted.read_bytes())
                    self.stdout.write(f"Saved {destination}")
                if upload:
                    key = backups.backup_prefix() + name
                    self.stdout.write("Uploading...")
                    client.upload_file(str(encrypted), bucket, key)
                    self.stdout.write(f"Uploaded {key}")
        except backups.BackupError as exc:
            raise CommandError(str(exc)) from None

        media_note = "no uploaded files" if no_media else f"{media_count} uploaded files"
        self.stdout.write(self.style.SUCCESS(f"Backup complete: {name} ({size / 1_000_000:.1f} MB, database + {media_note})."))
