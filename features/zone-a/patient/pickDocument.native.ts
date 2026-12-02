import * as DocumentPicker from "expo-document-picker";
import { ALLOWED, MAX_BYTES, toPickResult, type PickResult } from "./pickDocumentShared.js";

/**
 * Phones (iOS, Android): the patient picks their lab report with the system document picker.
 * Metro loads this file instead of pickDocument.ts on phones; the web and the clinic (Next.js) never see
 * expo-document-picker.
 */
export async function pickLabDocument(): Promise<PickResult> {
  const r = await DocumentPicker.getDocumentAsync({ type: [...ALLOWED], multiple: false, copyToCacheDirectory: true });
  if (r.canceled || !r.assets[0]) return { ok: false, reason: "canceled" };
  const a = r.assets[0];
  if ((a.size ?? 0) > MAX_BYTES) return { ok: false, reason: "too-large" };
  return toPickResult(await (await fetch(a.uri)).blob(), a.name, a.mimeType);
}
