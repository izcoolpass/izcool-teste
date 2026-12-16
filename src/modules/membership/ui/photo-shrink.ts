import { PHOTO_ACCEPT } from "../domain/photo";

/**
 * Browser-side downsizing before upload. A phone photo can pass the platform's request limit
 * (~4.5 MB on Vercel), so it is redrawn at most 1600 px on the long side as JPEG. UX only: the
 * server still sniffs the bytes and re-encodes everything (V16). Any failure sends the original.
 */
const LONG_SIDE = 1600;
const SERVER_TYPES: readonly string[] = PHOTO_ACCEPT;

export async function shrinkPhoto(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    // A type the server refuses (an iPhone HEIC) always goes as the JPEG, even when that is bigger.
    return blob && (blob.size < file.size || !SERVER_TYPES.includes(file.type)) ? blob : file;
  } catch {
    return file;
  }
}
