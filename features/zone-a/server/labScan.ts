import { createRequire } from "node:module";
import { z } from "zod";
import { LAB_FIELDS, type LabField } from "../ra.js";
import type { LabScanResult, ScannedValue } from "../labScanTypes.js";
import type { Summarizer } from "./aiSummary.js";
import { InvalidJson, withTimeout } from "./engine.js";
import { LAB_DICTIONARY } from "./labDictionary.js";

export type { LabScanResult, ScannedValue } from "../labScanTypes.js";

/**
 * Reading a lab report the patient attaches (PDF or photo), to prefill the lab screen. The patient checks
 * every value before saving: nothing is recorded from a document without them.
 *
 * 1. Text: the PDF's text layer (unpdf) or OCR of the photo on OUR server (tesseract.js, French data
 *    bundled). The document itself is never sent anywhere and never stored.
 * 2. Retrieval: only the lines naming one of our 8 tests (dictionary in labDictionary.ts) are kept.
 *    Name, address, birth date, doctor and lab lines are dropped here.
 * 3. Reading: value and unit read by code from each line, converted to our units, checked against plausible
 *    ranges.
 * 4. Nemotron (optional): for tests found in the lines but not read by the code (OCR noise, odd layouts),
 *    the model receives ONLY those retrieved lines and the dictionary, and answers with the line it used;
 *    its value must appear in that line, and the code converts the unit.
 */

export const SCAN_MAX_BYTES = 8 * 1024 * 1024;
export const ScanInput = z.object({
  mime: z.enum(["application/pdf", "image/jpeg", "image/png", "image/webp"]),
  /** Base64 of the file (no data: prefix). */
  data: z.string().min(16).max(Math.ceil((SCAN_MAX_BYTES * 4) / 3) + 8),
});
export type ScanInput = z.infer<typeof ScanInput>;

/** The file must be what it claims to be (magic bytes). */
export function sniff(buf: Uint8Array, mime: ScanInput["mime"]): boolean {
  const start = (...b: number[]) => b.every((x, i) => buf[i] === x);
  if (mime === "application/pdf") return start(0x25, 0x50, 0x44, 0x46); // %PDF
  if (mime === "image/jpeg") return start(0xff, 0xd8, 0xff);
  if (mime === "image/png") return start(0x89, 0x50, 0x4e, 0x47);
  return start(0x52, 0x49, 0x46, 0x46) && buf[8] === 0x57 && buf[9] === 0x45; // RIFF....WE(BP)
}

// ------------------------------------------------------------------ 1. text

