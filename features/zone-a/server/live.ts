import { EventEmitter } from "node:events";
import type { FastifyReply, FastifyRequest } from "fastify";

/**
 * Live updates for zone A, per patient. Only ids travel in events: screens refetch through the
 * normal routes, so access rules stay in one place and no medical content goes over the stream.
 */
export type LiveEvent =
  | { type: "response"; data: { templateId: string; entryId: string } }
  | { type: "questions"; data: { templateId: string } }
  /** A submission's summary is ready (written in the background after it arrives). */
  | { type: "summary"; data: { templateId: string; entryId: string } }
  /** core/safety raised an alert (e.g. crisis wording): the doctor's screens show it at once. */
  | { type: "alert"; data: { level: number; entryId: string } }
  /** A glucose reading was recorded. */
  | { type: "glucose"; data: { entryId: string } }
  /** A question for the doctor was asked or answered. */
  | { type: "patient-question"; data: { entryId: string } }
  /** The doctor changed the last appointment date. */
  | { type: "visit"; data: Record<string, never> }
  | { type: "labs"; data: { entryId: string } }
  | { type: "ra-setup"; data: Record<string, never> };

export class LiveBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(0); // one listener per open screen
  }

  publish(patientId: string, event: LiveEvent) {
    this.emitter.emit(patientId, event);
  }

  subscribe(patientId: string, fn: (e: LiveEvent) => void): () => void {
    this.emitter.on(patientId, fn);
    return () => this.emitter.off(patientId, fn);
  }

  listeners(patientId: string) {
    return this.emitter.listenerCount(patientId);
  }
}

export const HEARTBEAT_MS = 25_000;

/**
 * Opens a server-sent-events stream on this request and forwards the patient's events until it closes.
 * `stillActive` is asked at each heartbeat: once the session has ended (logout, password reset, expiry), the
 * stream closes instead of carrying on for a logged-out screen.
 */
export function streamEvents(
  req: FastifyRequest,
  reply: FastifyReply,
  bus: LiveBus,
  patientId: string,
  heartbeatMs = HEARTBEAT_MS,
  stillActive: () => Promise<boolean> = async () => true,
) {
  reply.hijack();
  const raw = reply.raw;
  raw.writeHead(200, {
    ...(reply.getHeaders() as Record<string, string>), // keeps the CORS headers already set
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });
  raw.write("event: ready\ndata: {}\n\n"); // lets screens show they are live
  const unsubscribe = bus.subscribe(patientId, (e) => raw.write(`event: ${e.type}\ndata: ${JSON.stringify(e.data)}\n\n`));
  const close = () => {
    clearInterval(beat);
    unsubscribe();
  };
  const beat = setInterval(() => {
    stillActive().then(
      (ok) => {
        if (ok) raw.write(": ping\n\n");
        else {
          close();
          raw.end();
        }
      },
      () => raw.write(": ping\n\n"), // a failed check (database busy) keeps the stream; the next beat asks again
    );
  }, heartbeatMs);
  req.raw.on("close", close);
  raw.on("error", close);
}
