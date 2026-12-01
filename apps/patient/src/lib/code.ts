/** Formats what the patient types as XXXX-XXXX while typing. The server does the real check. */
export function formatCodeInput(text: string): string {
  const raw = text.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  return raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
}

export const isCompleteCode = (code: string) => /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code);
