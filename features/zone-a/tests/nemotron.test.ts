import { describe, expect, it } from "vitest";
import type { Question } from "../contracts.js";
import { loadClinicalContent } from "../server/content.js";
import { buildNemotronInput, nextQuestion } from "../server/engine.js";
import { buildUserPrompt, createNemotronGenerator } from "../server/nemotron.js";
import { createNvidiaClient, extractJson, nvidiaClientFromEnv, type ChatClient } from "../server/nvidia.js";
import { TEMPLATES } from "../server/templates.js";
import { createNemotronTranslator, localizeQuestion, type Translator } from "../server/translate.js";
import { pick } from "../i18n/index.js";
import { loadBannedPhrases } from "../server/wording.js";

/** A test environment (variables of the real one are never read). */
const env = (vars: Record<string, string>) => vars as NodeJS.ProcessEnv;

const content = loadClinicalContent();
const banned = loadBannedPhrases();

/** A fake fetch that records the request and answers with `reply` as the model's message. */
function fakeFetch(reply: string, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const body = status === 200 ? JSON.stringify({ choices: [{ message: { content: reply } }] }) : "upstream error";
    return new Response(body, { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const fakeClient = (reply: string): ChatClient & { prompts: string[] } => {
  const prompts: string[] = [];
  return { model: "fake", prompts, chat: async (messages) => (prompts.push(messages.map((m) => m.content).join("\n")), reply) };
};

describe("NVIDIA client", () => {
  it("posts an OpenAI-style chat request with the key and returns the message", async () => {
    const { f, calls } = fakeFetch("bonjour");
    const client = createNvidiaClient({ apiKey: "test-key", model: "nvidia/test", baseUrl: "https://example.test/v1/", fetch: f });
    expect(await client.chat([{ role: "user", content: "x" }])).toBe("bonjour");
    expect(calls[0]!.url).toBe("https://example.test/v1/chat/completions");
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe("Bearer test-key");
    expect(JSON.parse(calls[0]!.init.body as string)).toMatchObject({ model: "nvidia/test", stream: false, chat_template_kwargs: { enable_thinking: false } });
  });

  it("explains a reply that only contains reasoning", async () => {
    const f = (async () => new Response(JSON.stringify({ choices: [{ message: { content: null, reasoning_content: "hmm" } }] }))) as unknown as typeof fetch;
    await expect(createNvidiaClient({ apiKey: "k", fetch: f }).chat([{ role: "user", content: "x" }])).rejects.toThrow(/only reasoned/);
  });

  it("throws on an HTTP error", async () => {
    const client = createNvidiaClient({ apiKey: "k", fetch: fakeFetch("", 503).f });
    await expect(client.chat([{ role: "user", content: "x" }])).rejects.toThrow(/503/);
  });

  it("is absent without NVIDIA_API_KEY, so the app runs without AI", () => {
    expect(nvidiaClientFromEnv(env({}))).toBeUndefined();
    expect(nvidiaClientFromEnv(env({ NVIDIA_API_KEY: "k", NEMOTRON_MODEL: "m" }))?.model).toBe("m");
  });
});

describe("extractJson", () => {
  it("ignores reasoning, code fences and text around the object", () => {
    expect(extractJson('<think>hmm {"no":1}</think>\nVoici :\n```json\n{"done": true}\n```')).toEqual({ done: true });
  });
  it("throws when there is no object", () => {
    expect(() => extractJson("désolé")).toThrow(/no JSON/);
  });
});

describe("Nemotron generator", () => {
  const input = buildNemotronInput(content, {
    patient: { profiles: ["diabetes-t2"], ageBand: "senior", sex: "male", locale: "ar-TN" },
    template: TEMPLATES["symptom-report"],
    doctorQuestions: [],
    items: [],
  });

  it("puts the patient context, examples and passage ids in the prompt, nothing identifying", () => {
    const prompt = buildUserPrompt(input);
    expect(prompt).toContain("un homme, une personne âgée");
    expect(prompt).toContain("diabetes-t2");
    expect(prompt).toContain("(diabetes-t2-symptomes)");
    expect(prompt).toContain("(dt2-pieds)");
    expect(prompt).not.toMatch(/lupus|displayName|email/);
  });

  it("hands back invalid JSON as InvalidJson, so the engine retries", async () => {
    const { InvalidJson } = await import("../server/engine.js");
    expect(await createNemotronGenerator(fakeClient('{"done": false, "question": {"text_fr": "Il dit "oui" ?"}}')).generate(input)).toBeInstanceOf(InvalidJson);
  });

  it("returns the model's JSON for the engine to check", async () => {
    const client = fakeClient('{"done": true}');
    expect(await createNemotronGenerator(client).generate(input)).toEqual({ done: true });
    expect(client.prompts[0]).toContain("Ne jamais suggérer une cause");
  });
});

describe("translation", () => {
  const q: Question = {
    id: "evolution",
    origin: "static",
    topic: "evolution",
    text: { fr: "Comment cela évolue-t-il ?" },
    machineTranslated: false,
    answer: { type: "single", options: [{ id: "pire", label: { fr: "Pire" } }, { id: "mieux", label: { fr: "Mieux" } }] },
  };
  const echo = (prefix: string): Translator => ({ translate: async (texts) => texts.map((t) => `${prefix}${t}`) });

  it("machine-translates into Arabic (also for Darija readers), keeps French, marks it machine-made", async () => {
    const out = await localizeQuestion(q, "ar-TN", echo("AR:"), banned);
    expect(out.text).toEqual({ fr: "Comment cela évolue-t-il ?", ar: "AR:Comment cela évolue-t-il ?" });
    expect(out.answer.type === "single" && out.answer.options.map((o) => o.label.ar)).toEqual(["AR:Pire", "AR:Mieux"]);
    expect(out.machineTranslated).toBe(true);
    expect(pick(out.text, "ar-TN")).toBe("AR:Comment cela évolue-t-il ?");
    expect(pick({ fr: "x", "ar-TN": "دارجة", ar: "عربية" }, "ar-TN")).toBe("دارجة");
  });

  it("leaves the question in French when the patient reads French, or translation fails or is unsafe", async () => {
    expect(await localizeQuestion(q, "fr", echo("X"), banned)).toBe(q);
    expect(await localizeQuestion(q, "ar", { translate: async () => Promise.reject(new Error("down")) }, banned)).toBe(q);
    expect(await localizeQuestion(q, "ar", { translate: async (t) => t.map(() => "tout va bien") }, banned)).toBe(q);
  });

  it("the Nemotron translator refuses a reply with the wrong number of strings", async () => {
    await expect(createNemotronTranslator(fakeClient('{"translations": ["un"]}')).translate(["a", "b"], "ar")).rejects.toThrow(/wrong shape/);
    expect(await createNemotronTranslator(fakeClient('{"translations": ["أ", "ب"]}')).translate(["a", "b"], "ar")).toEqual(["أ", "ب"]);
  });

  it("refuses a translation with replacement characters (seen live: Arabic cut mid-sentence), so French is shown", async () => {
    await expect(createNemotronTranslator(fakeClient('{"translations": ["وجه، أو��", "ب"]}')).translate(["a", "b"], "ar")).rejects.toThrow(/garbled/);
    expect(await localizeQuestion(q, "ar", { translate: async (t) => t.map(() => "مرفق�") }, banned)).toBe(q);
  });

  it("the engine shows every question in the patient's language", async () => {
    const r = await nextQuestion(
      { content, banned, translator: echo("AR:") },
      { patient: { profiles: ["lupus"], ageBand: "adult", locale: "ar" }, template: TEMPLATES["daily-checkin"], doctorQuestions: [], items: [] },
    );
    expect(!r.response.done && r.response.question.text.ar).toMatch(/^AR:/);
  });
});
