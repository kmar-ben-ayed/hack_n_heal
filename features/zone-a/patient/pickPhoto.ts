import { PHOTO_MAX_BYTES } from "../photos.js";
import { PHOTO_STEPS, type PhotoPick, type PhotoSource } from "./pickPhotoShared.js";

export type { PhotoPick, PhotoSource } from "./pickPhotoShared.js";

const bytesOf = (b64: string) => Math.floor((b64.length * 3) / 4);

/**
 * Web: the patient takes or picks a photo with the browser's file input (camera on phones), then it is
 * resized and re-encoded as JPEG on the device so that it fits the upload limit. Phones: pickPhoto.native.ts.
 */
export function pickPhoto(source: PhotoSource): Promise<PhotoPick> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    if (source === "camera") input.setAttribute("capture", "environment");
    let done = false;
    const finish = (r: PhotoPick | Promise<PhotoPick>) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(r);
    };
    input.onchange = () => {
      const f = input.files?.[0];
      finish(f ? compress(f) : { ok: false, reason: "canceled" });
    };
    input.addEventListener("cancel", () => finish({ ok: false, reason: "canceled" }));
    input.style.display = "none";
    document.body.appendChild(input);
    input.click();
  });
}

async function compress(file: Blob): Promise<PhotoPick> {
  if (!file.type.startsWith("image/")) return { ok: false, reason: "unsupported" };
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("image"));
      i.src = url;
    });
    for (const { side, quality } of PHOTO_STEPS) {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      const b64 = canvas.toDataURL("image/jpeg", quality).replace(/^data:[^,]*,/, "");
      if (bytesOf(b64) <= PHOTO_MAX_BYTES) return { ok: true, mime: "image/jpeg", dataBase64: b64 };
    }
    return { ok: false, reason: "too-large" };
  } catch {
    return { ok: false, reason: "unsupported" };
  } finally {
    URL.revokeObjectURL(url);
  }
}
