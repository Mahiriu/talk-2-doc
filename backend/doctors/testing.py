import io

from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image, ImageDraw


def license_photo(name="front.jpg", size=(1000, 630)):
    """A real JPEG with enough contrast to pass clean_license_image()."""
    img = Image.new("RGB", size, "white")
    draw = ImageDraw.Draw(img)
    for y in range(60, size[1] - 60, 70):
        draw.rectangle([60, y, size[0] - 60, y + 25], fill="black")
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return SimpleUploadedFile(name, buf.getvalue(), content_type="image/jpeg")
