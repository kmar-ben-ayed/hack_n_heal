import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

/** core/safety/rules/banned-phrases.yaml, owned by the med student. */
export const DEFAULT_BANNED_PHRASES_FILE = fileURLToPath(
  new URL("../../../core/safety/rules/banned-phrases.yaml", import.meta.url),
);

/** Every banned phrase, all languages, lower case. */
export function loadBannedPhrases(file = DEFAULT_BANNED_PHRASES_FILE): string[] {
  const { phrases } = parse(readFileSync(file, "utf8")) as { phrases: Record<string, string[] | null> };
  return Object.values(phrases)
    .flatMap((list) => list ?? [])
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
}

/** The banned phrases found in `text` (case-insensitive). Empty = clean. */
export function findBannedPhrases(text: string, banned: readonly string[]): string[] {
  const lower = text.toLowerCase();
  return banned.filter((p) => lower.includes(p));
}
