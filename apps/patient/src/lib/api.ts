import {
  AccessLogDay,
  ActivateResponse,
  Caregiver,
  CaregiverView,
  CareTeam,
  ConsentStatus,
  CreateCaregiverResponse,
  PatientSessionResponse,
  PatientWithModules,
  type CaregiverScope,
} from "@hk/contracts";

/** Reasons the server gives that a screen can explain to the patient. */
const KNOWN = [
  "invalid-format",
  "unknown",
  "already-used",
  "expired",
  "wrong-credentials",
  "too-many-attempts",
  "email-taken",
  "invalid-request",
  "not-found",
] as const;
export type PatientApiErrorCode = (typeof KNOWN)[number] | "network" | "unauthorized" | "error";

export class PatientApiError extends Error {
  constructor(public readonly code: PatientApiErrorCode) {
    super(code);
  }
}

/** Calls the core API. `fetchImpl` is injectable so the client is tested without a server. */
export function createPatientApi(baseUrl: string, fetchImpl: typeof fetch = fetch) {
  async function call(path: string, init: RequestInit = {}) {
    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl}${path}`, init);
    } catch {
      throw new PatientApiError("network");
    }
    const body = await res.json().catch(() => ({}));
    if (res.status === 401 && body.error !== "wrong-credentials") throw new PatientApiError("unauthorized");
    if (!res.ok) throw new PatientApiError((KNOWN as readonly string[]).includes(body.error) ? body.error : "error");
    return body;
  }
  const json = (method: string, payload: unknown, token?: string): RequestInit => ({
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(payload),
  });
  return {
    /** Redeems the doctor's code. Returns a setup session: the patient must set credentials next. */
    async activate(code: string) {
      return ActivateResponse.parse(await call("/core/activate", json("POST", { code })));
    },
    async setCredentials(setupToken: string, email: string, password: string) {
      return PatientSessionResponse.parse(await call("/core/patient/credentials", json("PUT", { email, password }, setupToken)));
    },
    async login(email: string, password: string) {
      return PatientSessionResponse.parse(await call("/core/patient/login", json("POST", { email, password })));
    },
    /** Ends the session on the server. Never throws: the token is dropped locally either way. */
    async logout(token: string) {
      await call("/core/patient/logout", { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => undefined);
    },
    /** The doctor's and secretary's numbers for the emergency sheet (null when the doctor has not filled them in). */
    async careTeam(token: string) {
      return CareTeam.parse(await call("/core/me/care-team", { headers: { authorization: `Bearer ${token}` } }));
    },
    /** Whether the patient accepted the current consent text (K6). The app shows it before home. */
    async consent(token: string) {
      return ConsentStatus.parse(await call("/core/me/consent", { headers: { authorization: `Bearer ${token}` } }));
    },
    async acceptConsent(token: string, version: string) {
      return ConsentStatus.parse(await call("/core/me/consent", json("POST", { version }, token)));
    },
    async caregivers(token: string) {
      return Caregiver.array().parse(await call("/core/me/caregivers", { headers: { authorization: `Bearer ${token}` } }));
    },
    async addCaregiver(token: string, name: string, relation: string | null, scopes: CaregiverScope[]) {
      return CreateCaregiverResponse.parse(await call("/core/me/caregivers", json("POST", { name, relation, scopes }, token)));
    },
    async updateCaregiver(token: string, id: string, scopes: CaregiverScope[]) {
      return Caregiver.parse(await call(`/core/me/caregivers/${id}`, json("PUT", { scopes }, token)));
    },
    async removeCaregiver(token: string, id: string) {
      await call(`/core/me/caregivers/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } });
    },
    async accessLog(token: string) {
      return AccessLogDay.array().parse(await call("/core/me/access-log", { headers: { authorization: `Bearer ${token}` } }));
    },
    /** A relative's view with the code the patient gave them (no login). */
    async caregiverView(code: string) {
      return CaregiverView.parse(await call("/core/caregiver/view", json("POST", { code })));
    },
    async me(token: string) {
      return PatientWithModules.parse(await call("/core/me", { headers: { authorization: `Bearer ${token}` } }));
    },
  };
}
