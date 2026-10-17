// License photos only: the three formats the backend and the OCR model
// accept. No PDF, no HEIC.
export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const IMAGE_ACCEPT = ALLOWED_IMAGE_TYPES.join(",");
const MAX_BYTES = 10 * 1024 * 1024;
const MIN_SIDE = 200; // matches MIN_SIDE in backend doctors/image_utils.py

export function validateImageFile(file) {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return "Only JPEG, PNG, or WEBP photos are allowed.";
  }
  if (file.size > MAX_BYTES) return "Image must be 10 MB or smaller.";
  return "";
}

const UNREADABLE = "We couldn't process this photo. Please try another one.";

// Redraws the photo at most maxSide px on its long edge as a JPEG: smaller
// uploads, a cheaper scan, and the phone's rotation applied so the card
// isn't sideways. 1600 matches the backend's MAX_SIDE (doctors/image_utils.py).
export async function compressImage(file, maxSide = 1600, quality = 0.85) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    // A file named .jpg that isn't really an image, or one the browser can't decode.
    throw new Error(UNREADABLE);
  }
  // Too small for the backend (or the OCR) to read: say so before uploading.
  if (Math.min(bitmap.width, bitmap.height) < MIN_SIDE) {
    bitmap.close();
    throw new Error("This photo is too small to read. Please use a larger or closer photo of your license.");
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; // transparent PNG areas would otherwise turn black
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) throw new Error(UNREADABLE);
  const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
  return new File([blob], name, { type: "image/jpeg" });
}

// Validate + compress in one step; throws an Error with a user-facing message.
export async function prepareLicenseImage(file) {
  const error = validateImageFile(file);
  if (error) throw new Error(error);
  return compressImage(file);
}
