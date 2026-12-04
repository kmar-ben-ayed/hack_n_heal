import { readFileSync } from "node:fs";
import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { ModuleId, PatientId } from "@hk/contracts";
import { createSession, createZoneServices, setModules } from "@hk/auth";
import { createTestDb } from "@hk/db/testing";
import type { PhotoReading, PlanResponse, Proposal } from "../contracts.js";
import { readPrescription, readTimes } from "../domain/prescriptionText.js";
import { createZoneBRouter } from "../server/index.js";
import { photoText } from "../server/photo.js";

const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";
const PRED = "00000000-0000-4000-8000-00000000000c";
const MODULES: ModuleId[] = ["b.prescription", "b.dose-of-day", "b.prescription-photo"];
const FIXTURE = new URL("./fixtures/ordonnance-fictive.jpg", import.meta.url);

/** Text as tesseract gives it for a phone photo: headers, noise, posology on the next line. */
const OCR_TEXT = `Dr Sami Fictif - Médecine interne
Cabinet : 12 rue Imaginaire, Tunis Tél : 71 000 000
Tunis, le 02/12/2026
Mme Leïla B. (patiente fictive)
ORDONNANCE
1) PREDNISONE 5 mg
2 cp le matin pendant 7 jours
2) HYDROXYCHLOROQUINE 200mg
| 1 cp le soir au repas
3) CALCIUM VITAMINE D3 500 mg
1 sachet à midi
4) ESOMEPRAZOLE 20 mg
1 gélule le matin avant le repas
5) Insuline glargine 100 UI/ml 12 unités à 22h
Signature`;

