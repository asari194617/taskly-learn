import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3472";

export default defineConfig({
  testDir: "./tests/e2e",
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  reporter: "list",
  globalTeardown: "./tests/e2e/coverage.ts",
  use: {
    baseURL,
    browserName: "chromium",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      name: "Go API",
      command: "go run ./cmd/learn",
      cwd: "..",
      url: "http://127.0.0.1:3473/healthz",
      timeout: 120_000,
      env: {
        LISTEN_ADDR: "127.0.0.1:3473",
        APP_ENV: "test",
        LEARN_ORIGIN_TOKEN: "",
        OPENAI_API_KEY: "",
        GEMINI_API_KEY: "",
        GEMINI_MAX_CHARS: "80",
        DISCORD_WEBHOOK_URL: "",
        DD_DOGSTATSD_URL: "",
        SENTRY_DSN: "",
      },
    },
    {
      name: "Next.js export",
      command: "node tests/e2e/serve.mjs",
      url: baseURL,
    },
  ],
});
