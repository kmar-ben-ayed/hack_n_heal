import { ActivateResponse, PatientWithModules } from "@hk/contracts";

export type ActivationErrorCode = "invalid-format" | "unknown" | "already-used" | "expired" | "network";

export class PatientApiError extends Error {
  constructor(public readonly code: ActivationErrorCode | "unauthorized" | "error") {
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
    if (res.status === 401) throw new PatientApiError("unauthorized");
    if (!res.ok) {
      const known = ["invalid-format", "unknown", "already-used", "expired"];
      throw new PatientApiError(known.includes(body.error) ? body.error : "error");
    }
    return body;
  }
  return {
    async activate(code: string) {
      const body = await call("/core/activate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      return ActivateResponse.parse(body);
    },
    async me(token: string) {
      return PatientWithModules.parse(await call("/core/me", { headers: { authorization: `Bearer ${token}` } }));
    },
  };
}
