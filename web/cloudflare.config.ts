import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "taskly-learn",
    compatibilityDate: "2026-12-27",
    entrypoint: "./worker/index.ts",
    domains: ["learn.taskly.iy0306.com", "api.learn.taskly.iy0306.com"],
    workersDev: false,
    previewUrls: false,
    // Verify the original URL before Assets can normalize aliases to admin.html.
    assets: { runWorkerFirst: true, notFoundHandling: "404-page" },
    env: {
      ASSETS: bindings.assets(),
      LEARN_ORIGIN_TOKEN: bindings.secret(),
      LEARN_ADMIN_TOKEN: bindings.secret(),
      ACCESS_TEAM_DOMAIN: bindings.secret(),
      ACCESS_AUD: bindings.secret(),
      ACCESS_EMAIL: bindings.secret(),
    },
    observability: {
      enabled: true,
      redactQueryString: true,
      logs: { enabled: true, headSamplingRate: 0.1 },
      traces: { enabled: true, headSamplingRate: 0.01 },
    },
  },
});
