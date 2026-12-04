import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { LiveBus, streamEvents } from "../server/live.js";

const app = Fastify();
afterEach(async () => app.close());

describe("live stream", () => {
  it("closes at the next heartbeat once the session has ended", async () => {
    const bus = new LiveBus();
    let active = true;
    app.get("/events", async (req, reply) => streamEvents(req, reply, bus, "p1", 20, async () => active));
    const base = await app.listen({ port: 0, host: "127.0.0.1" });
    const res = await fetch(`${base}/events`);
    const reader = res.body!.getReader();
    const text = new TextDecoder();
    expect(text.decode((await reader.read()).value)).toContain("event: ready");
    expect(bus.listeners("p1")).toBe(1);

    active = false; // logout
    let done = false;
    for (let i = 0; i < 20 && !done; i++) done = (await reader.read()).done;
    expect(done).toBe(true);
    expect(bus.listeners("p1")).toBe(0);
  });
});
