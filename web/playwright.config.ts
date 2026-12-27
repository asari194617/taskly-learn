import { randomUUID } from "node:crypto";
import { defineConfig } from "@playwright/test";

const originToken = randomUUID();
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
      command: "go test ./integration -count=1 -run '^TestBrowserServer$'",
      cwd: "..",
      url: "http://127.0.0.1:3473/healthz",
      timeout: 120_000,
      env: {
        LEARN_BROWSER_TEST: "1",
        OPENAI_API_KEY: "",
        COHERE_API_KEY: "",
        DEEPINFRA_API_KEY: "",
        LEARN_ORIGIN_TOKEN: originToken,
      },
    },
    {
      name: "Next.js export",
      command: "node tests/e2e/serve.mjs",
      env: { LEARN_ORIGIN_TOKEN: originToken },
      url: new URL("/login", baseURL).href,
    },
  ],
});
