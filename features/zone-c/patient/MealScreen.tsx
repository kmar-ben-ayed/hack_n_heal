import { useState } from "react";
import { View } from "react-native";
import { AGE_THEMES, space, type PatientScreenProps } from "@hk/ui";
import { Button, Card, TextField, Txt } from "@hk/ui/native";
import { SLOTS, type MealSlot, type FoodOption, type MealInput, type MealItem, type MealRecord } from "../contracts.js";
import { atTunisianHour, dayBefore, dayOf } from "../domain/day.js";
import { pick, tc, type ZoneCStringKey } from "../i18n/index.js";
import { Chip, ErrorCard, formatDate, useLoad, useUi, Wrap, ZonePage } from "./parts.js";

const HOURS_AGO = [0, 1, 2, 4];
/** "Yesterday": the meal is dated at the usual time of its slot. Only the day and the slot matter to the doctor. */
const YESTERDAY = -1;
const SLOT_HOUR: Record<MealSlot, number> = { breakfast: 8, lunch: 13, snack: 16, dinner: 20, suhoor: 4, iftar: 19 };
const eatenAt = (hoursAgo: number, slot: MealSlot) =>
  hoursAgo === YESTERDAY ? atTunisianHour(dayBefore(dayOf(new Date().toISOString())), SLOT_HOUR[slot]) : new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
/** Shelves of the food list, in this order. "often" holds the foods most people note. */
const GROUPS = ["dish", "bread", "starch", "legume", "vegetable", "fruit", "protein", "dairy", "fat", "sweet", "drink", "condiment"];
const OFTEN = "often";
const shelfOf = (group: string) => (GROUPS.includes(group) ? group : "other");
/** Until the doctor's rhythm is loaded, and if it cannot be. */
const USUAL: MealSlot[] = SLOTS.usual;

/** The meal slot for a time of day: only a starting point, the patient can change it. */
const slotNow = (h: number, slots: MealSlot[]): MealSlot =>
  slots.includes("iftar") ? (h < 12 ? "suhoor" : h < 21 ? "iftar" : "snack") : (h < 11 ? "breakfast" : h < 16 ? "lunch" : h < 18 ? "snack" : "dinner");

/**
 * Logging a meal: foods with household portions, or repeating a recent meal. Children and teens get
 * the short food list, with no search and no options. With short questions (the senior band) the
 * same screen comes in three steps: which meal, what was eaten, how much. The app records; it does
 * not judge the meal.
 */
