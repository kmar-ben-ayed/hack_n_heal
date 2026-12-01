import Fastify from "fastify";
import { zones } from "./zones.js";

const app = Fastify({ logger: true });
app.get("/health", async () => ({ ok: true, zones: zones.map((z) => z.id) }));
for (const z of zones) {
  if (z.apiRouter) await app.register(z.apiRouter as never, { prefix: `/${z.id}` });
}
await app.listen({ port: Number(process.env.API_PORT ?? 4000), host: "0.0.0.0" });
