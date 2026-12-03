import { defineConfig } from "vitest/config";

// API tests start a fresh in-memory Postgres (PGlite): allow for a loaded machine.
export default defineConfig({ test: { testTimeout: 20_000, hookTimeout: 20_000 } });
