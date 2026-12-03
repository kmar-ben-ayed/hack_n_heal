import { z } from "zod";

/**
 * Photo answers (e.g. a skin lesion the guide asks about): shared by the patient app and the server.
 * The phone compresses the picture first; the base64 body must stay under the API's 1 MB request limit.
 */
export const PHOTO_MIME = ["image/jpeg", "image/png", "image/webp"] as const;
export const PHOTO_MAX_BYTES = 600_000;
/**
 * A photo no sent questionnaire points to is deleted after this many days (the patient gave up, or chose another
 * photo). Long enough for a questionnaire waiting on the phone without network.
 */
export const PHOTO_UNSENT_DAYS = 7;

export const PhotoInput = z.object({
  mime: z.enum(PHOTO_MIME),
  dataBase64: z.string().min(16).max(Math.ceil(PHOTO_MAX_BYTES / 3) * 4 + 4).regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
export type PhotoInput = z.infer<typeof PhotoInput>;
export const PhotoParams = z.object({ photoId: z.string().uuid() });

/** What the server returns for a photo. */
export interface PhotoData {
  mime: (typeof PHOTO_MIME)[number];
  dataBase64: string;
}

/** The file's first bytes match the declared type (a renamed file is refused). */
export function looksLike(bytes: Uint8Array, mime: (typeof PHOTO_MIME)[number]): boolean {
  const at = (i: number, ...v: number[]) => v.every((b, k) => bytes[i + k] === b);
  if (mime === "image/jpeg") return at(0, 0xff, 0xd8, 0xff);
  if (mime === "image/png") return at(0, 0x89, 0x50, 0x4e, 0x47);
  return at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50);
}
