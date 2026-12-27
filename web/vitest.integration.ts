import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    environment: "jsdom",
    include: ["tests/integration/**/*.test.tsx"],
    coverage: {
      provider: "v8",
      include: [
        "src/lib/**/*.ts",
        "src/app/**/page.tsx",
        "src/app/**/_components/**/*.tsx",
        "src/components/**/*.tsx",
      ],
      exclude: ["**/*.stories.*"],
      reporter: ["text", "json-summary"],
      reportsDirectory: "coverage/integration",
      thresholds: { lines: 80, statements: 80, branches: 80, functions: 80 },
    },
  },
});