export function MealScreen({ ctx, api }: PatientScreenProps) {
  const ui = useUi(ctx);
  const { locale } = ui;
  const young = ctx.patient.ageBand === "child" || ctx.patient.ageBand === "teen";
  const child = ctx.patient.ageBand === "child";
  const stepped = AGE_THEMES[ctx.patient.ageBand].shortQuestions && !young;
  const foods = useLoad<FoodOption[]>(api, "/zone-c/foods");
  const recent = useLoad<MealRecord[]>(api, "/zone-c/meals");
  const rhythm = useLoad<{ slots: MealSlot[] }>(api, "/zone-c/meal-slots");
  const slots = rhythm.data?.slots ?? USUAL;
  const [chosen, setSlot] = useState<MealSlot | null>(null);
  const slot = chosen && slots.includes(chosen) ? chosen : slotNow(new Date().getHours(), slots);
  const [removing, setRemoving] = useState<string | null>(null);
  const [hoursAgo, setHoursAgo] = useState(0);
  const [items, setItems] = useState<MealItem[]>([]);
  const [query, setQuery] = useState("");
  const [shelf, setShelf] = useState(OFTEN);
  const [shared, setShared] = useState(false);
  const [salt, setSalt] = useState(false);
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"sent" | "removed" | "error" | null>(null);
  /** True when this part belongs on the current screen: always, unless the meal comes in steps. */
  const at = (n: number) => !stepped || step === n;

  const all = foods.data ?? [];
  const byId = new Map(all.map((f) => [f.id, f]));
  const label = (i: MealItem) => ("freeText" in i ? i.freeText : byId.has(i.foodId) ? pick(byId.get(i.foodId)!.name, locale) : i.foodId);
  const q = query.trim().toLowerCase();
  const shelves = [OFTEN, ...[...GROUPS, "other"].filter((g) => all.some((f) => shelfOf(f.group) === g))];
  const matches = all.filter((f) =>
    q ? [f.name.fr, f.name.ar, f.name["ar-TN"]].some((n) => n?.toLowerCase().includes(q)) : child || shelf === OFTEN ? f.simple : shelfOf(f.group) === shelf,
  );

  const change = (i: number, next: MealItem | null) => {
    setNotice(null);
    setItems((list) => list.flatMap((x, j) => (j !== i ? [x] : next ? [next] : [])));
  };
  const add = (item: MealItem) => {
    setNotice(null);
    setQuery("");
    setItems((list) => [...list, item]);
  };
  const repeat = (m: MealRecord) => {
    setNotice(null);
    setItems(m.items);
    setShared(m.sharedPlate);
    if (stepped) setStep(3);
  };

  async function remove(entryId: string) {
    setNotice(null);
    try {
      await api.post("/zone-c/meals/cancel", { entryId });
      setRemoving(null);
      setNotice("removed");
      void recent.reload();
    } catch {
      setNotice("error");
    }
  }

  async function save() {
    setBusy(true);
    setNotice(null);
    const body: MealInput = { eatenAt: eatenAt(hoursAgo, slot), slot, items, sharedPlate: shared, saltAddedAtTable: salt };
    try {
      await api.post("/zone-c/meals", body);
      setItems([]);
      setShared(false);
      setSalt(false);
      setHoursAgo(0);
      setStep(1);
      setNotice("sent");
      void recent.reload();
    } catch {
      setNotice("error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ZonePage ctx={ctx} title="c.meal.title" ready={!!foods.data} failed={foods.failed} onRetry={foods.reload}>
      {notice === "sent" && (
        <Card>
          <Txt ui={ui} variant="label" accessibilityRole="alert">{tc(locale, "c.saved")}</Txt>
          {!child && <Txt ui={ui}>{tc(locale, "c.meal.sent")}</Txt>}
        </Card>
      )}
      {notice === "removed" && <Txt ui={ui} accessibilityRole="alert">{tc(locale, "c.meal.removed")}</Txt>}
      {stepped && <Txt ui={ui} variant="small" tone="muted">{tc(locale, "c.meal.step", { n: step })}</Txt>}

      {at(1) && (
        <>
          <Txt ui={ui} variant="label">{tc(locale, "c.meal.slot")}</Txt>
          <Wrap ui={ui}>
            {slots.map((s) => <Chip key={s} ui={ui} label={tc(locale, `c.meal.${s}`)} on={slot === s} onPress={() => setSlot(s)} />)}
          </Wrap>
          {!young && (
            <>
              <Txt ui={ui} variant="label">{tc(locale, "c.meal.eaten-at")}</Txt>
              <Wrap ui={ui}>
                {[...HOURS_AGO, YESTERDAY].map((h) => (
                  <Chip key={h} ui={ui} label={h === YESTERDAY ? tc(locale, "c.meal.yesterday") : h ? tc(locale, "c.meal.ago", { h }) : tc(locale, "c.meal.now")} on={hoursAgo === h} onPress={() => setHoursAgo(h)} />
                ))}
              </Wrap>
            </>
          )}
        </>
      )}

      {at(2) && (
        <>
          {stepped && <Txt ui={ui} variant="label">{tc(locale, "c.meal.step-foods")}</Txt>}
          {!!recent.data?.length && items.length === 0 && (
            <Card>
              <Txt ui={ui} variant="h3">{tc(locale, "c.meal.repeat")}</Txt>
              {/* One line per meal: the date and the foods are the button. Seniors see the latest one only. */}
              {recent.data.slice(0, stepped ? 1 : 3).map((m) => (
                <View key={m.entryId} style={{ gap: space.xxs }}>
                  <Button ui={ui} variant="secondary" label={`${formatDate(m.eatenAt, locale)} · ${m.items.map(label).join(", ")}`} onPress={() => repeat(m)} />
                  {/* Two taps: nothing is removed by accident. Not offered to children. */}
                  {!child && (
                    <Button
                      ui={ui}
                      variant="ghost"
                      label={tc(locale, removing === m.entryId ? "c.meal.cancel-confirm" : "c.meal.cancel")}
                      accessibilityHint={`${formatDate(m.eatenAt, locale)} · ${m.items.map(label).join(", ")}`}
                      onPress={() => (removing === m.entryId ? remove(m.entryId) : setRemoving(m.entryId))}
                    />
                  )}
                </View>
              ))}
            </Card>
          )}

          {!child && <TextField ui={ui} label={tc(locale, "c.meal.search")} value={query} onChangeText={setQuery} maxLength={80} />}
          {!child && q === "" && (
            <>
              <Txt ui={ui} variant="label">{tc(locale, "c.meal.groups")}</Txt>
              <Wrap ui={ui}>
                {shelves.map((g) => <Chip key={g} ui={ui} label={tc(locale, `c.meal.group.${g}` as ZoneCStringKey)} on={shelf === g} onPress={() => setShelf(g)} />)}
              </Wrap>
            </>
          )}
          <Wrap ui={ui}>
            {matches.map((f) => (
              <Chip key={f.id} ui={ui} role="button" label={`+ ${pick(f.name, locale)}`} on={false} onPress={() => add({ foodId: f.id, measure: f.measures[0]!, count: 1 })} />
            ))}
          </Wrap>
          {q !== "" && (
            <>
              {matches.length === 0 && <Txt ui={ui} tone="muted">{tc(locale, "c.meal.no-match")}</Txt>}
              <Button ui={ui} variant="secondary" label={`${tc(locale, "c.meal.add-text")} : ${query.trim()}`} onPress={() => add({ freeText: query.trim() })} />
            </>
          )}
          {stepped && items.length > 0 && <Txt ui={ui} variant="label">{`${tc(locale, "c.meal.mine")} : ${items.map(label).join(", ")}`}</Txt>}
        </>
      )}

      {at(3) && items.length > 0 && (
        <Card>
          <Txt ui={ui} variant="h3">{tc(locale, "c.meal.mine")}</Txt>
          {items.map((item, i) => (
            <View key={i} style={{ gap: space.xs }}>
              <Txt ui={ui} variant="label">{"freeText" in item ? `« ${item.freeText} »` : `${label(item)} · ${locale === "fr" ? String(item.count).replace(".", ",") : item.count} ${tc(locale, `c.measure.${item.measure}`)}`}</Txt>
              <Wrap ui={ui}>
                {!("freeText" in item) && !child && (byId.get(item.foodId)?.measures ?? []).length > 1 &&
                  byId.get(item.foodId)!.measures.map((m) => (
                    <Chip key={m} ui={ui} label={tc(locale, `c.measure.${m}`)} on={item.measure === m} onPress={() => change(i, { ...item, measure: m })} />
                  ))}
                {!("freeText" in item) && (
                  <>
                    <Chip ui={ui} role="button" label={tc(locale, "c.meal.less")} on={false} onPress={() => change(i, { ...item, count: Math.max(0.5, item.count - 0.5) })} />
                    <Chip ui={ui} role="button" label={tc(locale, "c.meal.more")} on={false} onPress={() => change(i, { ...item, count: Math.min(20, item.count + 0.5) })} />
                  </>
                )}
                <Chip ui={ui} role="button" label={tc(locale, "c.meal.remove")} on={false} onPress={() => change(i, null)} />
              </Wrap>
            </View>
          ))}
          {!child && (
            <>
              <Chip ui={ui} role="checkbox" label={tc(locale, "c.meal.shared")} on={shared} onPress={() => setShared((v) => !v)} />
              <Chip ui={ui} role="checkbox" label={tc(locale, "c.meal.salt")} on={salt} onPress={() => setSalt((v) => !v)} />
            </>
          )}
          <Button ui={ui} label={tc(locale, "c.save")} onPress={save} busy={busy} disabled={items.length > 20} />
        </Card>
      )}

      {stepped && step < 3 && <Button ui={ui} label={tc(locale, "c.next")} onPress={() => setStep(step + 1)} disabled={step === 2 && items.length === 0} />}
      {stepped && step > 1 && <Button ui={ui} variant="secondary" label={tc(locale, "c.back")} onPress={() => setStep(step - 1)} />}
      {notice === "error" && <ErrorCard ui={ui} />}
    </ZonePage>
  );
}
