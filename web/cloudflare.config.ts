import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "taskly-learn",
    compatibilityDate: "2026-12-27",
    entrypoint: "./worker/index.ts",
    domains: ["learn.taskly.iy0306.com"],
    workersDev: false,
    previewUrls: false,
    assets: { runWorkerFirst: ["/api/*"], notFoundHandling: "404-page" },
    env: { LEARN_ORIGIN_TOKEN: bindings.secret() },
    observability: {
      enabled: true,
      redactQueryString: true,
      logs: { enabled: true, headSamplingRate: 0.1 },
      traces: { enabled: true, headSamplingRate: 0.01 },
    },
  },
});
