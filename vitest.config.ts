import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["tests/pi-*.test.ts", "tests/core.test.ts", "node_modules/**"],
  },
});
