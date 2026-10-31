"""Checks a prescription a doctor uploads as a picture or a document."""
import mimetypes

from ninja.errors import HttpError
from PIL import Image

MAX_PRESCRIPTION_FILE_BYTES = 15 * 1024 * 1024

# Extension -> what the file has to start with. Pictures are opened instead.
_DOCUMENT_SIGNATURES = {
    ".pdf": b"%PDF-",
    ".doc": b"\xd0\xcf\x11\xe0",
    ".docx": b"PK\x03\x04",
}
_PICTURES = {".jpg", ".jpeg", ".png", ".webp"}
_TYPES = {
    ".webp": "image/webp",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


def checked_file_type(upload):
    """The upload's type, or a plain reason it can't be used."""
    name = (upload.name or "").strip()
    ext = ("." + name.rsplit(".", 1)[-1].lower()) if "." in name else ""
    if ext not in _PICTURES and ext not in _DOCUMENT_SIGNATURES:
        raise HttpError(400, "Upload a picture (JPG, PNG or WebP), a PDF or a Word document.")
    if upload.size == 0:
        raise HttpError(400, "This file is empty.")
    if upload.size > MAX_PRESCRIPTION_FILE_BYTES:
        raise HttpError(400, "Files can be up to 15 MB.")

    upload.seek(0)
    try:
        if ext in _PICTURES:
            # A real picture, not something renamed to .jpg.
            try:
                Image.open(upload).verify()
            except Exception:
                raise HttpError(400, "This picture couldn't be opened. Please upload another one.")
        elif not upload.read(8).startswith(_DOCUMENT_SIGNATURES[ext]):
            raise HttpError(400, "This file couldn't be opened. Please upload another one.")
    finally:
        upload.seek(0)
    return _TYPES.get(ext) or mimetypes.guess_type(name)[0] or "application/octet-stream"
