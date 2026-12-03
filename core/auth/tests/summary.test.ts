import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import type { EntryId, PatientId, PatientSummaryResponse, SummaryItem } from "@hk/contracts";
import { createTestDb } from "@hk/db/testing";
import { createPostgresJournal, makeEntry } from "@hk/journal";
import { coreSummaryRoutes, createSession } from "../src/index.js";

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

// Fixture rows: patient 1 is followed by doctor ...001.
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const doctorId = "d0c70000-0000-4000-8000-000000000001";

describe("summary lines must cite this patient's entries (K2)", () => {
  it("a line whose entries are missing or belong to nobody here is left out", async () => {
    const t = await createTestDb({ withFixtures: true });
    close = t.close;
    const entry = await createPostgresJournal(t.db).append(makeEntry({ patientId, zone: "zone-b", type: "b.test", payload: {} }));
    const ghost = "00000000-0000-4000-8000-0000000000ff" as EntryId;
    const line = (ids: EntryId[], messageKey: string): SummaryItem => ({ zone: "zone-b", kind: "highlight", messageKey, params: {}, sourceEntryIds: ids, priority: 0 });
    const app = Fastify();
    await app.register(
      coreSummaryRoutes(t.db, {
        build: async () => [line([entry.id, ghost], "kept"), line([ghost], "unsourced"), { ...line([], "empty") }, { ...line([entry.id], "bad"), priority: 9 }],
        text: (i) => `texte ${i.messageKey}`,
      }),
      { prefix: "/core" },
    );
    const doctor = `Bearer ${(await createSession(t.db, "doctor", doctorId)).token}`;
    const s = (await app.inject({ url: `/core/patients/${patientId}/summary`, headers: { authorization: doctor } })).json<PatientSummaryResponse>();
    expect(s.lines.map((l) => l.messageKey)).toEqual(["kept"]);
    expect(s.lines[0]).toMatchObject({ text: "texte kept", sourceEntryIds: [entry.id] });
  });
});
