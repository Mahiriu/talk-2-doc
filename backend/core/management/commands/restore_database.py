"""Restores a backup made by backup_database.

    # newest backup in the bucket, into the database in DATABASE_URL:
    python manage.py restore_database --latest
    # a file you downloaded:
    python manage.py restore_database --file C:\\Backups\\talk2doc-20261111T190000Z.tar.gz.enc
    # only unpack it (database.dump + media/) to look at, nothing restored:
    python manage.py restore_database --file ... --extract-to C:\\Restore

It restores into the database DATABASE_URL points to - normally a NEW, empty
database (a fresh Supabase project). Restoring over a database that already
has tables needs --clean, which deletes what is there first. Uploaded files
are copied back into the configured storage only with --media; files that
already exist there are kept. It asks for confirmation unless --yes is given.
See DISASTER_RECOVERY.md.
"""
import os
import tempfile
from pathlib import Path

from django.conf import settings
from django.core.files import File
from django.core.files.storage import default_storage
from django.core.management.base import BaseCommand, CommandError

from core import backups


class Command(BaseCommand):
    help = "Restore an encrypted backup (from the backup bucket or a file) into the configured database."

    def add_arguments(self, parser):
        source = parser.add_mutually_exclusive_group(required=True)
        source.add_argument("--file", help="A backup file on this computer.")
        source.add_argument("--key", help="A backup's name in the bucket, e.g. talk2doc/talk2doc-20261111T190000Z.tar.gz.enc")
        source.add_argument("--latest", action="store_true", help="The newest backup in the bucket.")
        parser.add_argument("--extract-to", help="Only decrypt and unpack into this folder; restore nothing.")
        parser.add_argument("--clean", action="store_true", help="Drop the existing tables first (overwrites the database!).")
        parser.add_argument("--media", action="store_true", help="Also copy the uploaded files back into storage.")
        parser.add_argument("--yes", action="store_true", help="Don't ask for confirmation.")

    def handle(self, *args, file, key, latest, extract_to, clean, media, yes, **options):
        passphrase = os.getenv("BACKUP_ENCRYPTION_PASSPHRASE", "")
        db = settings.DATABASES["default"]
        try:
            backups._derive_key(passphrase, b"\0" * backups.SALT_SIZE)
            if not extract_to:
                backups.pg_env(db)  # fails early if DATABASE_URL isn't PostgreSQL
                self._confirm(db, clean, media, yes)

            with tempfile.TemporaryDirectory(prefix="t2d-restore-") as tmp:
                tmp = Path(tmp)
                if file:
                    encrypted = Path(file)
                    if not encrypted.exists():
                        raise backups.BackupError(f"{encrypted} does not exist.")
                else:
                    client, bucket = backups.backup_bucket_client()
                    key = key or backups.latest_backup_key(client, bucket)
                    encrypted = tmp / Path(key).name
                    self.stdout.write(f"Downloading {key}...")
                    client.download_file(bucket, key, str(encrypted))

                self.stdout.write("Decrypting...")
                archive = tmp / "backup.tar.gz"
                backups.decrypt_file(encrypted, archive, passphrase)
                unpacked = Path(extract_to) if extract_to else tmp / "unpacked"
                unpacked.mkdir(parents=True, exist_ok=True)
                backups.safe_extract(archive, unpacked)
                archive.unlink()

                manifest = unpacked / "manifest.json"
                if manifest.exists():
                    self.stdout.write("Backup details: " + manifest.read_text(encoding="utf-8"))
                if extract_to:
                    self.stdout.write(self.style.SUCCESS(f"Unpacked into {unpacked}. Nothing was restored."))
                    return

                dump = unpacked / "database.dump"
                if not dump.exists():
                    raise backups.BackupError("This backup has no database.dump.")
                self.stdout.write("Restoring the database...")
                backups.restore_database(db, dump, clean=clean)

                restored = skipped = 0
                media_dir = unpacked / "media"
                if media and media_dir.exists():
                    self.stdout.write("Copying uploaded files back...")
                    for path in sorted(p for p in media_dir.rglob("*") if p.is_file()):
                        name = path.relative_to(media_dir).as_posix()
                        if default_storage.exists(name):
                            skipped += 1
                            continue
                        with open(path, "rb") as fh:
                            saved = default_storage.save(name, File(fh))
                        if saved != name:
                            raise backups.BackupError(f"Storage saved {name} as {saved}; the links in the database would break.")
                        restored += 1
        except backups.BackupError as exc:
            raise CommandError(str(exc)) from None

        note = f" {restored} uploaded files restored, {skipped} already there." if media else ""
        self.stdout.write(self.style.SUCCESS("Restore complete." + note))

    def _confirm(self, db, clean, media, yes):
        target = f"{db.get('NAME')} on {db.get('HOST') or 'localhost'}"
        lines = [f"This restores the backup into the database {target}."]
        if clean:
            lines.append("--clean: EVERY EXISTING TABLE IN IT WILL BE DELETED FIRST.")
        if media:
            lines.append("--media: uploaded files are copied into the configured storage.")
        self.stdout.write(self.style.WARNING("\n".join(lines)))
        if yes:
            return
        if input("Type RESTORE to continue: ").strip() != "RESTORE":
            raise CommandError("Cancelled; nothing was changed.")
