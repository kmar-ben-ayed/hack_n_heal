"use client";
import type {
  ActivationCodeResponse,
  CreatePatientRequest,
  CreatePatientResponse,
  ModuleId,
  PatientWithModules,
  SessionResponse,
} from "@hk/contracts";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const API = API_URL;
const KEY = "hk.doctor.token";

export const session = {
  get: () => (typeof window === "undefined" ? null : window.localStorage.getItem(KEY)),
  set: (t: string) => window.localStorage.setItem(KEY, t),
  clear: () => window.localStorage.removeItem(KEY),
};

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = session.get();
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
  });
  // An expired or revoked session: back to the login page instead of an error on every screen.
  if (res.status === 401 && token && !path.endsWith("/login")) {
    session.clear();
    window.location.assign("/login");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(res.status, body.error ?? "error");
  }
  return res.json() as Promise<T>;
}

export const api = {
  login: (email: string, password: string) =>
    call<SessionResponse>("/core/doctor/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  listPatients: () => call<PatientWithModules[]>("/core/patients"),
  getPatient: (id: string) => call<PatientWithModules>(`/core/patients/${id}`),
  createPatient: (req: CreatePatientRequest) =>
    call<CreatePatientResponse>("/core/patients", { method: "POST", body: JSON.stringify(req) }),
  setModules: (id: string, enabledModules: ModuleId[]) =>
    call<PatientWithModules>(`/core/patients/${id}/modules`, { method: "PUT", body: JSON.stringify({ enabledModules }) }),
  newCode: (id: string) => call<ActivationCodeResponse>(`/core/patients/${id}/activation-code`, { method: "POST" }),
};
