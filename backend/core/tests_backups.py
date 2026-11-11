import io
import json
import os
import tarfile
import tempfile
from pathlib import Path
from unittest import mock

from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase

from core import backups

PASSPHRASE = "correct horse battery staple 42"


@mock.patch.object(backups, "SCRYPT_N", 2**10)  # keep the tests fast
class EncryptionTests(SimpleTestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())

    def _roundtrip(self, data):
        src, enc, out = self.tmp / "in", self.tmp / "enc", self.tmp / "out"
        src.write_bytes(data)
        backups.encrypt_file(src, enc, PASSPHRASE)
        backups.decrypt_file(enc, out, PASSPHRASE)
        return enc, out.read_bytes()

    def test_roundtrip_of_various_sizes(self):
        size = backups.CHUNK_SIZE
        for data in (b"", b"x", os.urandom(size), os.urandom(size + 1), os.urandom(3 * size - 7)):
            with self.subTest(length=len(data)):
                enc, result = self._roundtrip(data)
                self.assertEqual(result, data)
                if data:
                    self.assertNotIn(data[:64], enc.read_bytes())

    def test_wrong_passphrase_fails(self):
        enc, _ = self._roundtrip(b"patient data")
        with self.assertRaisesMessage(backups.BackupError, "wrong passphrase"):
            backups.decrypt_file(enc, self.tmp / "out2", PASSPHRASE + "!")

    def test_a_changed_byte_fails(self):
        enc, _ = self._roundtrip(os.urandom(2000))
        data = bytearray(enc.read_bytes())
        data[backups.HEADER_SIZE + 100] ^= 1
        enc.write_bytes(bytes(data))
        with self.assertRaises(backups.BackupError):
            backups.decrypt_file(enc, self.tmp / "out2", PASSPHRASE)

    def test_a_cut_off_file_fails(self):
        enc, _ = self._roundtrip(os.urandom(2 * backups.CHUNK_SIZE + 10))
        data = enc.read_bytes()
        # Exactly the first two whole chunks: every chunk left is valid on its
        # own, but the last one isn't marked as last.
        enc.write_bytes(data[:backups.HEADER_SIZE + 2 * (backups.CHUNK_SIZE + backups.TAG_SIZE)])
        with self.assertRaises(backups.BackupError):
            backups.decrypt_file(enc, self.tmp / "out2", PASSPHRASE)

    def test_not_a_backup_file(self):
        bogus = self.tmp / "bogus"
        bogus.write_bytes(b"hello")
        with self.assertRaisesMessage(backups.BackupError, "not a Talk2Doc backup"):
            backups.decrypt_file(bogus, self.tmp / "out", PASSPHRASE)

    def test_short_passphrase_is_refused(self):
        with self.assertRaisesMessage(backups.BackupError, "at least"):
            backups.encrypt_file(self.tmp / "x", self.tmp / "y", "short")


class ArchiveTests(SimpleTestCase):
    def test_archive_holds_dump_media_and_manifest(self):
        tmp = Path(tempfile.mkdtemp())
        storage = FileSystemStorage(location=tmp / "media")
        storage.save("patient_ids/front.jpg", ContentFile(b"front"))
        storage.save("chat_attachments/1/note.pdf", ContentFile(b"pdf"))
        storage.save("top.txt", ContentFile(b"top"))
        dump = tmp / "database.dump"
        dump.write_bytes(b"PGDMP")

        archive = tmp / "backup.tar.gz"
        count = backups.build_archive(archive, dump, storage, {"created_at": "now"})

        self.assertEqual(count, 3)
        with tarfile.open(archive) as tar:
            names = set(tar.getnames())
            manifest = json.load(tar.extractfile("manifest.json"))
        self.assertEqual(names, {"database.dump", "manifest.json", "media/top.txt",
                                 "media/patient_ids/front.jpg", "media/chat_attachments/1/note.pdf"})
        self.assertEqual(manifest["media_files"], 3)

        out = tmp / "out"
        backups.safe_extract(archive, out)
        self.assertEqual((out / "media/patient_ids/front.jpg").read_bytes(), b"front")

    def test_extract_refuses_paths_outside_the_folder(self):
        tmp = Path(tempfile.mkdtemp())
        archive = tmp / "evil.tar.gz"
        with tarfile.open(archive, "w:gz") as tar:
            info = tarfile.TarInfo("../escaped.txt")
            info.size = 3
            tar.addfile(info, io.BytesIO(b"bad"))
        with self.assertRaises(tarfile.TarError):
            backups.safe_extract(archive, tmp / "out")
        self.assertFalse((tmp / "escaped.txt").exists())


class CommandTests(SimpleTestCase):
    def test_backup_needs_a_destination(self):
        with self.assertRaisesMessage(CommandError, "--upload"):
            call_command("backup_database")

    @mock.patch.dict(os.environ, {"BACKUP_ENCRYPTION_PASSPHRASE": PASSPHRASE})
    def test_backup_refuses_sqlite(self):
        with self.assertRaisesMessage(CommandError, "not PostgreSQL"):
            call_command("backup_database", output=tempfile.mkdtemp())

    @mock.patch.dict(os.environ, {"BACKUP_ENCRYPTION_PASSPHRASE": ""})
    def test_backup_needs_the_passphrase(self):
        with self.assertRaisesMessage(CommandError, "BACKUP_ENCRYPTION_PASSPHRASE"):
            call_command("backup_database", output=tempfile.mkdtemp())

    @mock.patch.dict(os.environ, {"BACKUP_ENCRYPTION_PASSPHRASE": PASSPHRASE, "BACKUP_S3_BUCKET": ""})
    def test_upload_needs_the_bucket_settings(self):
        with self.assertRaisesMessage(CommandError, "BACKUP_S3_BUCKET"):
            call_command("backup_database", upload=True)

    @mock.patch.object(backups, "SCRYPT_N", 2**10)
    @mock.patch.dict(os.environ, {"BACKUP_ENCRYPTION_PASSPHRASE": PASSPHRASE})
    def test_extract_only_unpacks_a_backup_file(self):
        tmp = Path(tempfile.mkdtemp())
        dump = tmp / "database.dump"
        dump.write_bytes(b"PGDMP")
        backups.build_archive(tmp / "b.tar.gz", dump, None, {"created_at": "now"})
        backups.encrypt_file(tmp / "b.tar.gz", tmp / "b.enc", PASSPHRASE)

        call_command("restore_database", file=str(tmp / "b.enc"), extract_to=str(tmp / "x"), stdout=io.StringIO())

        self.assertEqual((tmp / "x/database.dump").read_bytes(), b"PGDMP")
