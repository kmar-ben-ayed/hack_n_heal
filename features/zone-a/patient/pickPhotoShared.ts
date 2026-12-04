/** Shared by the web (pickPhoto.ts) and phone (pickPhoto.native.ts) photo pickers. */

export type PhotoSource = "camera" | "library";
export type PhotoPick = { ok: true; mime: "image/jpeg"; dataBase64: string } | { ok: false; reason: "canceled" | "unsupported" | "too-large" | "denied" };

/** Longest side and JPEG quality tried in turn until the photo fits under PHOTO_MAX_BYTES. */
export const PHOTO_STEPS = [
  { side: 1600, quality: 0.8 },
  { side: 1280, quality: 0.7 },
  { side: 1024, quality: 0.6 },
  { side: 800, quality: 0.5 },
] as const;
