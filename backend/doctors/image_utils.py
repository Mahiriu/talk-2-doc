import io

from django.core.files.base import ContentFile
from ninja.errors import HttpError
from PIL import Image, ImageFilter, ImageOps, ImageStat

# License photos only — the formats the OCR model can read (no PDF, no HEIC).
# The browser already enforces this; this is the check a request that skips
# the frontend can't get around, since it opens the file instead of trusting
# its name or content type.
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_BYTES = 10 * 1024 * 1024
MIN_SIDE = 200    # shortest side in px; downloaded/scanned ID images are often ~350x220
MAX_SIDE = 1600   # longest side kept; matches the browser-side resize

# Starting values — tune these against real and dummy ID photos.
MIN_BRIGHTNESS = 40    # mean grey level, 0-255
MIN_SHARPNESS = 30.0   # variance of the edge map; blurry photos score low

FORMAT_ERROR = "Please upload a JPEG, PNG, or WEBP photo of your license."


def clean_license_image(upload, side):
    """Validates one license photo and returns it re-encoded as a JPEG with
    EXIF (including GPS location) removed. `side` is "front" or "back"."""
    if upload.size > MAX_BYTES:
        raise HttpError(400, f"The {side} photo must be 10 MB or smaller.")
    try:
        upload.seek(0)
        Image.open(upload).verify()
        upload.seek(0)
        img = Image.open(upload)
        img.load()
    except Exception:
        raise HttpError(400, FORMAT_ERROR)
    if img.format not in ALLOWED_FORMATS:
        raise HttpError(400, FORMAT_ERROR)

    img = ImageOps.exif_transpose(img).convert("RGB")
    if min(img.size) < MIN_SIDE:
        raise HttpError(400, f"The {side} photo is too small. Please take a closer photo of your license.")
    img.thumbnail((MAX_SIDE, MAX_SIDE))

    grey = img.convert("L")
    if ImageStat.Stat(grey).mean[0] < MIN_BRIGHTNESS:
        raise HttpError(400, f"The {side} photo is too dark. Please retake it in better light.")
    if ImageStat.Stat(grey.filter(ImageFilter.FIND_EDGES)).var[0] < MIN_SHARPNESS:
        raise HttpError(400, f"The {side} photo is blurry. Please hold steady and retake it.")

    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=85)
    return ContentFile(buf.getvalue(), name=f"license_{side}.jpg")
