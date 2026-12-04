import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { color, radius, space, type PatientScreenProps } from "@hk/ui";
import { Button, Card, Tag, TextField, Txt, type PatientUi } from "@hk/ui/native";
import { ClockTime, SLOTS, type GoalsResponse, type MealInput, type MealRecord, type MealSlot } from "../contracts.js";
import { atTunisianHour, dayOf } from "../domain/day.js";
import { tc } from "../i18n/index.js";
import { Chip, ErrorCard, useLoad, useUi, Wrap } from "./parts.js";
import { pickPhoto } from "./pickPhoto.js";

/** One food as the patient wrote it: the contract keeps each under 80 characters. */
const PART_MAX = 80;

const pad = (n: number) => String(n).padStart(2, "0");
/** The phone's clock, "13:05" (the patient's phone is on Tunisian time). */
const clockNow = () => {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** The Tunisian clock time of an instant. */
const clockOf = (iso: string) => new Date(Date.parse(iso) + 3_600_000).toISOString().slice(11, 16);
const instantOf = (day: string, t: string) => atTunisianHour(day, (Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))) / 60);
/** "couscous au poulet, une orange" -> two foods, as written. */
const partsOf = (text: string) => text.split(/[\n,;]+/).map((p) => p.trim()).filter(Boolean);
/** Rows follow the reading direction; `direction` is pinned so the web page's dir=rtl does not flip them twice. */
const row = (ui: PatientUi) => ({ direction: "ltr" as const, flexDirection: ui.rtl ? ("row-reverse" as const) : ("row" as const) });

type Photo = { mime: "image/jpeg"; dataBase64: string };

/**
 * Today's meals on the diet page, one card per meal the doctor set: the doctor's time, the time the patient ate, and
 * what they ate, typed in their own words, as a photo, or both. The doctor reads the words and looks
 * at the photo; the app does not analyse either, compare the times, or judge the meal.
 */
