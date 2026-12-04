/** Key-value storage on the phone. Injected in tests. */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/**
 * Web: localStorage directly. Phones: AsyncStorage, loaded on first use only, because its web build
 * breaks under Metro with pnpm (its merge-options import resolves to undefined). Metro runs a module
 * only when it is first required, so the web never executes it.
 */
function backend(): KeyValueStore {
  const ls = (globalThis as { localStorage?: Storage }).localStorage;
  if (ls) {
    return {
      getItem: async (k) => ls.getItem(k),
      setItem: async (k, v) => ls.setItem(k, v),
      removeItem: async (k) => ls.removeItem(k),
    };
  }
  return require("@react-native-async-storage/async-storage").default as KeyValueStore;
}

let resolved: KeyValueStore | undefined;
const store = () => (resolved ??= backend());

export const phoneStore: KeyValueStore = {
  getItem: (k) => store().getItem(k),
  setItem: (k, v) => store().setItem(k, v),
  removeItem: (k) => store().removeItem(k),
};

export async function loadJson(store: KeyValueStore, key: string): Promise<unknown> {
  try {
    const raw = await store.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function saveJson(store: KeyValueStore, key: string, value: unknown): Promise<void> {
  try {
    await store.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable: the app keeps working without the cache */
  }
}

/** What zone A keeps on the phone: drafts, history copies. The outbox (answers not sent yet) is kept apart. */
export const ZONE_A_PREFIX = "hk.zone-a.";
const OUTBOX_PREFIX = "hk.zone-a.outbox.";

/**
 * On logout: removes zone A's drafts and history copies from this device, so the next person on a shared
 * phone or browser finds none of them. Answers not sent yet (the outbox) stay: deleting them would lose what
 * the patient reported; they are sent at the patient's next login.
 */
export async function clearZoneACaches(): Promise<number> {
  const ls = (globalThis as { localStorage?: Storage }).localStorage;
  const drop = (k: string) => k.startsWith(ZONE_A_PREFIX) && !k.startsWith(OUTBOX_PREFIX);
  try {
    if (ls) {
      const keys = Array.from({ length: ls.length }, (_, i) => ls.key(i)).filter((k): k is string => !!k && drop(k));
      keys.forEach((k) => ls.removeItem(k));
      return keys.length;
    }
    const as = require("@react-native-async-storage/async-storage").default as {
      getAllKeys(): Promise<readonly string[]>;
      multiRemove(keys: readonly string[]): Promise<void>;
    };
    const keys = (await as.getAllKeys()).filter(drop);
    if (keys.length) await as.multiRemove(keys);
    return keys.length;
  } catch {
    return 0; // storage unavailable: nothing to clear
  }
}
