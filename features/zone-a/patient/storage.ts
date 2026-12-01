import AsyncStorage from "@react-native-async-storage/async-storage";

/** Key-value storage on the phone (AsyncStorage; localStorage on the web). Injected in tests. */
export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export const phoneStore: KeyValueStore = AsyncStorage;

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
