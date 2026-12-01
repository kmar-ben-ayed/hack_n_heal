import { afterEach } from "vitest";
import { createTestDb } from "@hk/db/testing";
import { createPostgresJournal } from "../src/index.js";
import { journalStoreSuite } from "./journal-store.suite.js";

const open: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((close) => close()));
});

journalStoreSuite("postgres", async () => {
  const { db, close } = await createTestDb({ withFixtures: true });
  open.push(close);
  return createPostgresJournal(db);
});
