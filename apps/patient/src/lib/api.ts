import { ActivateResponse, PatientSessionResponse, PatientWithModules } from "@hk/contracts";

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
    async me(token: string) {
      return PatientWithModules.parse(await call("/core/me", { headers: { authorization: `Bearer ${token}` } }));
    },
  };
}
