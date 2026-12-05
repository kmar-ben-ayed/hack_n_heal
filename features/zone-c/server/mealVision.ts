import type { MealPhoto } from "../contracts.js";

/**
 * Recognising what is on a meal photo, with a vision model hosted by NVIDIA (build.nvidia.com, the same
 * service and key as zone A). The model only names the foods it sees; the patient reads, corrects and
 * sends. It never gives an amount, a judgement or advice, and the app does not compute anything from it.
 *
 * The photo leaves our server for NVIDIA, only when the patient taps the button, and never with a name or id.
 * Configuration:
 *   NVIDIA_API_KEY        required, never committed (without it, the button is not shown)
 *   ZONE_C_AI=off         turns it off, e.g. if a patient or a hospital refuses processing outside Tunisia
 *   ZONE_C_VISION_MODEL   optional, defaults to DEFAULT_VISION_MODEL
 *   NVIDIA_API_URL        optional, as for zone A
 */

// nemotron-nano-12b-v2-vl was retired by NVIDIA on 2026-08-26 (the API answers 410 Gone).
export const DEFAULT_VISION_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";
const DEFAULT_API_URL = "https://integrate.api.nvidia.com/v1";
/** The patient waits on the screen: past this, they type instead. */
const TIMEOUT_MS = 20_000;
export const MAX_ITEMS = 8;
const ITEM_MAX = 80;

export interface MealVision {
  readonly model: string;
  /** The foods seen, as short names in French; empty when the photo shows no food. */
  recognize(photo: MealPhoto): Promise<string[]>;
}

export const visionPrompt = (knownNames: readonly string[]) =>
  `Tu regardes la photo d'un repas d'un patient en Tunisie. Nomme chaque plat, aliment ou boisson que tu vois.
Réponds uniquement par un objet JSON : {"items": ["...", "..."]}.
- Un nom court en français par élément (2 à 6 mots), par exemple "couscous au poulet", "salade méchouia", "pain (baguette)", "verre de jus d'orange".
- Si un élément est dans cette liste de plats tunisiens, écris-le exactement comme dans la liste : ${knownNames.join(" ; ")}.
- Pas de quantité en grammes, pas de calories, pas de conseil, pas d'avis sur le repas.
- Si tu n'es pas sûr d'un élément, ne le mets pas. Si la photo ne montre pas de nourriture : {"items": []}.`;

/** Keeps what can be shown: short strings, no markup, no duplicates, at most MAX_ITEMS. */
export function cleanItems(raw: unknown): string[] {
  const list = raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items) ? (raw as { items: unknown[] }).items : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of list) {
    if (typeof x !== "string") continue;
    const s = x.replace(/[<>{}[\]`]/g, "").replace(/\s+/g, " ").trim().slice(0, ITEM_MAX);
    if (s.length < 2 || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length === MAX_ITEMS) break;
  }
  return out;
}

/** The JSON object in a model reply, without reasoning tags or ``` fences. */
export function jsonIn(text: string): unknown {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```(?:json)?/gi, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in model reply");
  return JSON.parse(cleaned.slice(start, end + 1));
}

export function createMealVision({ apiKey, model = DEFAULT_VISION_MODEL, baseUrl = DEFAULT_API_URL, knownNames, fetch: f = fetch }: {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  knownNames: readonly string[];
  fetch?: typeof fetch;
}): MealVision {
  const prompt = visionPrompt(knownNames);
  return {
    model,
    async recognize(photo) {
      const res = await f(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                { type: "image_url", image_url: { url: `data:${photo.mime};base64,${photo.dataBase64}` } },
              ],
            },
          ],
          temperature: 0.1,
          max_tokens: 400,
          // Naming foods needs no reasoning: with it on, the model spends its tokens thinking and sends no answer.
          chat_template_kwargs: { enable_thinking: false },
          stream: false,
        }),
      });
      if (!res.ok) throw new Error(`NVIDIA API ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const body = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
      const content = body.choices?.[0]?.message?.content;
      if (typeof content !== "string" || !content.trim()) throw new Error("NVIDIA API: empty response");
      return cleanItems(jsonIn(content));
    },
  };
}

/** From the environment, or undefined when there is no key or ZONE_C_AI=off: the patient then types. */
export function mealVisionFromEnv(knownNames: readonly string[], env: NodeJS.ProcessEnv = process.env): MealVision | undefined {
  if (!env.NVIDIA_API_KEY || (env.ZONE_C_AI ?? "on").toLowerCase() === "off") return undefined;
  return createMealVision({ apiKey: env.NVIDIA_API_KEY, model: env.ZONE_C_VISION_MODEL || undefined, baseUrl: env.NVIDIA_API_URL || undefined, knownNames });
}
