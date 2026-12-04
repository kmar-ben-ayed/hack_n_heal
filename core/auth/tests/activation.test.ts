import { afterEach, describe, expect, it } from "vitest";
import { PatientId } from "@hk/contracts";
import { activationCodes } from "@hk/db";
import { createTestDb } from "@hk/db/testing";
import {
  ActivationError,
  CODE_PATTERN,
  generateCode,
  issueActivationCode,
  normalizeCode,
  redeemActivationCode,
} from "../src/index.js";

const patient = PatientId.parse("11111111-1111-4111-8111-111111111111");
const other = PatientId.parse("22222222-2222-4222-8222-222222222222");
const day = (n: number) => new Date(Date.UTC(2026, 0, n, 9));

let close: (() => Promise<void>) | undefined;
afterEach(async () => close?.());
const db = async () => {
  const t = await createTestDb({ withFixtures: true });
  close = t.close;
  return t.db;
};
const reason = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e) => (e instanceof ActivationError ? e.reason : String(e)),
  );

describe("code format", () => {
  it("is XXXX-XXXX without look-alike characters", () => {
    for (let i = 0; i < 500; i++) {
      const c = generateCode();
      expect(c).toMatch(CODE_PATTERN);
      expect(c).not.toMatch(/[01OIL]/);
    }
  });
  it("accepts what patients type", () => {
    expect(normalizeCode("k7q4 2m9x")).toBe("K7Q4-2M9X");
    expect(normalizeCode("K7Q42M9X")).toBe("K7Q4-2M9X");
    expect(normalizeCode("K7Q4-2M9")).toBeNull();
    expect(normalizeCode("K7Q4-2M90")).toBeNull(); // 0 is never issued
  });
});

describe("issuing and redeeming", () => {
  it("redeems once for the right patient", async () => {
    const d = await db();
    const { code } = await issueActivationCode(d, patient, { now: day(1) });
    expect(await redeemActivationCode(d, code.toLowerCase(), day(2))).toBe(patient);
    expect(await reason(redeemActivationCode(d, code, day(2)))).toBe("already-used");
  });

  it("stores only a hash of the code", async () => {
    const d = await db();
    const { code } = await issueActivationCode(d, patient, { now: day(1) });
    const rows = await d.select().from(activationCodes);
    expect(rows.map((r) => r.code)).not.toContain(code);
    expect(rows[0]!.code).toMatch(/^[0-9a-f]{64}$/);
  });

  it("expires after the validity period", async () => {
    const d = await db();
    const { code, expiresAt } = await issueActivationCode(d, patient, { now: day(1), validDays: 7 });
    expect(expiresAt.toISOString()).toBe(day(8).toISOString());
    expect(await reason(redeemActivationCode(d, code, day(9)))).toBe("expired");
  });

  it("refuses unknown and malformed codes", async () => {
    const d = await db();
    expect(await reason(redeemActivationCode(d, "AAAA-BBBB", day(1)))).toBe("unknown");
    expect(await reason(redeemActivationCode(d, "hello", day(1)))).toBe("invalid-format");
  });

  it("a new code ends the previous unused one, without touching other patients", async () => {
    const d = await db();
    const first = await issueActivationCode(d, patient, { now: day(1) });
    const others = await issueActivationCode(d, other, { now: day(1) });
    const second = await issueActivationCode(d, patient, { now: day(2) });
    expect(await reason(redeemActivationCode(d, first.code, day(2)))).toBe("expired");
    expect(await redeemActivationCode(d, second.code, day(2))).toBe(patient);
    expect(await redeemActivationCode(d, others.code, day(2))).toBe(other);
  });

  it("retries when a generated code already exists", async () => {
    const d = await db();
    const seq = [..."AAAAAAAA", ..."AAAAAAAA", ..."BBBBBBBB"].map((ch) => "ABCDEFGHJKMNPQRSTUVWXYZ23456789".indexOf(ch));
    const random = () => seq.shift()!;
    const a = await issueActivationCode(d, patient, { now: day(1), random });
    const b = await issueActivationCode(d, other, { now: day(1), random });
    expect(a.code).toBe("AAAA-AAAA");
    expect(b.code).toBe("BBBB-BBBB");
  });
});
