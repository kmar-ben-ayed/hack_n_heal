import type * as DocumentPicker from "expo-document-picker";

const ALLOWED = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export type LabDocumentMime = (typeof ALLOWED)[number];
/** Same limit as the server (labScan.ts). */
const MAX_BYTES = 8 * 1024 * 1024;

const byName = (name: string): string | undefined =>
  ({ pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" } as Record<string, string>)[name.split(".").pop()?.toLowerCase() ?? ""];

function readAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.readAsDataURL(blob);
  });
}

/**
 * The patient picks their lab report: a PDF or a photo (JPEG, PNG, WebP). Web and phones.
 * expo-document-picker is loaded on first use only (like AsyncStorage, see storage.ts).
 */
export async function pickLabDocument(): Promise<
  { ok: true; mime: LabDocumentMime; data: string } | { ok: false; reason: "canceled" | "unsupported" | "too-large" }
> {
  const picker = require("expo-document-picker") as typeof DocumentPicker;
  const r = await picker.getDocumentAsync({ type: [...ALLOWED], multiple: false, copyToCacheDirectory: true });
  if (r.canceled || !r.assets[0]) return { ok: false, reason: "canceled" };
  const a = r.assets[0];
  const mime = (a.mimeType && ALLOWED.includes(a.mimeType as LabDocumentMime) ? a.mimeType : byName(a.name)) as LabDocumentMime | undefined;
  if (!mime || !ALLOWED.includes(mime)) return { ok: false, reason: "unsupported" };
  if ((a.size ?? 0) > MAX_BYTES) return { ok: false, reason: "too-large" };
  const blob = a.file ?? (await (await fetch(a.uri)).blob());
  if (blob.size > MAX_BYTES) return { ok: false, reason: "too-large" };
  return { ok: true, mime, data: await readAsBase64(blob) };
}
