import { PATIENT_PASSWORD_MIN } from "@hk/contracts";

/** Checks the account form before sending it. The server checks again. Returns an i18n key or null. */
export function credentialsProblem(email: string, password: string, confirm: string) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || password.length < PATIENT_PASSWORD_MIN)
    return "account.error.invalid" as const;
  if (password !== confirm) return "account.error.mismatch" as const;
  return null;
}
