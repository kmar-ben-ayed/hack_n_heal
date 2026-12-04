import { AppState, Platform } from "react-native";
import * as Notifications from "expo-notifications";
import type { PhoneResponse } from "@hk/contracts";
import { setPhoneNotifier } from "@hk/ui/native";

/**
 * The phone side of GET /core/me/phone: reminders that ring at the doctor's times, and cards pinned to the
 * notification area so they can be read on the lock screen (the steroid card). Each refresh replaces
 * everything this app scheduled, so nothing is doubled and a dose answered in the app no longer rings.
 * Local notifications only: nothing goes through a push server. In a browser nothing is registered.
 */
const CARD = "hk-card-";
const REMINDERS_CHANNEL = "reminders";
const CARD_CHANNEL = "card";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

async function channels() {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(REMINDERS_CHANNEL, {
    name: "Rappels de médicaments · تذكير الأدوية",
    importance: Notifications.AndroidImportance.HIGH,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationChannelAsync(CARD_CHANNEL, {
    name: "Carte corticoïdes · بطاقة الكورتيزون",
    importance: Notifications.AndroidImportance.DEFAULT,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    sound: null,
    enableVibrate: false,
  });
}

async function allowed(ask: boolean): Promise<boolean> {
  const now = await Notifications.getPermissionsAsync();
  if (now.granted || !ask || !now.canAskAgain) return now.granted;
  return (await Notifications.requestPermissionsAsync()).granted;
}

async function apply(data: PhoneResponse) {
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const r of data.reminders) {
    await Notifications.scheduleNotificationAsync({
      identifier: r.id,
      content: { title: r.title, body: r.body, sound: true, data: { zone: r.zone } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(r.at), channelId: REMINDERS_CHANNEL },
    });
  }
  const keep = new Set(data.pinned.map((c) => CARD + c.id));
  for (const shown of await Notifications.getPresentedNotificationsAsync()) {
    const id = shown.request.identifier;
    if (id.startsWith(CARD) && !keep.has(id)) await Notifications.dismissNotificationAsync(id);
  }
  for (const c of data.pinned) {
    await Notifications.scheduleNotificationAsync({
      identifier: CARD + c.id,
      content: { title: c.title, body: c.body, sticky: true, autoDismiss: false, sound: false, data: { zone: c.zone } },
      trigger: Platform.OS === "android" ? { channelId: CARD_CHANNEL } : null,
    });
  }
}

/** Removes every reminder and card this app put on the phone (logout). */
export async function clearPhone() {
  if (Platform.OS === "web") return;
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => undefined);
  await Notifications.dismissAllNotificationsAsync().catch(() => undefined);
}

/**
 * Registers the phone notifier for zone screens and refreshes when the app comes back to the front.
 * `load` returns null when nobody is logged in.
 */
export function registerPhone(load: () => Promise<PhoneResponse | null>) {
  if (Platform.OS === "web") return;
  let running: Promise<void> | null = null;
  const refresh = () =>
    (running ??= (async () => {
      try {
        await channels();
        if (!(await allowed(true))) return;
        const data = await load();
        if (data) await apply(data);
      } finally {
        running = null;
      }
    })());
  setPhoneNotifier({ allowed: () => allowed(false), refresh });
  AppState.addEventListener("change", (s) => {
    if (s === "active") void refresh().catch(() => undefined);
  });
}
