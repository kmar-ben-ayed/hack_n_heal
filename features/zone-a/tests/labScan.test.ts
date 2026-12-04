import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Summarizer } from "../server/aiSummary.js";
import { checkModelValues, imageText, parseNumber, pdfText, readLine, readSampleDate, retrieve, scanLabReport, sniff, toOurUnit } from "../server/labScan.js";

const pdf = readFileSync(new URL("./fixtures/bilan-fictif.pdf", import.meta.url));
const b64 = (b: Uint8Array | string) => Buffer.from(b).toString("base64");
const today = "2026-12-02";

describe("reading a lab report", () => {
  it("numbers and units as labs write them", () => {
    expect(parseNumber("6 500")).toBe(6500);
    expect(parseNumber("12,5")).toBe(12.5);
    expect(parseNumber("210 000")).toBe(210000);
    expect(toOurUnit("gb", 6500, "/mm3")).toBe(6.5);
    expect(toOurUnit("gb", 6500, null)).toBe(6.5);
    expect(toOurUnit("hb", 128, "g/l")).toBe(12.8);
    expect(toOurUnit("creatinine", 9.5, "mg/l")).toBe(83.98);
    expect(toOurUnit("creatinine", 84, "µmol/l")).toBe(84);
    expect(toOurUnit("crp", 900, "mg/l")).toBeNull(); // implausible
  });

  it("keeps only the lines about our tests: no identity, no clearance", () => {
    const lines = retrieve("Patient : Salma Ben Ali\nNée le 12/03/1980\nCRP 12,5 mg/l (< 5)\nClairance de la créatinine 95 ml/min\nTGP (ALAT) 52 UI/L");
    expect(lines.map((l) => l.field)).toEqual(["crp", "alat"]);
    expect(JSON.stringify(lines)).not.toMatch(/salma|1980/i);
    expect(readLine(lines[0]!)).toMatchObject({ field: "crp", value: 12.5 });
  });

  it("the VS hour is not the value; the sample date is never the birth date", () => {
    expect(readLine(retrieve("VS 1ère heure : 32 mm")[0]!)).toMatchObject({ value: 32 });
    expect(readSampleDate("Née le 12/03/1980\nPrélevé le 28/11/2026", today)).toBe("2026-11-28");
    expect(readSampleDate("Né le 01/12/2026", today)).toBeNull();
  });

  it("reads a text PDF end to end, with the units converted", async () => {
    expect(sniff(new Uint8Array(pdf), "application/pdf")).toBe(true);
    expect(await pdfText(new Uint8Array(pdf))).toMatch(/Leucocytes 3 400 \/mm3/);
    const r = await scanLabReport({ today }, { mime: "application/pdf", data: b64(pdf) });
    expect(r.status).toBe("ok");
    expect(r.sampledOn).toBe("2026-11-28");
    expect(Object.fromEntries(r.values.map((v) => [v.field, v.value]))).toEqual({ crp: 18.4, vs: 32, gb: 3.4, hb: 12.8, plaquettes: 210, asat: 28, alat: 52, creatinine: 83.98 });
    expect(r.values.every((v) => v.by === "rules")).toBe(true);
    // The fictitious report has no proteinuria (lupus guide): listed as not found, never guessed.
    expect(r.missing).toEqual(["proteinurie"]);
  });

  it("refuses a file that is not what it claims; asks for a photo when a PDF has no text", async () => {
    expect((await scanLabReport({ today }, { mime: "image/png", data: b64(pdf) })).status).toBe("unreadable");
    expect((await scanLabReport({ today, pdfText: async () => "" }, { mime: "application/pdf", data: b64(pdf) })).status).toBe("no-text");
  });

  it("photos go through OCR on our server (here a stub)", async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const r = await scanLabReport({ today, imageText: async () => "Hémoglobine ...... 11,2 g/dl\nPlaquettes 140 G/L" }, { mime: "image/jpeg", data: b64(jpeg) });
    expect(r.values.map((v) => [v.field, v.value])).toEqual([
      ["hb", 11.2],
      ["plaquettes", 140],
    ]);
  });
});

