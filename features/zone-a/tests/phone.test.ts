import { describe, expect, it, vi } from "vitest";
import type { QuestionnaireResponse, Question } from "../contracts.js";

// Node has no AsyncStorage: the phone modules get an in-memory store instead.
vi.mock("@react-native-async-storage/async-storage", () => ({ default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined } }));

const { enqueue, flushOutbox, pendingResponses } = await import("../patient/outbox.js");
const { prefetchCandidates } = await import("../patient/prefetch.js");
const { createDraftStore } = await import("../patient/draftStore.js");

function memoryStore() {
  const m = new Map<string, string>();
  return { m, getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v), removeItem: async (k: string) => void m.delete(k) };
}

const pid = "de500000-0000-4000-8000-000000000001";
const response = (n: number): QuestionnaireResponse => ({
  templateId: "daily-checkin",
  templateVersion: 1,
  sessionId: `00000000-0000-4000-8000-00000000000${n}`,
  startedAt: "2026-12-01T08:00:00.000Z",
  completedAt: "2026-12-01T08:02:00.000Z",
  items: [{ question: { id: "fatigue", origin: "static", topic: "intensite", text: { fr: "Fatigue ?" }, machineTranslated: false, answer: { type: "scale", min: 0, max: 10 } }, value: 5, answeredAt: "2026-12-01T08:01:00.000Z" }],
});

describe("offline outbox", () => {
  it("keeps answers until the network is back, then sends them in order", async () => {
    const store = memoryStore();
    await enqueue(store, pid, { templateId: "daily-checkin", response: response(1) });
    await enqueue(store, pid, { templateId: "daily-checkin", response: response(2) });
    await enqueue(store, pid, { templateId: "daily-checkin", response: response(2) }); // same session once

    const offline = await flushOutbox(store, pid, async () => Promise.reject({ status: 0 }));
    expect(offline).toEqual({ sent: 0, dropped: 0, left: 2 });

    const sent: string[] = [];
    const online = await flushOutbox(store, pid, async (p) => void sent.push(p.response.sessionId));
    expect(online).toEqual({ sent: 2, dropped: 0, left: 0 });
    expect(sent).toEqual([response(1).sessionId, response(2).sessionId]);
    expect(await pendingResponses(store, pid)).toEqual([]);
  });

  it("drops what the server refuses for good, keeps what failed on its side", async () => {
    const store = memoryStore();
    await enqueue(store, pid, { templateId: "daily-checkin", response: response(1) });
    await enqueue(store, pid, { templateId: "daily-checkin", response: response(2) });
    const r = await flushOutbox(store, pid, async (p) => Promise.reject({ status: p.response.sessionId === response(1).sessionId ? 409 : 503 }));
    expect(r).toEqual({ sent: 0, dropped: 1, left: 1 });
  });

  it("ignores corrupted storage", async () => {
    const store = memoryStore();
    store.m.set(`hk.zone-a.outbox.${pid}`, "{not json");
    expect(await pendingResponses(store, pid)).toEqual([]);
  });
});

describe("prefetch", () => {
  const q = (answer: Question["answer"]): Question => ({ id: "x", origin: "static", topic: "autres", text: { fr: "?" }, machineTranslated: false, answer });
  it("asks ahead only for yes/no and short choices", () => {
    expect(prefetchCandidates(q({ type: "yes-no" }))).toEqual([true, false]);
    const three = { type: "single" as const, options: ["a", "b", "c"].map((id) => ({ id, label: { fr: id } })) };
    expect(prefetchCandidates(q(three))).toEqual(["a", "b", "c"]);
    expect(prefetchCandidates(q({ ...three, options: [...three.options, { id: "d", label: { fr: "d" } }] }))).toEqual([]);
    expect(prefetchCandidates(q({ type: "scale", min: 0, max: 10 }))).toEqual([]);
  });
});

describe("drafts on the phone", () => {
  it("are stored, read back and cleared", async () => {
    const store = memoryStore();
    const drafts = createDraftStore(store);
    await drafts.save("k", { a: 1 });
    expect(await drafts.load("k")).toEqual({ a: 1 });
    await drafts.clear("k");
    expect(await drafts.load("k")).toBeNull();
  });
});
