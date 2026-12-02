import { describe, expect, it } from "vitest";
import type { PatientId } from "@hk/contracts";
import { QuestionnaireResponse, type Question } from "../contracts.js";
import { answer, formatMinutes, newDraft, resumable, toMinutes, toResponse, withPending } from "../patient/flow.js";
import { TEMPLATE_VERSIONS } from "../versions.js";

const me = "de500000-0000-4000-8000-000000000001" as PatientId;
const t0 = new Date("2026-12-01T08:00:00.000Z");
const later = (h: number) => new Date(t0.getTime() + h * 3_600_000);
const id = () => "00000000-0000-4000-8000-000000000001";
const q: Question = { id: "fatigue", origin: "static", topic: "intensite", text: { fr: "Fatigue ?" }, machineTranslated: false, answer: { type: "scale", min: 0, max: 10 } };

describe("draft on the phone", () => {
  it("resumes the patient's own unfinished questionnaire within 24 h", () => {
    const d = withPending(newDraft(me, "daily-checkin", 1, t0, id), q, t0);
    expect(resumable(JSON.parse(JSON.stringify(d)), me, "daily-checkin", 1, later(23))?.pending?.id).toBe("fatigue");
  });

  it("drops a draft that is too old, for another patient, another questionnaire or an old version", () => {
    const d = newDraft(me, "daily-checkin", 1, t0, id);
    expect(resumable(d, me, "daily-checkin", 1, later(25))).toBeNull();
    expect(resumable(d, "de500000-0000-4000-8000-000000000002" as PatientId, "daily-checkin", 1, t0)).toBeNull();
    expect(resumable(d, me, "symptom-report", 1, t0)).toBeNull();
    expect(resumable(d, me, "daily-checkin", 2, t0)).toBeNull();
    expect(resumable({ garbage: true }, me, "daily-checkin", 1, t0)).toBeNull();
  });

  it("turns answers into a valid response to send", () => {
    const d = answer(withPending(newDraft(me, "daily-checkin", TEMPLATE_VERSIONS["daily-checkin"], t0, id), q, t0), q, 6, later(0.05));
    expect(d.pending).toBeUndefined();
    expect(QuestionnaireResponse.safeParse(toResponse(d, later(0.1))).success).toBe(true);
  });
});

describe("durations", () => {
  it("are stored in minutes and shown in the largest whole unit", () => {
    expect(toMinutes(2, "hours")).toBe(120);
    expect(toMinutes(1.5, "days")).toBe(2160);
    expect(formatMinutes(120)).toEqual({ amount: 2, unit: "hours" });
    expect(formatMinutes(2880)).toEqual({ amount: 2, unit: "days" });
    expect(formatMinutes(45)).toEqual({ amount: 45, unit: "minutes" });
  });
});
