import type { ZoneApi, ZoneEvent } from "@hk/ui";

/**
 * One live connection per (API, stream path), shared by every screen and page that listens to it.
 * Browsers allow only 6 connections per server over HTTP/1.1: one stream per component (alerts,
 * overview, questionnaires, glucose...) used them all and every other request then hung.
 */
const streams = new WeakMap<ZoneApi, Map<string, { listeners: Set<(e: ZoneEvent) => void>; stop: () => void; ready: boolean }>>();

export function subscribeLive(api: ZoneApi, path: string, listener: (e: ZoneEvent) => void): () => void {
  let byPath = streams.get(api);
  if (!byPath) streams.set(api, (byPath = new Map()));
  let stream = byPath.get(path);
  if (!stream) {
    const listeners = new Set<(e: ZoneEvent) => void>();
    const entry = { listeners, stop: () => {}, ready: false };
    entry.stop = api.events(path, (e) => {
      if (e.type === "ready") entry.ready = true;
      listeners.forEach((l) => l(e));
    });
    stream = entry;
    byPath.set(path, stream);
  }
  stream.listeners.add(listener);
  // A screen joining an open stream still learns that it is live.
  if (stream.ready) queueMicrotask(() => listener({ type: "ready" }));
  const s = stream;
  return () => {
    s.listeners.delete(listener);
    if (s.listeners.size === 0) {
      s.stop();
      byPath!.delete(path);
    }
  };
}
