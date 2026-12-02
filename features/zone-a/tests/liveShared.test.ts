import { describe, expect, it } from "vitest";
import type { ZoneApi, ZoneEvent } from "@hk/ui";
import { subscribeLive } from "../liveShared.js";

function fakeApi() {
  const opened: { path: string; emit: (e: ZoneEvent) => void; stopped: boolean }[] = [];
  const api = {
    events: (path: string, on: (e: ZoneEvent) => void) => {
      const s = { path, emit: on, stopped: false };
      opened.push(s);
      return () => void (s.stopped = true);
    },
  } as unknown as ZoneApi;
  return { api, opened };
}

describe("shared live stream", () => {
  it("opens one connection per path for all listeners, and closes it with the last one", async () => {
    const { api, opened } = fakeApi();
    const a: string[] = [];
    const b: string[] = [];
    const stopA = subscribeLive(api, "/x", (e) => a.push(e.type));
    opened[0]!.emit({ type: "ready" });
    const stopB = subscribeLive(api, "/x", (e) => b.push(e.type));
    await Promise.resolve();
    opened[0]!.emit({ type: "response" });
    expect(opened).toHaveLength(1);
    expect(a).toEqual(["ready", "response"]);
    expect(b).toEqual(["ready", "response"]); // the latecomer still learns it is live
    stopA();
    expect(opened[0]!.stopped).toBe(false);
    stopB();
    expect(opened[0]!.stopped).toBe(true);
    subscribeLive(api, "/x", () => undefined);
    expect(opened).toHaveLength(2);
  });
});
