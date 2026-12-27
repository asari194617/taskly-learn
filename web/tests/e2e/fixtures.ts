import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { type BrowserContext, type Page, test as base } from "@playwright/test";

type Role = "learner" | "admin" | "guest";

export function uniqueSubject() {
  // Exercise uint64 IDs that cannot be represented exactly as JavaScript numbers.
  return (randomBytes(8).readBigUInt64BE() | (1n << 63n)).toString();
}

export async function identify(context: BrowserContext, subject: string, role: Role = "learner") {
  const value = `${role === "admin" ? "admin" : "learner"}.${subject}`;
  const cookie = { domain: "127.0.0.1", value, httpOnly: true, sameSite: "Lax" as const };
  await context.addCookies([
    { ...cookie, name: "learn_test_account", path: "/auth/start" },
    ...(role === "guest" ? [] : [{ ...cookie, name: "learn_test_session", path: "/" }]),
  ]);
}

export const test = base.extend<{ role: Role; subject: string; measure: undefined }>({
  role: ["learner", { option: true }],
  subject: [
    async ({ context, role }, use) => {
      const id = uniqueSubject();
      await identify(context, id, role);
      await use(id);
    },
    { auto: true },
  ],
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

export async function capture(page: Page, name: string, fullPage = true) {
  if (process.env.LEARN_SCREENSHOTS !== "1") return;
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.screenshot({
    path: `../screenshots/${name}.png`,
    fullPage,
    animations: "disabled",
  });
}

export function dismissGuide(page: Page) {
  return page.getByRole("button", { name: "学習ページへ", exact: true }).click();
}

export { expect } from "@playwright/test";
