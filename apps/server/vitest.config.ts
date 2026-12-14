import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // PGlite(WASM PostgreSQL) 초기화에 몇 초 걸린다
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