export function MealBoard({ ctx, api, onSaved }: Pick<PatientScreenProps, "ctx" | "api"> & { onSaved?: () => void }) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const young = ctx.patient.ageBand === "child" || ctx.patient.ageBand === "teen";
  const child = ctx.patient.ageBand === "child";
  const recent = useLoad<MealRecord[]>(api, "/zone-c/meals");
  const rhythm = useLoad<{ slots: MealSlot[] }>(api, "/zone-c/meal-slots");
  const plan = useLoad<GoalsResponse>(api, "/zone-c/goals");
  const slots = rhythm.data?.slots ?? SLOTS.usual;
  const planned = new Map((plan.data?.mealTimes ?? []).map((m) => [m.slot, m.time]));

  const [extra, setExtra] = useState<MealSlot[]>([]);
  const [open, setOpen] = useState<MealSlot | null>(null);
  const [time, setTime] = useState("");
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [photoProblem, setPhotoProblem] = useState(false);
  const [salt, setSalt] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"sent" | "removed" | "error" | null>(null);

  // The doctor's meals, by their time. With no time set, the meals of the rhythm.
  const base = planned.size ? [...planned.keys()] : slots;
  const cards = [...base, ...extra.filter((s) => !base.includes(s))].sort((a, b) => (planned.get(a) ?? "99").localeCompare(planned.get(b) ?? "99"));
  const others = slots.filter((s) => !cards.includes(s));

  const today = dayOf(new Date().toISOString());
  const loggedOn = (s: MealSlot) => (recent.data ?? []).filter((m) => m.slot === s && dayOf(m.eatenAt) === today).reverse();
  const written = (m: MealRecord) => m.items.map((i) => ("freeText" in i ? i.freeText : i.foodId)).join(", ");

  const parts = partsOf(text);
  const timeOk = ClockTime.safeParse(time).success && Date.parse(instantOf(today, time)) <= Date.now();
  const textOk = parts.length <= 20 && parts.every((p) => p.length <= PART_MAX);
  const ready = (parts.length > 0 || !!photo) && textOk && (young || timeOk);

  const start = (s: MealSlot) => {
    const p = planned.get(s);
    setNotice(null);
    setOpen(s);
    setTime(p && p <= clockNow() ? p : clockNow());
    setText("");
    setPhoto(null);
    setPhotoProblem(false);
    setSalt(false);
  };

  async function takePhoto() {
    const r = await pickPhoto();
    if (r.ok) setPhoto({ mime: r.mime, dataBase64: r.dataBase64 });
    setPhotoProblem(!r.ok && r.reason !== "canceled");
  }

  async function remove(entryId: string) {
    setNotice(null);
    try {
      await api.post("/zone-c/meals/cancel", { entryId });
      setRemoving(null);
      setNotice("removed");
      void recent.reload();
      onSaved?.();
    } catch {
      setNotice("error");
    }
  }

  async function save(slot: MealSlot) {
    setBusy(true);
    setNotice(null);
    try {
      const photoRef = photo ? (await api.post<{ photoId: string }>("/zone-c/meal-photos", photo)).photoId : null;
      const eatenAt = young ? new Date().toISOString() : instantOf(today, time);
      const body: MealInput = { eatenAt, slot, items: parts.map((p) => ({ freeText: p })), sharedPlate: false, saltAddedAtTable: salt, photoRef };
      await api.post("/zone-c/meals", body);
      setOpen(null);
      setNotice("sent");
      void recent.reload();
      onSaved?.();
    } catch {
      setNotice("error");
    } finally {
      setBusy(false);
    }
  }

  const editor = (slot: MealSlot) => (
    <View style={styles.editor}>
      {!young && (
        <View style={{ maxWidth: ui.fs(200) }}>
          <TextField
            ui={ui}
            label={tc(locale, "c.meal.taken-at")}
            error={time.length === 5 && !timeOk ? tc(locale, "c.meal.time-bad") : null}
            value={time}
            onChangeText={(t) => setTime(t.replace(/[^\d:]/g, "").slice(0, 5))}
            maxLength={5}
            inputMode="numeric"
          />
        </View>
      )}

      <TextField
        ui={ui}
        label={tc(locale, "c.meal.what")}
        placeholder={tc(locale, "c.meal.what-example")}
        error={textOk ? null : tc(locale, "c.meal.text-long")}
        value={text}
        onChangeText={setText}
        multiline
        maxLength={400}
      />

      {photo ? (
        <View style={[row(ui), styles.photoRow]}>
          <Image source={{ uri: `data:${photo.mime};base64,${photo.dataBase64}` }} style={[styles.photo, { width: ui.fs(96), height: ui.fs(96) }]} accessibilityLabel={tc(locale, "c.meal.photo-tag")} />
          <View style={{ flex: 1, gap: space.xs }}>
            <Button ui={ui} variant="secondary" label={tc(locale, "c.meal.photo-again")} onPress={takePhoto} />
            <Button ui={ui} variant="ghost" label={tc(locale, "c.meal.photo-remove")} onPress={() => setPhoto(null)} />
          </View>
        </View>
      ) : (
        <Button ui={ui} variant="secondary" label={tc(locale, "c.meal.photo")} onPress={takePhoto} />
      )}
      {photoProblem && <Txt ui={ui} tone="danger">{tc(locale, "c.meal.photo-problem")}</Txt>}

      {!child && <Chip ui={ui} role="checkbox" label={tc(locale, "c.meal.salt")} on={salt} onPress={() => setSalt((v) => !v)} />}

      <View style={[row(ui), styles.actions]}>
        <View style={{ flex: 1 }}>
          <Button ui={ui} label={tc(locale, "c.save")} onPress={() => save(slot)} busy={busy} disabled={!ready} />
        </View>
        <Button ui={ui} variant="ghost" label={tc(locale, "c.meal.close")} onPress={() => setOpen(null)} />
      </View>
    </View>
  );

  return (
    <>
      <Txt ui={ui} variant="h2" serif>{tc(locale, "c.diet.meals")}</Txt>
      {!recent.data && <Txt ui={ui} tone="muted">{tc(locale, recent.failed ? "c.error" : "c.loading")}</Txt>}
      {notice === "sent" && (
        <Card>
          <Txt ui={ui} variant="label" accessibilityRole="alert">{tc(locale, "c.saved")}</Txt>
          {!child && <Txt ui={ui}>{tc(locale, "c.meal.sent")}</Txt>}
        </Card>
      )}
      {notice === "removed" && <Txt ui={ui} accessibilityRole="alert">{tc(locale, "c.meal.removed")}</Txt>}

      <View style={[row(ui), styles.board]}>
        {cards.map((s) => {
          const logged = loggedOn(s);
          const p = planned.get(s);
          return (
            <View key={s} style={[styles.card, open === s && styles.cardOpen, { minWidth: ui.fs(220) }]}>
              <View style={[row(ui), styles.head]}>
                <Txt ui={ui} variant="h3" serif style={{ flex: 1 }}>{tc(locale, `c.meal.${s}`)}</Txt>
                {p && <Txt ui={ui} variant="small" tone="inkSoft">{tc(locale, "c.meal.planned", { time: p })}</Txt>}
              </View>

              {logged.map((m) => (
                <View key={m.entryId} style={[row(ui), styles.logged]}>
                  <View style={{ flex: 1, gap: space.xxs }}>
                    <Txt ui={ui} variant="label">{tc(locale, "c.meal.noted-at", { time: clockOf(m.eatenAt) })}</Txt>
                    {m.items.length > 0 && <Txt ui={ui}>{written(m)}</Txt>}
                    {m.photoRef && <Tag ui={ui} text={tc(locale, "c.meal.photo-tag")} />}
                  </View>
                  {/* Two taps: nothing is removed by accident. Not offered to children. */}
                  {!child && (
                    <Button
                      ui={ui}
                      variant="ghost"
                      label={tc(locale, removing === m.entryId ? "c.meal.cancel-confirm" : "c.meal.remove")}
                      onPress={() => (removing === m.entryId ? remove(m.entryId) : setRemoving(m.entryId))}
                    />
                  )}
                </View>
              ))}

              {open === s ? (
                editor(s)
              ) : (
                <Button ui={ui} variant={logged.length ? "secondary" : "primary"} label={tc(locale, logged.length ? "c.meal.note-more" : "c.meal.note")} onPress={() => start(s)} />
              )}
            </View>
          );
        })}
      </View>

      {others.length > 0 && (
        <Wrap ui={ui}>
          {others.map((s) => (
            <Chip
              key={s}
              ui={ui}
              role="button"
              label={`+ ${tc(locale, `c.meal.${s}`)}`}
              on={false}
              onPress={() => {
                setExtra((list) => [...list, s]);
                start(s);
              }}
            />
          ))}
        </Wrap>
      )}

      {notice === "error" && <ErrorCard ui={ui} />}
    </>
  );
}

const styles = StyleSheet.create({
  board: { flexWrap: "wrap", gap: space.md },
  card: { flexGrow: 1, flexBasis: 0, gap: space.sm, padding: space.md, borderWidth: 1, borderColor: color.line, borderRadius: radius.card, backgroundColor: color.surface },
  cardOpen: { flexBasis: "100%", borderColor: color.primary },
  head: { alignItems: "baseline", gap: space.sm },
  logged: { alignItems: "center", gap: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: color.line },
  editor: { gap: space.md },
  photoRow: { alignItems: "center", gap: space.md },
  photo: { borderRadius: radius.card, backgroundColor: color.line },
  actions: { alignItems: "center", gap: space.sm },
});
