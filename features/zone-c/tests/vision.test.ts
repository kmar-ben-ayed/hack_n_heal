import Fastify from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModuleId, PatientId } from "@hk/contracts";
import { createSession, createZoneServices, setModules } from "@hk/auth";
import { createTestDb } from "@hk/db/testing";
import type { MealRecognition } from "../contracts.js";
import { createZoneCRouter, loadNutritionContent } from "../server/index.js";
import { cleanItems, createMealVision, jsonIn, mealVisionFromEnv, MAX_ITEMS, type MealVision } from "../server/mealVision.js";

// Fixture patient 1, followed by doctor ...001.
const patientId = "11111111-1111-4111-8111-111111111111" as PatientId;
const NOW = new Date("2026-12-02T12:00:00.000Z");
// The smallest JPEG header the server accepts, padded: enough for the byte check.
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(40).fill(0)]).toString("base64");
const photo = { mime: "image/jpeg" as const, dataBase64: jpeg };

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function setup(vision: MealVision | null, modules: ModuleId[] = ["c.meal-log"]) {
  const t = await createTestDb({ withFixtures: true });
  close = t.close;
  await setModules(t.db, patientId, modules);
  const app = Fastify();
  await app.register(createZoneCRouter({ content: loadNutritionContent(), vision, now: () => NOW })(createZoneServices(t.db)), { prefix: "/zone-c" });
  const auth = `Bearer ${(await createSession(t.db, "patient", patientId)).token}`;
  return (method: "GET" | "POST", url: string, payload?: object) => app.inject({ method, url: `/zone-c${url}`, headers: { authorization: auth }, payload });
}

describe("meal photo AI: the endpoints", () => {
  it("says it is on, and names what the AI saw", async () => {
    const recognize = vi.fn(async () => ["couscous au poulet", "salade méchouia"]);
    const call = await setup({ model: "test", recognize });
    expect((await call("GET", "/meal-photos/ai")).json()).toEqual({ on: true });
    const r = await call("POST", "/meal-photos/recognize", photo);
    expect(r.json<MealRecognition>()).toEqual({ status: "ok", items: ["couscous au poulet", "salade méchouia"] });
    // Only the photo reaches the AI: no name, no id.
    expect(recognize).toHaveBeenCalledWith(photo);
  });

  it("is off without AI, and says so instead of failing", async () => {
    const call = await setup(null);
    expect((await call("GET", "/meal-photos/ai")).json()).toEqual({ on: false });
    expect((await call("POST", "/meal-photos/recognize", photo)).json()).toEqual({ status: "off", items: [] });
  });

  it("answers 'unavailable' when the AI fails, and refuses a file that is not the image it claims", async () => {
    const call = await setup({ model: "test", recognize: async () => { throw new Error("timeout"); } });
    expect((await call("POST", "/meal-photos/recognize", photo)).json()).toEqual({ status: "unavailable", items: [] });
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, ...Array(40).fill(0)]).toString("base64");
    expect((await call("POST", "/meal-photos/recognize", { mime: "image/jpeg", dataBase64: png })).statusCode).toBe(400);
  });

  it("is only for patients whose doctor switched the meal log on", async () => {
    const call = await setup({ model: "test", recognize: async () => [] }, ["c.activity"]);
    expect((await call("POST", "/meal-photos/recognize", photo)).statusCode).toBe(403);
  });
});

describe("meal photo AI: the NVIDIA client", () => {
  it("sends the photo inline with the prompt, and keeps only clean names", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(JSON.stringify({ choices: [{ message: { content: '```json\n{"items": ["Couscous au poulet", "  pain (baguette) ", "couscous au poulet", 3]}\n```' } }] })),
    );
    const vision = createMealVision({ apiKey: "k", knownNames: ["Couscous au poulet"], fetch: fetch as unknown as typeof globalThis.fetch });
    expect(await vision.recognize(photo)).toEqual(["Couscous au poulet", "pain (baguette)"]);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://integrate.api.nvidia.com/v1/chat/completions");
    expect((init!.headers as Record<string, string>).authorization).toBe("Bearer k");
    const body = JSON.parse(init!.body as string);
    expect(body.model).toBe("nvidia/nemotron-3.5-super-vl-120b-a12b");
    expect(body.messages[0].content[1]).toEqual({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpeg}` } });
    expect(body.messages[0].content[0].text).toContain("Couscous au poulet");
  });

  it("throws on an error status, so the route answers 'unavailable'", async () => {
    const fetch = vi.fn(async () => new Response("quota", { status: 429 }));
    const vision = createMealVision({ apiKey: "k", knownNames: [], fetch: fetch as unknown as typeof globalThis.fetch });
    await expect(vision.recognize(photo)).rejects.toThrow("429");
  });

  it("cleans what the model answers, whatever it is", () => {
    expect(cleanItems(jsonIn('<think>hmm</think>{"items": ["<b>ojja</b>"]}'))).toEqual(["bojja/b"]);
    expect(cleanItems({ items: Array.from({ length: 20 }, (_, i) => `plat ${i}`) })).toHaveLength(MAX_ITEMS);
    expect(cleanItems({ nope: 1 })).toEqual([]);
    expect(cleanItems(null)).toEqual([]);
  });

  it("is off without a key or with ZONE_C_AI=off", () => {
    expect(mealVisionFromEnv([], {})).toBeUndefined();
    expect(mealVisionFromEnv([], { NVIDIA_API_KEY: "k", ZONE_C_AI: "off" })).toBeUndefined();
    expect(mealVisionFromEnv([], { NVIDIA_API_KEY: "k" })?.model).toBe("nvidia/nemotron-3.5-super-vl-120b-a12b");
    expect(mealVisionFromEnv([], { NVIDIA_API_KEY: "k", ZONE_C_VISION_MODEL: "meta/llama-3.2-11b-vision-instruct" })?.model).toBe("meta/llama-3.2-11b-vision-instruct");
  });
});