/** Text of a PDF, line by line (items grouped by their vertical position). Empty for a scanned PDF. */
export async function pdfText(buf: Uint8Array): Promise<string> {
  const { extractTextItems, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(buf);
  const { items } = await extractTextItems(pdf);
  const lines: string[] = [];
  for (const page of items) {
    const rows = new Map<number, { x: number; s: string }[]>();
    for (const it of page) {
      if (!it.str.trim()) continue;
      const key = [...rows.keys()].find((y) => Math.abs(y - it.y) <= Math.max(2, it.height * 0.4)) ?? it.y;
      rows.set(key, [...(rows.get(key) ?? []), { x: it.x, s: it.str }]);
    }
    for (const y of [...rows.keys()].sort((a, b) => b - a))
      lines.push(rows.get(y)!.sort((a, b) => a.x - b.x).map((r) => r.s).join(" ").replace(/\s+/g, " ").trim());
  }
  return lines.join("\n");
}

type OcrWorker = { recognize(image: Buffer): Promise<{ data: { text: string } }> };
let ocrWorker: Promise<OcrWorker> | null = null;
/** OCR in French, on our server. One worker, created on first use. */
export async function imageText(buf: Uint8Array): Promise<string> {
  if (!ocrWorker) {
    const require = createRequire(import.meta.url);
    const fra = require("@tesseract.js-data/fra") as { langPath: string; gzip: boolean };
    ocrWorker = import("tesseract.js").then(({ createWorker }) => createWorker("fra", 1, { langPath: fra.langPath, gzip: fra.gzip, cacheMethod: "none" }) as Promise<OcrWorker>);
    ocrWorker.catch(() => (ocrWorker = null));
  }
  const { data } = await (await ocrWorker).recognize(Buffer.from(buf));
  return data.text;
}

// ------------------------------------------------------------------ 2. retrieval

export const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[|\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ALIAS_RE = Object.fromEntries(
  (Object.keys(LAB_DICTIONARY) as LabField[]).map((f) => [
    f,
    new RegExp(`(?:^|[^a-z0-9])(${LAB_DICTIONARY[f].aliases.map(escape).sort((a, b) => b.length - a.length).join("|")})(?=$|[^a-z0-9])`),
  ]),
) as Record<LabField, RegExp>;

export interface RetrievedLine {
  field: LabField;
  /** The line as read (normalized), cut to 160 characters. */
  line: string;
  /** Where the test name ends in the line. */
  after: number;
}

/** The lines about our tests. Anything else in the document (identity, addresses...) is dropped here. */
export function retrieve(text: string): RetrievedLine[] {
  const out: RetrievedLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = normalize(raw).slice(0, 160);
    if (!/\d/.test(line)) continue;
    for (const f of Object.keys(LAB_DICTIONARY) as LabField[]) {
      const m = ALIAS_RE[f].exec(line);
      if (!m || LAB_DICTIONARY[f].exclude?.some((x) => line.includes(x))) continue;
      out.push({ field: f, line, after: m.index + m[0].length });
    }
  }
  return out;
}

// ------------------------------------------------------------------ 3. reading

/** "6 500" -> 6500, "12,5" -> 12.5, "1.250" -> 1250 (thousands), "4.5" -> 4.5. */
export function parseNumber(s: string): number | null {
  const t = s.trim();
  if (/^\d{1,3}(?:[ .\u202f\u00a0]\d{3})+$/.test(t)) return Number(t.replace(/[ .\u202f\u00a0]/g, ""));
  if (/^\d+(?:[.,]\d+)?$/.test(t)) return Number(t.replace(",", "."));
  return null;
}
const NUMBER = /(?<![a-z0-9.,])(\d{1,3}(?:[ \u202f\u00a0]\d{3})+(?![.,]\d)|\d+(?:[.,]\d+)?)/;

/** Converts a value to our unit, or null when the unit is unknown or the result implausible. */
export function toOurUnit(field: LabField, value: number, unit: string | null): number | null {
  const entry = LAB_DICTIONARY[field];
  const u = unit?.toLowerCase().replace(/\s+/g, "");
  let factor: number | undefined = u ? Object.entries(entry.units).find(([k]) => u.startsWith(k))?.[1] : undefined;
  if (factor === undefined) factor = entry.byMagnitude?.find((b) => value > b.above && (field !== "creatinine" || value < 40))?.factor ?? 1;
  const v = Math.round(value * factor * 100) / 100;
  return v >= 0 && v <= LAB_FIELDS[field].max ? v : null;
}

/** Value and unit right after the test name: "crp : 12,5 mg/l (< 5)" -> 12.5 mg/L. */
export function readLine(r: RetrievedLine): ScannedValue | null {
  // "VS 1re heure : 25 mm" : the hour is not the value. "Protéinurie des 24 h : 320 mg/24h" : nor is the 24.
  const rest = r.line
    .slice(r.after)
    .replace(/^[\s:.-]*(?:des|de|sur)?\s*24\s?h(?:eures)?\b/, " ")
    .replace(/\b(?:1|2)\s?(?:re|ere|eme|e)?\s?heure\b/g, " ")
    .replace(/\(.*?\)/g, " ");
  const m = NUMBER.exec(rest);
  if (!m) return null;
  const n = parseNumber(m[1]!);
  if (n === null) return null;
  const after = rest.slice(m.index + m[1]!.length);
  const unitMatch = /^\s*([a-zµ%/^*0-9.³]+(?:\/[a-zµ0-9.³]+)?)/.exec(after);
  const unit = unitMatch && /[a-zµ/]/.test(unitMatch[1]!) ? unitMatch[1]! : null;
  // A bare number right before another number ("8 11,9 g/dl"): a stray mark from the scan, or two columns run
  // together. Which one is the result cannot be told, so the line is not read: the patient types the value.
  if (!unit && /^\s*[-–]?\s*\d/.test(after)) return null;
  const value = toOurUnit(r.field, n, unit);
  return value === null ? null : { field: r.field, value, read: `${m[1]}${unit ? ` ${unit}` : ""}`, line: r.line, by: "rules" };
}

/** The date the blood was taken; never a birth date. Between one year ago and today. */
export function readSampleDate(text: string, today: string): string | null {
  const lines = text.split(/\r?\n/).map(normalize);
  const DATE = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/;
  const pick = (l: string) => {
    const m = DATE.exec(l);
    if (!m) return null;
    const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
    const iso = `${y}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
    const days = (Date.parse(today) - Date.parse(iso)) / 86_400_000;
    return Number.isFinite(days) && days >= 0 && days <= 366 ? iso : null;
  };
  const notBirth = (l: string) => !/\bne\(?e?\)? le\b|naissance|\bddn\b|\bage\b/.test(l);
  for (const l of lines) if (/prelev|preleve|collecte|date d.?examen/.test(l) && notBirth(l)) { const d = pick(l); if (d) return d; }
  for (const l of lines) if (notBirth(l) && !/edite|imprime|valide/.test(l)) { const d = pick(l); if (d) return d; }
  return null;
}

// ------------------------------------------------------------------ 4. model, on retrieved lines only

export const LAB_SCAN_SYSTEM = `Tu lis des lignes extraites d'un compte rendu d'analyses biologiques (texte issu d'une reconnaissance de caractères, avec des erreurs possibles).
Pour chaque analyse demandée, trouve sa valeur dans les lignes fournies.
Règles :
- Recopie la valeur exactement comme elle est écrite dans la ligne (mêmes chiffres), avec l'unité écrite à côté si elle existe.
- N'invente rien : si la valeur n'est pas lisible, n'ajoute pas l'analyse.
- Ne commente pas les valeurs.
Réponds UNIQUEMENT avec un objet JSON : {"values": [{"field": "crp", "value": "12,5", "unit": "mg/l", "line": 3}]}
"line" est le numéro de la ligne utilisée.`;

const ModelOutput = z.object({
  values: z.array(z.object({ field: z.string(), value: z.union([z.string(), z.number()]), unit: z.string().nullable().optional(), line: z.number().int() })).max(20),
});

/** Model values that pass the checks: known test, line given, value written in that line, plausible. */
export function checkModelValues(raw: unknown, lines: readonly RetrievedLine[], wanted: ReadonlySet<LabField>): ScannedValue[] {
  if (raw instanceof InvalidJson) return [];
  const parsed = ModelOutput.safeParse(raw);
  if (!parsed.success) return [];
  const out: ScannedValue[] = [];
  for (const v of parsed.data.values) {
    const field = v.field as LabField;
    const r = lines[v.line - 1];
    if (!wanted.has(field) || !r || r.field !== field) continue;
    const written = String(v.value).trim();
    const n = parseNumber(written);
    if (n === null || (!r.line.includes(written) && !r.line.includes(written.replace(".", ",")))) continue;
    const value = toOurUnit(field, n, v.unit ?? null);
    if (value !== null && !out.some((o) => o.field === field)) out.push({ field, value, read: `${written}${v.unit ? ` ${v.unit}` : ""}`, line: r.line, by: "ai" });
  }
  return out;
}

export interface ScanDeps {
  summarizer?: Summarizer;
  /** Overridable for tests. */
  pdfText?: (buf: Uint8Array) => Promise<string>;
  imageText?: (buf: Uint8Array) => Promise<string>;
  today: string;
  onRefused?: (reason: string) => void;
}

/** From the file to proposed values. The file stays in memory and is dropped after this call. */
export async function scanLabReport(deps: ScanDeps, input: ScanInput): Promise<LabScanResult> {
  const buf = new Uint8Array(Buffer.from(input.data, "base64"));
  if (buf.byteLength > SCAN_MAX_BYTES) return { status: "too-large", sampledOn: null, values: [], missing: [], model: null };
  if (!sniff(buf, input.mime)) return { status: "unreadable", sampledOn: null, values: [], missing: [], model: null };
  let text = "";
  try {
    text = input.mime === "application/pdf" ? await (deps.pdfText ?? pdfText)(buf) : await (deps.imageText ?? imageText)(buf);
  } catch (e) {
    deps.onRefused?.(`text extraction failed: ${e instanceof Error ? e.message : String(e)}`);
    return { status: "unreadable", sampledOn: null, values: [], missing: [], model: null };
  }
  if (text.replace(/\s/g, "").length < 20) return { status: input.mime === "application/pdf" ? "no-text" : "unreadable", sampledOn: null, values: [], missing: [], model: null };

  const lines = retrieve(text);
  const values: ScannedValue[] = [];
  for (const r of lines) {
    if (values.some((v) => v.field === r.field)) continue; // first line for a test wins (1st hour VS...)
    const v = readLine(r);
    if (v) values.push(v);
  }
  // Tests named in the document but not read by the code: ask the model, with these lines only.
  const unread = new Set(lines.map((l) => l.field).filter((f) => !values.some((v) => v.field === f)));
  let model: string | null = null;
  if (deps.summarizer && unread.size) {
    const asked = lines.filter((l) => unread.has(l.field)).slice(0, 30);
    const user = [
      `Analyses demandées : ${[...unread].map((f) => `${f} (${LAB_DICTIONARY[f].aliases.slice(0, 3).join(", ")} ; unités : ${Object.keys(LAB_DICTIONARY[f].units).join(", ")})`).join(" ; ")}`,
      "",
      "Lignes :",
      ...asked.map((l, i) => `${i + 1}. ${l.line}`),
    ].join("\n");
    try {
      const got = checkModelValues(await withTimeout(deps.summarizer.summarize(LAB_SCAN_SYSTEM, user), 20_000), asked, unread);
      if (got.length) model = deps.summarizer.model;
      values.push(...got);
    } catch (e) {
      deps.onRefused?.(`lab scan AI failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const order = Object.keys(LAB_FIELDS) as LabField[];
  values.sort((a, b) => order.indexOf(a.field) - order.indexOf(b.field));
  return {
    status: values.length ? "ok" : "nothing-found",
    sampledOn: readSampleDate(text, deps.today),
    values,
    missing: order.filter((f) => !values.some((v) => v.field === f)),
    model,
  };
}
