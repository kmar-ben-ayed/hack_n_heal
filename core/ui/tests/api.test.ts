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
