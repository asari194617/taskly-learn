import { capture, dismissGuide, expect, test } from "./fixtures";

test("electromagnetics teaches from diagrams and explains correct choices", async ({
  context,
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.goto("/");
  await dismissGuide(page);
  await page.getByRole("button", { name: "教科", exact: true }).click();
  await page.getByRole("button", { name: "電磁気学ⅡB", exact: true }).click();
  await expect(page.getByRole("heading", { name: "電磁気学ⅡB" })).toBeVisible();
  await expect(page.getByRole("button", { name: /必修\s*40問/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: /全問\s*56問/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /自己インダクタンスと磁場/ })).toBeVisible();
  await expect(page.locator(".course-slide:not([inert]) canvas")).toHaveAttribute(
    "data-rendered",
    "true",
  );
  await capture(page, "electromagnetics-course");

  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.getByRole("button", { name: /荷電粒子の運動とホール効果/ }).click();
  const orbit = page.getByRole("img", { name: /円軌道の右端/ });
  await expect(orbit).toHaveAttribute("data-rendered", "true");
  await expect(page.getByText(/× は紙面の奥/)).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveAttribute("max", "5");
  await capture(page, "electromagnetics-orbit");

  await context.setOffline(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(orbit).toHaveAttribute("data-theme", "dark");
  await expect(orbit).toHaveAttribute("data-rendered", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await context.setOffline(false);
  await page.getByText("ヒント", { exact: true }).click();
  await expect(page.getByText(/力は速度と直角/)).toBeVisible();
  await page.getByRole("radio", { name: "左向き" }).check();
  await page.getByRole("button", { name: "答え合わせ" }).click();
  await expect(page.getByRole("heading", { name: "正解！" })).toBeVisible();
  await expect(page.getByText(/磁気力が向心力になります/)).toBeVisible();
  await capture(page, "electromagnetics-explanation");
});
