import { createInMemoryJournal } from "../src/index.js";
import { journalStoreSuite } from "./journal-store.suite.js";

journalStoreSuite("in-memory", async () => createInMemoryJournal());
