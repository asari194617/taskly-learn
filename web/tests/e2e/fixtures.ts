import { writeFile } from "node:fs/promises";
import { test as base } from "@playwright/test";

export const test = base.extend<{ measure: undefined }>({
  measure: [
    async ({ page, baseURL }, use, info) => {
      await page.coverage.startJSCoverage({ resetOnNavigation: false });
      await use(undefined);
      const coverage = await page.coverage.stopJSCoverage();
      const chunks = coverage
        .filter(({ url }) => url.startsWith(`${baseURL}/_next/`) && url.endsWith(".js"))
        .map(({ url, functions }) => ({ file: new URL(url).pathname.substring(1), functions }));
      // Playwright cleans test-results between runs, preventing stale coverage.
      await writeFile(info.outputPath("v8.json"), JSON.stringify(chunks));
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
