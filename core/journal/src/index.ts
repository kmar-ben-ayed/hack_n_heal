import type { JournalEntry } from "@hk/contracts";
// Single write/read path for journal entries. Zones call these; they never query each other's tables.
export interface JournalStore {
  append(entry: JournalEntry): Promise<void>;
  list(query: { patientId: string; types?: string[]; from?: string; to?: string }): Promise<JournalEntry[]>;
}
