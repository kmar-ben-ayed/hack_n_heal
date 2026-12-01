import { createHash } from "node:crypto";
import type { NemotronInput } from "../contracts.js";
import type { QuestionGenerator } from "./engine.js";
import { InvalidJson } from "./engine.js";
import type { Translator } from "./translate.js";

/**
 * In-memory caches for the zone A server. One API process: fine for the demo; several processes
 * would each keep their own (a shared store such as Redis would replace TtlCache).
 */

/** Least-recently-used map with a time to live. */
export class TtlCache<V> {
  private readonly map = new Map<string, { value: V; expires: number }>();
  hits = 0;
  misses = 0;

  constructor(
    private readonly max: number,
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): V | undefined {
    const e = this.map.get(key);
    if (!e || e.expires <= this.now()) {
      if (e) this.map.delete(key);
      this.misses++;
      return undefined;
    }
    this.map.delete(key); // move to most recent
    this.map.set(key, e);
    this.hits++;
    return e.value;
  }

  set(key: string, value: V) {
    this.map.delete(key);
    this.map.set(key, { value, expires: this.now() + this.ttlMs });
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value!);
  }

  delete(key: string) {
    this.map.delete(key);
  }

  get size() {
    return this.map.size;
  }

  stats() {
    return { size: this.map.size, hits: this.hits, misses: this.misses };
  }
}

/** Stable hash of any JSON value (object keys sorted). */
export function hashKey(value: unknown): string {
  const stable = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(stable) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable((v as Record<string, unknown>)[k])])) : v;
  return createHash("sha256").update(JSON.stringify(stable(value))).digest("hex");
}

export interface CacheOptions {
  max?: number;
  ttlMs?: number;
  now?: () => number;
}

/**
 * Caches Nemotron's raw answers by everything it was given (and the model). The engine still checks
 * every cached answer and gives it fresh ids. Identical calls already in flight share one request,
 * so the phone can prefetch likely next questions without doubling the cost.
 */
export function cachedGenerator(gen: QuestionGenerator, { max = 2000, ttlMs = 24 * 3_600_000, now }: CacheOptions = {}) {
  const cache = new TtlCache<unknown>(max, ttlMs, now);
  const inflight = new Map<string, Promise<unknown>>();
  const generator: QuestionGenerator = {
    model: gen.model,
    async generate(input: NemotronInput) {
      const key = hashKey({ model: gen.model, input });
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      const running = inflight.get(key);
      if (running) return running;
      const p = gen
        .generate(input)
        .then((raw) => {
          if (!(raw instanceof InvalidJson)) cache.set(key, raw); // never cache a broken reply
          return raw;
        })
        .finally(() => inflight.delete(key));
      inflight.set(key, p);
      return p;
    },
  };
  return { generator, cache };
}

/** Caches translations per (language, French string); only strings not seen before are sent. */
export function cachedTranslator(tr: Translator, { max = 10_000, ttlMs = 7 * 24 * 3_600_000, now }: CacheOptions = {}) {
  const cache = new TtlCache<string>(max, ttlMs, now);
  const translator: Translator = {
    async translate(texts, locale) {
      const key = (t: string) => `${locale}\u0000${t}`;
      const missing = [...new Set(texts.filter((t) => cache.get(key(t)) === undefined))];
      if (missing.length) {
        const out = await tr.translate(missing, locale);
        missing.forEach((t, i) => cache.set(key(t), out[i]!));
      }
      return texts.map((t) => cache.get(key(t))!);
    },
  };
  return { translator, cache };
}
