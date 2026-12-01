import { loadJson, phoneStore, saveJson, type KeyValueStore } from "./storage.js";

/**
 * Where an unfinished questionnaire waits on the phone (see QuestionnaireDraft). Persistent: it
 * survives closing the app, and is resumed for 24 h (flow.resumable decides).
 */
export const draftKey = (patientId: string, templateId: string) => `hk.zone-a.draft.${patientId}.${templateId}`;

export function createDraftStore(store: KeyValueStore = phoneStore) {
  return {
    load: (key: string) => loadJson(store, key),
    save: (key: string, value: unknown) => saveJson(store, key, value),
    clear: (key: string) => store.removeItem(key).catch(() => undefined),
  };
}

export const draftStore = createDraftStore();
