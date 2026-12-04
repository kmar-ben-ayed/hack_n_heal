import type { ScannedLine, Schedule } from "../contracts.js";

/**
 * Task B8: turns the text read from a photographed prescription (OCR on our server) into drug lines.
 * Rules, so nothing is invented and no identity is kept:
 * - a drug line is a line with a dose ("5 mg", "200mg", "1 g", "100 UI"); the name is the text before it;
 * - the posology is the rest of that line and the next lines that read like posology, kept word for word;
 * - lines with a name, a phone number, an address or a date of birth are never kept;
 * - times come only from what is written: an hour ("8h", "20 h 30"), or matin / midi / soir / coucher, which are
 *   shown to the doctor as written next to the times; nothing else is guessed (no "x fois par jour" split);
 * - every value returned appears in the text. The doctor decides what enters the plan.
 */

const DOSE = /(\d+(?:[.,]\d+)?)\s?(mg|g|µg|mcg|ml|ui|u\.i\.?)(?!\p{L})/iu;
const POSOLOGY = /\b(matin|midi|soir|coucher|nuit|par jour|\/ ?j(?:our)?|fois|cp|comprim[ée]s?|g[ée]lules?|sachets?|ampoules?|gouttes?|bouff[ée]es?|pendant|jours?|semaines?|mois|avant|apr[èe]s|repas)\b/i;
const IDENTITY = /\b(dr|docteur|pr|professeur|m[ée]decin|t[ée]l|fax|gsm|adresse|rue|avenue|av\.|n[ée]e? le|cin|cnam|cnss|patient|mme|mlle|monsieur|madame|signature|cachet|cabinet|ordre|inscription)\b|\+?\d[\d .]{7,}\d/i;
const WORD_TIMES: [RegExp, string][] = [
  [/\bmatin\b/i, "08:00"],
  [/\bmidi\b/i, "12:00"],
  [/\bsoir\b/i, "20:00"],
  [/\bcoucher\b/i, "22:00"],
];

const clean = (s: string) => s.replace(/[|_~`«»“”]+/g, " ").replace(/\s+/g, " ").trim();

function drugName(before: string): string | null {
  const n = before.replace(/^[\s\d\-•*.)°:]+/, "").replace(/[\s,:;-]+$/, "").trim();
  return /^\p{L}[\p{L}\d +'./-]{2,59}$/u.test(n) && /\p{L}{3}/u.test(n) ? n : null;
}

/** Times written on the line: explicit hours first, else the words matin / midi / soir / coucher. */
export function readTimes(text: string): Schedule | null {
  const hours = [...text.matchAll(/(?<![\d,.])(\d{1,2})\s?h\s?(\d{2})?(?!\d)/gi)]
    .map(([, h, m]) => [Number(h), Number(m ?? 0)] as const)
    .filter(([h, m]) => h <= 23 && m <= 59)
    .map(([h, m]) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
  const times = hours.length ? hours : WORD_TIMES.filter(([re]) => re.test(text)).map(([, t]) => t);
  const unique = [...new Set(times)].sort();
  return unique.length && unique.length <= 6 ? { kind: "daily", times: unique } : null;
}

export function readPrescription(text: string): Omit<ScannedLine, "id">[] {
  const lines = text.split(/\r?\n/).map(clean).filter(Boolean);
  const out: Omit<ScannedLine, "id">[] = [];
  for (let i = 0; i < lines.length && out.length < 15; i++) {
    const line = lines[i]!;
    const dose = DOSE.exec(line);
    if (!dose || IDENTITY.test(line.slice(0, dose.index))) continue;
    const name = drugName(line.slice(0, dose.index));
    if (!name) continue;
    const posology = [line.slice(dose.index + dose[0].length).replace(/^[\s,:;.-]+/, "")];
    // Posology often sits on the next line(s): keep them while they read like posology and are not a new drug.
    for (let j = i + 1; j < lines.length && j <= i + 2; j++) {
      const next = lines[j]!;
      if (DOSE.test(next) || IDENTITY.test(next) || !POSOLOGY.test(next)) break;
      posology.push(next);
      i = j;
    }
    const scheduleText = posology.filter(Boolean).join(" ").slice(0, 160) || null;
    if (out.some((o) => o.name?.toLowerCase() === name.toLowerCase())) continue;
    // Name and dose exactly as read.
    out.push({ name, dose: dose[0].trim(), scheduleText, schedule: scheduleText ? readTimes(scheduleText) : null });
  }
  return out;
}
