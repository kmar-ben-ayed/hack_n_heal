import { QuestionnaireResponse, type TemplateId } from "../contracts.js";
import { loadJson, saveJson, type KeyValueStore } from "./storage.js";

/**
 * Completed questionnaires that could not be sent (no network). They wait on the phone and are sent
 * when the connection returns. The server stores each session once, so resending is safe.
 */
export interface Pending {
  templateId: TemplateId;
  response: QuestionnaireResponse;
}

export const outboxKey = (patientId: string) => `hk.zone-a.outbox.${patientId}`;

export async function pendingResponses(store: KeyValueStore, patientId: string): Promise<Pending[]> {
  const raw = await loadJson(store, outboxKey(patientId));
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((p) => {
    const r = QuestionnaireResponse.safeParse(p?.response);
    return r.success ? [{ templateId: r.data.templateId, response: r.data }] : [];
  });
}

export async function enqueue(store: KeyValueStore, patientId: string, item: Pending): Promise<void> {
  const all = (await pendingResponses(store, patientId)).filter((p) => p.response.sessionId !== item.response.sessionId);
  await saveJson(store, outboxKey(patientId), [...all, item]);
}

/** Error shape thrown by the zone API helper: status 0 = no network. */
interface ApiFailure {
  status?: number;
}

/**
 * Sends what is waiting, oldest first. Stops at the first network or server error (try again later);
 * drops one the server refuses for good (4xx, e.g. an old questionnaire version). Returns counts.
 */
export async function flushOutbox(
  store: KeyValueStore,
  patientId: string,
  post: (p: Pending) => Promise<unknown>,
): Promise<{ sent: number; dropped: number; left: number }> {
  const queue = await pendingResponses(store, patientId);
  let sent = 0;
  let dropped = 0;
  while (queue.length) {
    try {
      await post(queue[0]!);
      sent++;
    } catch (e) {
      const status = (e as ApiFailure)?.status ?? 0;
      if (status === 0 || status >= 500) break;
      dropped++;
    }
    queue.shift();
    await saveJson(store, outboxKey(patientId), queue);
  }
  return { sent, dropped, left: queue.length };
}
