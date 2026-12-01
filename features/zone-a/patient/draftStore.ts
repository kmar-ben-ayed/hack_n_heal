import { Platform } from "react-native";

/**
 * Where an unfinished questionnaire waits on the phone (see QuestionnaireDraft). On the web it uses
 * localStorage; on phones it is kept in memory for now, so it survives leaving the screen but not
 * closing the app. Persistent phone storage comes with the caching step.
 */
const memory = new Map<string, string>();
const web = () => (Platform.OS === "web" ? globalThis.localStorage : undefined);

export const draftKey = (patientId: string, templateId: string) => `hk.zone-a.draft.${patientId}.${templateId}`;

export const draftStore = {
  load(key: string): unknown {
    const raw = web()?.getItem(key) ?? memory.get(key) ?? null;
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },
  save(key: string, value: unknown) {
    const raw = JSON.stringify(value);
    const store = web();
    if (store) store.setItem(key, raw);
    else memory.set(key, raw);
  },
  clear(key: string) {
    web()?.removeItem(key);
    memory.delete(key);
  },
};
