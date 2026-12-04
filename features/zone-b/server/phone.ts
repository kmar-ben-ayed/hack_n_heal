import type { JournalStore } from "@hk/journal";
import type { PhoneItems, PhonePatient, PhoneReminder } from "@hk/contracts";
import { addDays, dayOf, dosesOn, latestRecords, slotInstant } from "../domain/schedule.js";
import { tb } from "../i18n/index.js";
import { pinnedCard } from "./card.js";
import { planVersions, recordEntries } from "./routes.js";

/**
 * What zone B puts on the patient's phone (via GET /core/me/phone):
 * - with "b.reminders" on: one reminder per planned intake not answered yet, at the doctor's time, with the
 *   doctor's drug name and dose (the taper step's dose on that day). Nothing else, no advice.
 * - with "b.emergency-card" on and the patient's choice: the steroid card pinned to the lock screen.
 */
export async function phoneItems(journal: JournalStore, patient: PhonePatient, from: Date, until: Date): Promise<PhoneItems> {
  const reminders: PhoneReminder[] = [];
  if (patient.modules.includes("b.reminders")) {
    const [versions, records] = await Promise.all([planVersions(journal, patient.id), recordEntries(journal, patient.id)]);
    const latest = latestRecords(records);
    const last = dayOf(until.toISOString());
    for (let d = dayOf(from.toISOString()); d <= last; d = addDays(d, 1)) {
      for (const dose of dosesOn(versions, latest, d)) {
        const at = slotInstant(dose.slot);
        if (dose.status !== "unrecorded" || at <= from.toISOString() || at > until.toISOString()) continue;
        reminders.push({
          id: `b|${dose.medicationId}|${dose.slot}`,
          zone: "zone-b",
          at,
          title: tb(patient.locale, "b.notify.title", { time: dose.slot.slice(11) }),
          body: tb(patient.locale, "b.notify.body", { name: dose.name, dose: dose.dose }),
        });
      }
    }
  }
  const card = patient.modules.includes("b.emergency-card") ? await pinnedCard({ journal }, patient.id, from) : null;
  return { reminders, pinned: card ? [card] : [] };
}
