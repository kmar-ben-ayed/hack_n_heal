import { describe, expect, it } from "vitest";
import { createZoneApi, ZoneApiError } from "../src/index.js";

const fakeFetch = (status: number, body: unknown) => {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => (calls.push({ url, init }), new Response(JSON.stringify(body), { status }))) as unknown as typeof fetch;
  return { f, calls };
};

describe("zone API helper", () => {
  it("adds the token and JSON body", async () => {
    const { f, calls } = fakeFetch(200, { ok: 1 });
    const api = createZoneApi("http://api.test/", async () => "tok", f);
    expect(await api.post("/zone-a/x", { a: 1 })).toEqual({ ok: 1 });
    expect(calls[0]!.url).toBe("http://api.test/zone-a/x");
    expect(calls[0]!.init.headers).toEqual({ "content-type": "application/json", authorization: "Bearer tok" });
    expect(calls[0]!.init.body).toBe('{"a":1}');
  });

  it("turns errors into ZoneApiError with the server's code", async () => {
    const api = createZoneApi("http://api.test", () => null, fakeFetch(403, { error: "module-disabled" }).f);
    await expect(api.get("/zone-a/x")).rejects.toEqual(new ZoneApiError(403, "module-disabled"));
    const down = createZoneApi("http://api.test", () => null, (async () => Promise.reject(new Error("offline"))) as unknown as typeof fetch);
    await expect(down.get("/x")).rejects.toMatchObject({ status: 0, code: "network" });
  });
});

describe("live events", () => {
  it("parses server-sent events, ignoring heartbeats, keeping the unfinished part", async () => {
    const { parseSse } = await import("../src/index.js");
    const { events, rest } = parseSse(': ping\n\nevent: response\ndata: {"entryId":"e1"}\n\nevent: que');
    expect(events).toEqual([{ type: "response", data: { entryId: "e1" } }]);
    expect(rest).toBe("event: que");
  });

  it("streams events with the token, and stops cleanly", async () => {
    const enc = new TextEncoder();
    let seenAuth = "";
    const f = (async (_url: string, init: RequestInit) => {
      seenAuth = (init.headers as Record<string, string>).authorization ?? "";
      const body = new ReadableStream({
        start(c) {
          c.enqueue(enc.encode('event: changed\ndata: {"n":1}\n\n'));
        },
      });
      return new Response(body, { status: 200 });
    }) as unknown as typeof fetch;
    const api = createZoneApi("http://api.test", () => "tok", f);
    const got: unknown[] = [];
    const stop = api.events("/zone-a/events", (e) => got.push(e));
    await new Promise((r) => setTimeout(r, 30));
    stop();
    expect(seenAuth).toBe("Bearer tok");
    expect(got).toEqual([{ type: "changed", data: { n: 1 } }]);
  });

  it("falls back to polling where the response cannot be streamed", async () => {
    const f = (async () => ({ ok: true, status: 200, body: null }) as unknown as Response) as unknown as typeof fetch;
    const got: string[] = [];
    const stop = createZoneApi("http://api.test", () => null, f).events("/x", (e) => got.push(e.type), { pollMs: 10 });
    await new Promise((r) => setTimeout(r, 35));
    stop();
    expect(got.length).toBeGreaterThanOrEqual(2);
    expect(new Set(got)).toEqual(new Set(["poll"]));
  });
});
