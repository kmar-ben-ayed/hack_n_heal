import { describe, expect, it } from "vitest";
import type { NemotronInput } from "../contracts.js";
import { cachedGenerator, cachedTranslator, hashKey, TtlCache } from "../server/cache.js";
import { InvalidJson } from "../server/engine.js";

const input = (history: unknown[] = []) =>
  ({ profiles: ["lupus"], ageBand: "adult", locale: "fr", templateId: "symptom-report", history, examples: [], passages: [], refused: [] }) as unknown as NemotronInput;

describe("TtlCache", () => {
  it("expires entries and evicts the least recently used", () => {
    let t = 0;
    const c = new TtlCache<number>(2, 100, () => t);
    c.set("a", 1);
    c.set("b", 2);
    c.get("a"); // a is now most recent
    c.set("c", 3); // evicts b
    expect([c.get("a"), c.get("b"), c.get("c")]).toEqual([1, undefined, 3]);
    t = 150;
    expect(c.get("a")).toBeUndefined();
  });
});

describe("hashKey", () => {
  it("ignores key order but not values", () => {
    expect(hashKey({ a: 1, b: [1, 2] })).toBe(hashKey({ b: [1, 2], a: 1 }));
    expect(hashKey({ a: 1 })).not.toBe(hashKey({ a: 2 }));
  });
});

describe("cached Nemotron answers", () => {
  const counting = (reply: unknown = { done: true }, ms = 0) => {
    let calls = 0;
    return {
      get calls() {
        return calls;
      },
      gen: { model: "m", generate: async () => (calls++, await new Promise((r) => setTimeout(r, ms)), reply) },
    };
  };

  it("answers the same situation from the cache", async () => {
    const c = counting();
    const { generator, cache } = cachedGenerator(c.gen);
    await generator.generate(input());
    await generator.generate(input());
    await generator.generate(input([{ topic: "duree", text_fr: "x", value: 1 }]));
    expect(c.calls).toBe(2);
    expect(cache.stats()).toMatchObject({ hits: 1 });
  });

  it("shares one request between identical calls in flight (prefetch + real call)", async () => {
    const c = counting({ done: true }, 20);
    const { generator } = cachedGenerator(c.gen);
    await Promise.all([generator.generate(input()), generator.generate(input())]);
    expect(c.calls).toBe(1);
  });

  it("never caches a broken reply or an error", async () => {
    const bad = counting(new InvalidJson("x"));
    const g1 = cachedGenerator(bad.gen).generator;
    await g1.generate(input());
    await g1.generate(input());
    expect(bad.calls).toBe(2);

    let calls = 0;
    const g2 = cachedGenerator({ model: "m", generate: async () => (calls++, Promise.reject(new Error("503"))) }).generator;
    await expect(g2.generate(input())).rejects.toThrow();
    await expect(g2.generate(input())).rejects.toThrow();
    expect(calls).toBe(2);
  });
});

describe("cached translations", () => {
  it("only sends strings it has not translated yet", async () => {
    const sent: string[][] = [];
    const { translator } = cachedTranslator({ translate: async (texts) => (sent.push([...texts]), texts.map((t) => `AR:${t}`)) });
    expect(await translator.translate(["Oui", "Non"], "ar")).toEqual(["AR:Oui", "AR:Non"]);
    expect(await translator.translate(["Non", "Peut-être"], "ar")).toEqual(["AR:Non", "AR:Peut-être"]);
    expect(sent).toEqual([["Oui", "Non"], ["Peut-être"]]);
  });
});
