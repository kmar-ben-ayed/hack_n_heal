import { ALLOWED, toPickResult, type PickResult } from "./pickDocumentShared.js";

export type { LabDocumentMime, PickResult } from "./pickDocumentShared.js";

/**
 * Web: the patient picks their lab report (PDF or photo) with the browser's file input. On phones, Metro
 * loads pickDocument.native.ts instead (expo-document-picker), which Next.js must never compile.
 */
export function pickLabDocument(): Promise<PickResult> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ALLOWED.join(",");
    let done = false;
    const finish = (r: PickResult | Promise<PickResult>) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(r);
    };
    input.onchange = () => {
      const f = input.files?.[0];
      finish(f ? toPickResult(f, f.name, f.type) : { ok: false, reason: "canceled" });
    };
    input.addEventListener("cancel", () => finish({ ok: false, reason: "canceled" }));
    input.style.display = "none";
    document.body.appendChild(input);
    input.click();
  });
}
