/**
 * In-memory limit on failed attempts (logins, codes), per key: an email, an IP, a patient.
 * After `max` failures inside `windowMs`, the key is blocked until the window ends. Expired keys are pruned,
 * so the map cannot grow without bound. Per API process: a restart clears it (development).
 */
export class FailureLimit {
  private readonly failures = new Map<string, { count: number; until: number }>();
  private writes = 0;

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** True while this key has used up its failures. */
  blocked(key: string): boolean {
    const f = this.failures.get(key);
    return !!f && f.count >= this.max && f.until > this.now();
  }

  /** Records one failure for this key. */
  fail(key: string): void {
    const t = this.now();
    const f = this.failures.get(key);
    const count = f && f.until > t ? f.count + 1 : 1;
    this.failures.set(key, { count, until: t + this.windowMs });
    if (++this.writes % 100 === 0) this.prune();
  }

  /** Forgets the key (after a success). */
  clear(key: string): void {
    this.failures.delete(key);
  }

  /** Drops every key whose window has ended. */
  prune(): void {
    const t = this.now();
    for (const [k, f] of this.failures) if (f.until <= t) this.failures.delete(k);
  }

  /** Keys currently held (tests). */
  get size(): number {
    return this.failures.size;
  }
}

/**
 * At most `limit` uses per key over a sliding window (heavy work such as OCR, uploads). Per API process.
 * Keys with no recent use are pruned, so the map cannot grow without bound.
 */
export class RateLimit {
  private readonly uses = new Map<string, number[]>();
  private writes = 0;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number = 3_600_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Records a use; false when over the limit (the work should not be done). */
  take(key: string): boolean {
    const t = this.now();
    const recent = (this.uses.get(key) ?? []).filter((x) => t - x < this.windowMs);
    if (++this.writes % 100 === 0) for (const [k, v] of this.uses) if (!v.some((x) => t - x < this.windowMs)) this.uses.delete(k);
    if (recent.length >= this.limit) {
      this.uses.set(key, recent);
      return false;
    }
    recent.push(t);
    this.uses.set(key, recent);
    return true;
  }
}
