"use client";
import type {
  ActivationCodeResponse,
  CreatePatientRequest,
  CoreAlert,
  CreatePatientResponse,
  DoctorAppointment,
  DoctorApplicationStatus,
  DoctorProfile,
  DoctorSignupRequest,
  JournalEntry,
  ModuleId,
  PatientSummaryResponse,
  PatientAlertSummary,
  PatientWithModules,
  SessionResponse,
  SmsCodeResponse,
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
  /** Ends the session on the server too, then forgets the token. Offline: the token is still forgotten. */
  async logout() {
    const token = session.get();
    session.clear();
    if (token) await fetch(`${API}/core/doctor/logout`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => undefined);
  },
  listPatients: () => call<PatientWithModules[]>("/core/patients"),
  getPatient: (id: string) => call<PatientWithModules>(`/core/patients/${id}`),
  createPatient: (req: CreatePatientRequest) =>
    call<CreatePatientResponse>("/core/patients", { method: "POST", body: JSON.stringify(req) }),
  setModules: (id: string, enabledModules: ModuleId[]) =>
    call<PatientWithModules>(`/core/patients/${id}/modules`, { method: "PUT", body: JSON.stringify({ enabledModules }) }),
  /** Open alerts per patient (any zone), for the patient list. */
  alertSummaries: () => call<PatientAlertSummary[]>("/core/alerts"),
  patientAlerts: (id: string) => call<CoreAlert[]>(`/core/patients/${id}/alerts`),
  markAlertSeen: (id: string, alertId: string) => call<CoreAlert>(`/core/patients/${id}/alerts/${alertId}/seen`, { method: "PUT" }),
  doctorProfile: () => call<DoctorProfile>("/core/doctor/profile"),
  updateDoctorProfile: (body: { phone: string | null; secretaryPhone: string | null }) =>
    call<DoctorProfile>("/core/doctor/profile", { method: "PUT", body: JSON.stringify(body) }),
  /** Before the consultation: every zone's lines for the period. */
  patientSummary: (id: string, from: string, to: string) =>
    call<PatientSummaryResponse>(`/core/patients/${id}/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  entries: (id: string, ids: readonly string[]) => call<JournalEntry[]>(`/core/patients/${id}/entries?ids=${ids.join(",")}`),
  newCode: (id: string) => call<ActivationCodeResponse>(`/core/patients/${id}/activation-code`, { method: "POST" }),
  /** Appointment requests from all the doctor's patients (simulated agenda). */
  appointments: () => call<DoctorAppointment[]>("/core/appointments"),
  decideAppointment: (id: string, decision: "confirmed" | "declined") =>
    call<{ id: string; status: string }>(`/core/appointments/${id}`, { method: "POST", body: JSON.stringify({ decision }) }),
  /** Doctor signup. The SMS and the registry check are SIMULATED for the demo. */
  signupSms: (phone: string) => call<SmsCodeResponse>("/core/doctor-signup/sms", { method: "POST", body: JSON.stringify({ phone }) }),
  signup: (req: DoctorSignupRequest) => call<DoctorApplicationStatus>("/core/doctor-signup", { method: "POST", body: JSON.stringify(req) }),
  signupStatus: (id: string) => call<DoctorApplicationStatus>(`/core/doctor-signup/${id}`),
  simulateVerification: (id: string) => call<DoctorApplicationStatus>(`/core/doctor-signup/${id}/simulate-verification`, { method: "POST" }),
};
