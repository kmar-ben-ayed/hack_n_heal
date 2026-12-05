import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

const KEY = "hk.patient.token";

/** Keeps the patient session token: secure storage on phones, localStorage on web. */
export const tokenStore = {
  async get(): Promise<string | null> {
    if (Platform.OS === "web") return globalThis.localStorage?.getItem(KEY) ?? null;
    return SecureStore.getItemAsync(KEY);
  },
  async set(token: string) {
    if (Platform.OS === "web") globalThis.localStorage?.setItem(KEY, token);
    else await SecureStore.setItemAsync(KEY, token);
  },
  async clear() {
    if (Platform.OS === "web") globalThis.localStorage?.removeItem(KEY);
    else await SecureStore.deleteItemAsync(KEY);
  },
};

const EASY_KEY = "hk.patient.easy";

/** Easy mode (big pictures, everything read aloud), chosen on this phone. Not a secret: plain storage is fine. */
export const easyModeStore = {
  async get(): Promise<boolean> {
    if (Platform.OS === "web") return globalThis.localStorage?.getItem(EASY_KEY) === "on";
    return (await SecureStore.getItemAsync(EASY_KEY)) === "on";
  },
  async set(on: boolean) {
    if (Platform.OS === "web") globalThis.localStorage?.setItem(EASY_KEY, on ? "on" : "off");
    else await SecureStore.setItemAsync(EASY_KEY, on ? "on" : "off");
  },
};
