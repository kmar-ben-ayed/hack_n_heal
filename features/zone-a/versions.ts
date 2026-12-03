import type { StaticTemplateId } from "./contracts.js";
import { TEMPLATES } from "./server/templates.js";

/** Current version of each questionnaire written in code, for the phone's draft cache (weekly ones: GET /questionnaires). templates.ts has no server-only imports. */
export const TEMPLATE_VERSIONS: Record<StaticTemplateId, number> = {
  "daily-checkin": TEMPLATES["daily-checkin"].version,
  "symptom-report": TEMPLATES["symptom-report"].version,
  "ra-weekly": TEMPLATES["ra-weekly"].version,
  "ra-haq": TEMPLATES["ra-haq"].version,
  "ra-flare": TEMPLATES["ra-flare"].version,
};