describe("realistic scans, read by the real OCR (fictitious reports, tests/fixtures)", () => {
  const scanOf = async (file: string) => {
    const buf = readFileSync(new URL(`./fixtures/${file}`, import.meta.url));
    return scanLabReport({ today: "2026-12-04", imageText }, { mime: "image/jpeg", data: buf.toString("base64") });
  };
  const values = (r: Awaited<ReturnType<typeof scanOf>>) => Object.fromEntries(r.values.map((v) => [v.field, v.value]));

  it("an office scan (tilted, blurred, specks): the results column, never the previous results or the birth date", async () => {
    const r = await scanOf("bilan-scan-fictif.jpg");
    expect(r.sampledOn).toBe("2026-11-25");
    // Antériorité column (5 100, 201 000, 4,1...) is never taken; clearance and HbA1c are other tests.
    expect(values(r)).toEqual({ crp: 9.6, vs: 38, gb: 4.2, plaquettes: 186, asat: 31, alat: 44, creatinine: 68.95 });
    // The OCR put a stray "8" before 11,9 on the haemoglobin line: not read rather than read wrong.
    expect(r.missing).toEqual(["hb", "proteinurie"]);
  }, 60_000);

  it("a phone photo (shadow, tilt, other units): units converted, 24 h is not a value, the 2nd-hour VS is not the VS", async () => {
    const r = await scanOf("bilan-photo-fictif.jpg");
    expect(r.sampledOn).toBe("2026-11-20");
    expect(values(r)).toEqual({ crp: 21, gb: 7.3, hb: 12.8, plaquettes: 254, creatinine: 76, proteinurie: 0.32 });
    expect(r.missing).toEqual(["vs", "asat", "alat"]);
  }, 60_000);

  it("the same two traps without OCR", () => {
    expect(readLine(retrieve("Protéinurie des 24 h 320 mg/24h")[0]!)).toMatchObject({ field: "proteinurie", value: 0.32 });
    expect(readLine(retrieve("Hémoglobine 8 11,9 g/dl 12-16")[0]!)).toBeNull();
    expect(readLine(retrieve("Leucocytes 4 200 5 100")[0]!)).toBeNull();
  });
});

describe("the AI only sees retrieved lines, and its values are checked", () => {
  it("sends no identity, keeps values written in the line, drops invented ones", async () => {
    const prompts: string[] = [];
    const spy: Summarizer = {
      model: "spy",
      summarize: async (_s, u) => (prompts.push(u), { values: [{ field: "crp", value: "17,1", unit: "mg/l", line: 1 }, { field: "alat", value: "99", unit: "UI/L", line: 2 }] }),
    };
    const text = "Patient : Karim Trabelsi, tel 98 765 432\nC R P: l7,1 -> 17,1 mg/l\nTGP (ALAT) : voir page 2 ; 52 UI/L";
    // "C R P" is not read by the rules: OCR noise; the model gets the line.
    const r = await scanLabReport({ today, summarizer: spy, imageText: async () => text.replace("C R P", "CRP ~") }, { mime: "image/jpeg", data: b64(new Uint8Array([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])) });
    expect(prompts.join()).not.toMatch(/Trabelsi|98 765 432|Karim/);
    expect(r.values.find((v) => v.field === "crp")).toMatchObject({ value: 17.1 });
    const alat = r.values.find((v) => v.field === "alat");
    expect(alat?.by).toBe("rules");
  });

  it("checkModelValues: value must be in the line, field must match the line", () => {
    const lines = retrieve("CRP : environ 17,1 mg/l\nTGP 52 UI/L");
    expect(checkModelValues({ values: [{ field: "crp", value: "17,1", unit: "mg/l", line: 1 }] }, lines, new Set(["crp"]))).toMatchObject([{ field: "crp", value: 17.1, by: "ai" }]);
    expect(checkModelValues({ values: [{ field: "crp", value: "25", unit: "mg/l", line: 1 }] }, lines, new Set(["crp"]))).toEqual([]);
    expect(checkModelValues({ values: [{ field: "crp", value: "52", unit: "mg/l", line: 2 }] }, lines, new Set(["crp"]))).toEqual([]);
  });
});
