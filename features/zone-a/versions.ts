import type { TemplateId } from "./contracts.js";
import { TEMPLATES } from "./server/templates.js";

/** Current version of each questionnaire, for the phone's draft cache. templates.ts has no server-only imports. */
export const TEMPLATE_VERSIONS: Record<TemplateId, number> = {
  "daily-checkin": TEMPLATES["daily-checkin"].version,
  "symptom-report": TEMPLATES["symptom-report"].version,
  "ra-weekly": TEMPLATES["ra-weekly"].version,
  "ra-haq": TEMPLATES["ra-haq"].version,
  "ra-flare": TEMPLATES["ra-flare"].version,
};
