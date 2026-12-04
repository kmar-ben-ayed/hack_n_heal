import { describe, expect, it, vi } from "vitest";
import type { ZoneManifest } from "@hk/contracts";
import { createPatientApi, PatientApiError } from "../src/lib/api";
import { formatCodeInput, isCompleteCode } from "../src/lib/code";
import { credentialsProblem } from "../src/lib/credentials";
import { findPatientRoute, homeSections } from "../src/lib/home";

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

  const session = { token: "t", expiresAt: "2027-01-01T00:00:00.000Z", context: ctx };

  it("returns the setup session and context on success", async () => {
    const api = createPatientApi("http://api", reply(200, { ...session, accountEmail: null }));
    expect((await api.activate("K7Q4-2M9X")).context.enabledModules).toEqual(["a.daily-checkin"]);
  });
  it("sets credentials with the setup token and logs in", async () => {
    const fetchMock = reply(200, session);
    const api = createPatientApi("http://api", fetchMock);
    expect((await api.setCredentials("setup", "p@example.test", "un-mot-de-passe")).token).toBe("t");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api/core/patient/credentials");
    expect(init.method).toBe("PUT");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer setup");
    expect((await api.login("p@example.test", "un-mot-de-passe")).context.patient.locale).toBe("ar-TN");
  });
  it("tells a wrong password apart from an expired session", async () => {
    const wrong = createPatientApi("http://api", reply(401, { error: "wrong-credentials" }));
    await expect(wrong.login("p@example.test", "x")).rejects.toMatchObject({ code: "wrong-credentials" });
    const taken = createPatientApi("http://api", reply(409, { error: "email-taken" }));
    await expect(taken.setCredentials("s", "p@example.test", "un-mot-de-passe")).rejects.toMatchObject({ code: "email-taken" });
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
  it("lists only enabled modules, with the screen each tile opens", () => {
    expect(homeSections([zoneA], ["a.daily-checkin", "a.lab-scan", "c.meal-log"])).toEqual([
      { zone: "a", modules: [{ moduleId: "a.daily-checkin", path: "zone-a/checkin" }, { moduleId: "a.lab-scan", path: null }] },
      { zone: "c", modules: [{ moduleId: "c.meal-log", path: null }] },
    ]);
  });
  it("lists modules that open the same screen once, under the screen's name", () => {
    const label = { fr: "Mes conseils", ar: "نصائحي" };
    const zoneC: ZoneManifest = {
      id: "zone-c", enabled: true, profiles: [], ageBands: [], clinicRoutes: [],
      patientRoutes: [
        { path: "/conseils", titleKey: "x", moduleId: "c.meal-tips", component: null, homeLabel: label },
        { path: "/conseils", titleKey: "x", moduleId: "c.weather", component: null, homeLabel: label },
        { path: "/meals", titleKey: "x", moduleId: "c.meal-log", component: null },
      ],
    };
    expect(homeSections([zoneC], ["c.weather", "c.meal-log", "c.meal-tips"])).toEqual([
      { zone: "c", modules: [{ moduleId: "c.weather", path: "zone-c/conseils", label }, { moduleId: "c.meal-log", path: "zone-c/meals" }] },
    ]);
    expect(findPatientRoute([zoneC], ["c.meal-tips"], "zone-c/conseils")?.moduleId).toBe("c.meal-tips");
  });
  it("opens a zone screen only while its module is on", () => {
    expect(findPatientRoute([zoneA], ["a.daily-checkin"], "zone-a/checkin")?.moduleId).toBe("a.daily-checkin");
    expect(findPatientRoute([zoneA], [], "zone-a/checkin")).toBeNull();
  });
});

describe("account form", () => {
  it("checks email, length and confirmation before sending", () => {
    expect(credentialsProblem("p@example.test", "un-mot-de-passe", "un-mot-de-passe")).toBeNull();
    expect(credentialsProblem("pas-un-email", "un-mot-de-passe", "un-mot-de-passe")).toBe("account.error.invalid");
    expect(credentialsProblem("p@example.test", "court", "court")).toBe("account.error.invalid");
    expect(credentialsProblem("p@example.test", "un-mot-de-passe", "autre-chose")).toBe("account.error.mismatch");
  });
});
