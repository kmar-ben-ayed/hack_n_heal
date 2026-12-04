import { defineConfig } from "vitest/config";

// API tests start a fresh in-memory Postgres (PGlite) per test: allow for a loaded CI machine, as the zones do.
export default defineConfig({ test: { testTimeout: 20_000, hookTimeout: 20_000 } });
