/** Shared by the web (pickDocument.ts) and phone (pickDocument.native.ts) file pickers. */

export const ALLOWED = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export type LabDocumentMime = (typeof ALLOWED)[number];
/** Same limit as the server (labScan.ts). */
export const MAX_BYTES = 8 * 1024 * 1024;

export type PickResult = { ok: true; mime: LabDocumentMime; data: string } | { ok: false; reason: "canceled" | "unsupported" | "too-large" };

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

/** Checks type and size of the picked file, then reads it as base64. */
export async function toPickResult(blob: Blob, name: string, type?: string | null): Promise<PickResult> {
  const mime = (type && ALLOWED.includes(type as LabDocumentMime) ? type : byName(name)) as LabDocumentMime | undefined;
  if (!mime || !ALLOWED.includes(mime)) return { ok: false, reason: "unsupported" };
  if (blob.size > MAX_BYTES) return { ok: false, reason: "too-large" };
  return { ok: true, mime, data: await readAsBase64(blob) };
}
