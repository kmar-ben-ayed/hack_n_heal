/**
 * Minimal client for NVIDIA's hosted models (build.nvidia.com), which speak the OpenAI
 * chat-completions format. Configuration comes from the environment:
 *   NVIDIA_API_KEY   required, never committed
 *   NEMOTRON_MODEL   optional, defaults to DEFAULT_NEMOTRON_MODEL
 *   NVIDIA_API_URL   optional, defaults to DEFAULT_NVIDIA_API_URL
 *   NEMOTRON_THINKING  "1" to let the model reason before answering (slower); off by default
 */

export const DEFAULT_NVIDIA_API_URL = "https://integrate.api.nvidia.com/v1";
/** Fast Nemotron 3.5 model; list what a key can use with GET /v1/models. Override with NEMOTRON_MODEL. */
export const DEFAULT_NEMOTRON_MODEL = "nvidia/nemotron-3.5-lightning-30b-a3b";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatClient {
  readonly model: string;
  chat(messages: ChatMessage[], opts?: { temperature?: number; maxTokens?: number }): Promise<string>;
}

export interface NvidiaClientOptions {
  apiKey: string;
  model?: string;
  baseUrl?: string;
  /** Nemotron 3.x models reason before answering unless this is off (the default: ~0.6 s instead of seconds). */
  thinking?: boolean;
  fetch?: typeof fetch;
}

export function createNvidiaClient({ apiKey, model = DEFAULT_NEMOTRON_MODEL, baseUrl = DEFAULT_NVIDIA_API_URL, thinking = false, fetch: f = fetch }: NvidiaClientOptions): ChatClient {
  if (!apiKey) throw new Error("NVIDIA_API_KEY is missing");
  return {
    model,
    async chat(messages, { temperature = 0.2, maxTokens = 600 } = {}) {
      const res = await f(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          model,
          messages,
          temperature,
          max_tokens: maxTokens,
          stream: false,
          chat_template_kwargs: { enable_thinking: thinking },
        }),
      });
      if (!res.ok) throw new Error(`NVIDIA API ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const body = (await res.json()) as { choices?: { message?: { content?: string | null; reasoning_content?: string | null } }[] };
      const message = body.choices?.[0]?.message;
      const content = message?.content;
      if (typeof content !== "string" || !content.trim())
        throw new Error(message?.reasoning_content ? "NVIDIA API: the model only reasoned and gave no answer (raise max_tokens or turn thinking off)" : "NVIDIA API: empty response");
      return content;
    },
  };
}

/** Client from the environment, or undefined when no key is set (the app then runs without AI). */
export function nvidiaClientFromEnv(env: NodeJS.ProcessEnv = process.env): ChatClient | undefined {
  if (!env.NVIDIA_API_KEY) return undefined;
  return createNvidiaClient({
    apiKey: env.NVIDIA_API_KEY,
    model: env.NEMOTRON_MODEL || undefined,
    baseUrl: env.NVIDIA_API_URL || undefined,
    thinking: env.NEMOTRON_THINKING === "1",
  });
}

/**
 * Pulls the JSON object out of a model reply: drops <think>…</think> reasoning and ``` fences,
 * then parses from the first "{" to the last "}". Throws if there is none.
 */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```(?:json)?/gi, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in model reply");
  return JSON.parse(cleaned.slice(start, end + 1));
}
