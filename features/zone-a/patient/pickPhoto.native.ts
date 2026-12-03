import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { PHOTO_MAX_BYTES } from "../photos.js";
import { PHOTO_STEPS, type PhotoPick, type PhotoSource } from "./pickPhotoShared.js";

export type { PhotoPick, PhotoSource } from "./pickPhotoShared.js";

/**
 * Phones (iOS, Android): the patient takes a photo with the camera or picks one from the gallery, then it is
 * resized and re-encoded as JPEG on the phone until it fits the upload limit (same steps as the web).
 */
export async function pickPhoto(source: PhotoSource): Promise<PhotoPick> {
  const perm = source === "camera" ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return { ok: false, reason: "denied" };
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1, allowsEditing: false, exif: false };
  const r = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const a = r.canceled ? undefined : r.assets[0];
  if (!a) return { ok: false, reason: "canceled" };
  const longest = Math.max(a.width, a.height) || 1;
  for (const { side, quality } of PHOTO_STEPS) {
    const resize = longest > side ? (a.width >= a.height ? { width: side } : { height: side }) : null;
    const out = await ImageManipulator.manipulateAsync(a.uri, resize ? [{ resize }] : [], { compress: quality, format: ImageManipulator.SaveFormat.JPEG, base64: true });
    if (out.base64 && Math.floor((out.base64.length * 3) / 4) <= PHOTO_MAX_BYTES) return { ok: true, mime: "image/jpeg", dataBase64: out.base64 };
  }
  return { ok: false, reason: "too-large" };
}
