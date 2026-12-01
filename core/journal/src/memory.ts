import { JournalEntry } from "@hk/contracts";
import type { JournalQuery, JournalStore } from "./index.js";

/**
 * In-memory journal for development and tests. Validates every entry against the shared
 * contract, keeps entries in submission order, and never edits or deletes (append-only,
 * like the real store, so the doctor's timeline stays traceable).
 */
export function createInMemoryJournal(seed: JournalEntry[] = []): JournalStore {
  const entries: JournalEntry[] = [];
  const ids = new Set<string>();

  const add = (raw: JournalEntry): JournalEntry => {
    const entry = JournalEntry.parse(raw);
    if (ids.has(entry.id)) throw new Error(`Journal entry ${entry.id} already exists`);
    ids.add(entry.id);
    entries.push(entry);
    entries.sort((a, b) => a.submittedAt.localeCompare(b.submittedAt));
    return entry;
  };
  seed.forEach(add);

  return {
    async append(entry) {
      return structuredClone(add(entry));
    },
    async list({ patientId, types, from, to }: JournalQuery) {
      return entries
        .filter(
          (e) =>
            e.patientId === patientId &&
            (!types || types.includes(e.type)) &&
            (!from || e.submittedAt >= from) &&
            (!to || e.submittedAt <= to),
        )
        .map((e) => structuredClone(e));
    },
    async get(id) {
      const e = entries.find((x) => x.id === id);
      return e && structuredClone(e);
    },
  };
}