describe("reading a prescription's text (B8)", () => {
  it("keeps each drug with its dose and posology as written, and no identity line", () => {
    const lines = readPrescription(OCR_TEXT);
    expect(lines.map((l) => [l.name, l.dose, l.scheduleText])).toEqual([
      ["PREDNISONE", "5 mg", "2 cp le matin pendant 7 jours"],
      ["HYDROXYCHLOROQUINE", "200mg", "1 cp le soir au repas"],
      ["CALCIUM VITAMINE D3", "500 mg", "1 sachet à midi"],
      ["ESOMEPRAZOLE", "20 mg", "1 gélule le matin avant le repas"],
      ["Insuline glargine", "100 UI", "/ml 12 unités à 22h"],
    ]);
    expect(lines.map((l) => l.schedule)).toEqual([
      { kind: "daily", times: ["08:00"] },
      { kind: "daily", times: ["20:00"] },
      { kind: "daily", times: ["12:00"] },
      { kind: "daily", times: ["08:00"] },
      { kind: "daily", times: ["22:00"] },
    ]);
    // Every name and dose appears in the text as read; nothing about the patient or the doctor is kept.
    for (const l of lines) {
      expect(OCR_TEXT).toContain(l.name);
      expect(OCR_TEXT).toContain(l.dose);
    }
    expect(JSON.stringify(lines)).not.toMatch(/Leïla|Fictif|71 000 000|Imaginaire/);
  });

  it("guesses no time that is not written, and reads nothing from a page without doses", () => {
    expect(readTimes("2 fois par jour")).toBeNull();
    expect(readTimes("1 cp à 8h et 20 h 30")).toEqual({ kind: "daily", times: ["08:00", "20:30"] });
    expect(readPrescription("Dr Fictif\nTél 71 000 000\nBon rétablissement")).toEqual([]);
    expect(readPrescription("Tél : 98 123 456 mg")).toEqual([]);
  });
});

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function setup(ocr: (b: Uint8Array) => Promise<string>) {
  const t = await createTestDb({ withFixtures: true });
  close = t.close;
  await setModules(t.db, patientId, MODULES);
  const app = Fastify();
  await app.register(createZoneBRouter({ now: () => new Date("2026-12-04T09:00:00Z"), ocr })(createZoneServices(t.db)), { prefix: "/zone-b" });
  const auth = {
    patient: `Bearer ${(await createSession(t.db, "patient", patientId)).token}`,
    doctor: `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`,
  };
  return (who: keyof typeof auth, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
    app.inject({ method, url: `/zone-b${url}`, headers: { authorization: auth[who] }, payload });
}

describe("prescription photo read on our server (B8)", () => {
  const image = { mime: "image/jpeg", data: readFileSync(FIXTURE).toString("base64") };

  it("flags what is already in the plan; the patient sends the rest; only the doctor adds a line", async () => {
    const call = await setup(async () => OCR_TEXT);
    await call("doctor", "PUT", `/patients/${patientId}/plan`, { medications: [{ id: PRED, name: "Prednisone", dose: "5 mg", schedule: { kind: "daily", times: ["08:00"] }, startDate: "2026-11-01" }] });
    const reading = (await call("patient", "POST", "/prescription-photo/read", { image })).json<PhotoReading>();
    expect(reading).toMatchObject({ simulated: false, unreadable: false });
    expect(reading.lines.map((l) => l.status)).toEqual(["in-plan", "new", "new", "new", "new"]);

    // The patient unticks one line and sends the others.
    const toSend = reading.lines.filter((l) => l.status !== "in-plan" && l.name !== "CALCIUM VITAMINE D3").map(({ status: _s, ...l }) => l);
    const [proposal] = (await call("patient", "POST", "/prescription-photo/confirm", { lines: toSend })).json<Proposal[]>();
    expect(proposal!.lines.map((l) => l.name)).toEqual(["HYDROXYCHLOROQUINE", "ESOMEPRAZOLE", "Insuline glargine"]);
    const plan = async () => (await call("doctor", "GET", `/patients/${patientId}/plan`)).json<PlanResponse>().medications.map((m) => m.name);
    expect(await plan()).toEqual(["Prednisone"]);
    expect((await call("doctor", "POST", `/patients/${patientId}/proposals/${proposal!.entryId}/lines/o2`, { decision: "added" })).statusCode).toBe(200);
    expect(await plan()).toEqual(["Prednisone", "HYDROXYCHLOROQUINE"]);
  });

  it("reads at most 20 photos per patient per hour (the OCR is heavy)", async () => {
    let reads = 0;
    const call = await setup(async () => (reads++, "flou illisible"));
    for (let i = 0; i < 20; i++) expect((await call("patient", "POST", "/prescription-photo/read", { image })).statusCode).toBe(200);
    expect((await call("patient", "POST", "/prescription-photo/read", { image })).statusCode).toBe(429);
    expect(reads).toBe(20);
    // The demo photo costs no OCR and stays available.
    expect((await call("patient", "POST", "/prescription-photo/read", {})).statusCode).toBe(200);
  });

  it("refuses what is not an image, and says so when nothing could be read", async () => {
    const call = await setup(async () => "flou illisible");
    const notImage = await call("patient", "POST", "/prescription-photo/read", { image: { mime: "image/png", data: Buffer.alloc(400, 7).toString("base64") } });
    expect(notImage.statusCode).toBe(400);
    const r = (await call("patient", "POST", "/prescription-photo/read", { image })).json<PhotoReading>();
    expect(r).toMatchObject({ simulated: false, unreadable: true, lines: [] });
  });

  it("reads the fictitious prescription photo with the real OCR", async () => {
    const lines = readPrescription(await photoText(readFileSync(FIXTURE)));
    expect(lines.map((l) => l.name?.toUpperCase())).toEqual(["PREDNISONE", "HYDROXYCHLOROQUINE", "CALCIUM VITAMINE D3", "ESOMEPRAZOLE"]);
    expect(lines.map((l) => l.schedule?.kind === "daily" ? l.schedule.times : null)).toEqual([["08:00"], ["20:00"], ["12:00"], ["08:00"]]);
  }, 60_000);
});
