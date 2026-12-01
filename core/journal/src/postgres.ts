import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { JournalEntry } from "@hk/contracts";
import { journalEntries, type Db } from "@hk/db";
import type { JournalQuery, JournalStore } from "./index.js";

type Row = typeof journalEntries.$inferSelect;

const toEntry = (r: Row): JournalEntry =>
  JournalEntry.parse({
    id: r.id,
    patientId: r.patientId,
    zone: r.zone,
    type: r.type,
    payload: r.payload,
    submittedAt: r.submittedAt.toISOString(),
    recordedAt: r.recordedAt.toISOString(),
    occurredAt: r.occurredAt?.toISOString(),
    source: r.source,
    inputMode: r.inputMode,
  });

/**
 * Journal stored in core.journal_entries. Same behaviour as the in-memory journal
 * (both pass tests/journal-store.suite.ts). The table itself refuses UPDATE and DELETE.
 */
export function createPostgresJournal(db: Db): JournalStore {
  return {
    async append(raw) {
      const e = JournalEntry.parse(raw);
      const existing = await db.select({ id: journalEntries.id }).from(journalEntries).where(eq(journalEntries.id, e.id));
      if (existing.length) throw new Error(`Journal entry ${e.id} already exists`);
      const [row] = await db
        .insert(journalEntries)
        .values({
          ...e,
          submittedAt: new Date(e.submittedAt),
          recordedAt: new Date(e.recordedAt),
          occurredAt: e.occurredAt ? new Date(e.occurredAt) : null,
        })
        .returning();
      return toEntry(row!);
    },
    async list({ patientId, types, from, to }: JournalQuery) {
      const rows = await db
        .select()
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.patientId, patientId),
            types ? inArray(journalEntries.type, types) : undefined,
            from ? gte(journalEntries.submittedAt, new Date(from)) : undefined,
            to ? lte(journalEntries.submittedAt, new Date(to)) : undefined,
          ),
        )
        .orderBy(asc(journalEntries.submittedAt), asc(journalEntries.recordedAt));
      return rows.map(toEntry);
    },
    async get(id) {
      const [row] = await db.select().from(journalEntries).where(eq(journalEntries.id, id));
      return row && toEntry(row);
    },
  };
}
