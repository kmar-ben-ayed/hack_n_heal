import type { JournalEntry, PatientId } from "@hk/contracts";

export interface JournalQuery {
  patientId: PatientId;
  /** Exact entry types, e.g. ["a.glucose-reading"]. Omit for all types. */
  types?: string[];
  /** Inclusive ISO bounds, compared against `submittedAt`. */
  from?: string;
  to?: string;
}

/**
 * Single write/read path for journal entries. Zones call these and never query each
 * other's tables. Two implementations: in-memory (now, for development and tests)
 * and Postgres (later). Both behave the same, so zone code does not change.
 */
export interface JournalStore {
  append(entry: JournalEntry): Promise<JournalEntry>;
  list(query: JournalQuery): Promise<JournalEntry[]>;
  get(id: JournalEntry["id"]): Promise<JournalEntry | undefined>;
}

export { createInMemoryJournal } from "./memory.js";
export { createPostgresJournal } from "./postgres.js";
export { makeEntry, type NewEntry } from "./entry.js";
