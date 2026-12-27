import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["tests/unit/**/*.test.ts", "worker/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/lib/**/*.ts", "worker/index.ts"],
      reporter: ["text", "json-summary"],
      reportsDirectory: "coverage/unit",
      thresholds: { lines: 80, statements: 80, branches: 80, functions: 80 },
    },
  },
});
