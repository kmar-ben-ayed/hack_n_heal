import * as DocumentPicker from "expo-document-picker";
import { PHOTO_MAX_BYTES } from "../contracts.js";
import type { PhotoPick } from "./pickPhoto.js";

export type { PhotoPick } from "./pickPhoto.js";

/**
 * Phones (iOS, Android): the patient picks a JPEG photo with the system picker. Without an image library in the
 * app, a photo is not resized on the phone: one above the upload limit is refused with a clear message.
 */
export async function pickPhoto(): Promise<PhotoPick> {
  const r = await DocumentPicker.getDocumentAsync({ type: ["image/jpeg"], multiple: false, copyToCacheDirectory: true });
  if (r.canceled || !r.assets[0]) return { ok: false, reason: "canceled" };
  const a = r.assets[0];
  if ((a.size ?? 0) > PHOTO_MAX_BYTES) return { ok: false, reason: "too-large" };
  const blob = await (await fetch(a.uri)).blob();
  if (blob.size > PHOTO_MAX_BYTES) return { ok: false, reason: "too-large" };
  const dataBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.readAsDataURL(blob);
  });
  return { ok: true, mime: "image/jpeg", dataBase64 };
}
