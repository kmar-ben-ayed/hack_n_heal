import { z } from "zod";
import { ZoneId } from "./ids.js";

/**
 * What the patient's phone shows outside the app: reminders that ring at a planned time, and cards pinned to
 * the notification area (for example the steroid emergency card, readable on the lock screen).
 * Each zone builds its own items from what the doctor wrote, already in the patient's language; the app only
 * schedules them. No item ever holds advice or a computed number.
 */
export const PhoneReminder = z.object({
  /** Stable id, so the same reminder is replaced, never doubled. */
  id: z.string().min(1).max(160),
  zone: ZoneId,
  at: z.string().datetime(),
  title: z.string().min(1).max(80),
  body: z.string().min(1).max(240),
});
export type PhoneReminder = z.infer<typeof PhoneReminder>;

export const PinnedCard = z.object({
  id: z.string().min(1).max(80),
  zone: ZoneId,
  title: z.string().min(1).max(80),
  body: z.string().min(1).max(600),
  /** Core adds the doctor's and the secretary's numbers (from "Mon cabinet") under the body. */
  careTeam: z.boolean().default(false),
});
export type PinnedCard = z.input<typeof PinnedCard>;

export interface PhoneItems {
  reminders: PhoneReminder[];
  pinned: PinnedCard[];
}

/** GET /core/me/phone: everything to schedule from `from` to `until`. */
export interface PhoneResponse extends PhoneItems {
  from: string;
  until: string;
}

/** How many days ahead the phone schedules (iOS keeps at most 64 pending notifications). */
export const PHONE_DAYS = 3;
