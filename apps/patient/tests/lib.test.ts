import { describe, expect, it, vi } from "vitest";
import type { ZoneManifest } from "@hk/contracts";
import { createPatientApi, PatientApiError } from "../src/lib/api";
import { formatCodeInput, isCompleteCode } from "../src/lib/code";
import { homeSections } from "../src/lib/home";

describe("code input", () => {
  it("formats as the patient types", () => {
    expect(formatCodeInput("k7q4")).toBe("K7Q4");
    expect(formatCodeInput("k7q42m")).toBe("K7Q4-2M");
    expect(formatCodeInput("k7 q4-2m9x99")).toBe("K7Q4-2M9X");
    expect(isCompleteCode("K7Q4-2M9X")).toBe(true);
    expect(isCompleteCode("K7Q4-2M")).toBe(false);
  });
});

describe("patient API client", () => {
  const ctx = {
    patient: { id: "11111111-1111-4111-8111-111111111111", displayName: "Fictif", ageBand: "senior", locale: "ar-TN", profiles: ["diabetes-t2"], doctorId: "d0c70000-0000-4000-8000-000000000001", simulated: true },
    enabledModules: ["a.daily-checkin"],
  };
  const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it("returns the session and context on success", async () => {
    const api = createPatientApi("http://api", reply(200, { token: "t", expiresAt: "2027-01-01T00:00:00.000Z", context: ctx }));
    expect((await api.activate("K7Q4-2M9X")).context.enabledModules).toEqual(["a.daily-checkin"]);
  });
  it("maps server refusals to a reason the screen can explain", async () => {
    const api = createPatientApi("http://api", reply(400, { error: "already-used" }));
    await expect(api.activate("K7Q4-2M9X")).rejects.toMatchObject({ code: "already-used" });
  });
  it("reports network failures and expired sessions", async () => {
    const down = createPatientApi("http://api", vi.fn(async () => { throw new TypeError("offline"); }));
    await expect(down.activate("K7Q4-2M9X")).rejects.toBeInstanceOf(PatientApiError);
    const expired = createPatientApi("http://api", reply(401, { error: "unauthorized" }));
    await expect(expired.me("old")).rejects.toMatchObject({ code: "unauthorized" });
  });
});

describe("home sections", () => {
  const zoneA: ZoneManifest = {
    id: "zone-a", enabled: true, profiles: [], ageBands: [], clinicRoutes: [],
    patientRoutes: [{ path: "/checkin", titleKey: "x", moduleId: "a.daily-checkin", component: null }],
  };
  it("lists only enabled modules, marking those without a screen yet", () => {
    expect(homeSections([zoneA], ["a.daily-checkin", "a.lab-scan", "c.meal-log"])).toEqual([
      { zone: "a", modules: [{ moduleId: "a.daily-checkin", available: true }, { moduleId: "a.lab-scan", available: false }] },
      { zone: "c", modules: [{ moduleId: "c.meal-log", available: false }] },
    ]);
  });
});
