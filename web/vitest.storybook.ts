import path from "node:path";
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// More info at: https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon
export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      include: ["src/components/**/*.tsx"],
      exclude: ["**/*.stories.*"],
      reporter: ["text", "json-summary"],
      reportsDirectory: "coverage/storybook",
      thresholds: { lines: 80, statements: 80, branches: 80, functions: 80 },
    },
    projects: [
      {
        extends: true,
        optimizeDeps: {
          include: [
            "@openameba/spindle-ui/Button",
            "@openameba/spindle-ui/LinkButton",
            "@openameba/spindle-ui/Table",
            "lucide-react",
          ],
        },
        plugins: [
          // The plugin will run tests for the stories defined in your Storybook config
          // See options at: https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon#storybooktest
          storybookTest({ configDir: path.join(import.meta.dirname, ".storybook") }),
        ],
        test: {
          name: "storybook",
          setupFiles: ["./.storybook/vitest.setup.ts"],
          browser: {
            enabled: true,
            headless: true,
            instances: (["light", "dark"] as const).map((colorScheme) => ({
              browser: "chromium" as const,
              name: `storybook-${colorScheme}`,
              provider: playwright({ contextOptions: { colorScheme } }),
            })),
          },
        },
      },
    ],
  },
});
