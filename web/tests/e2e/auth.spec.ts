import { capture, dismissGuide, expect, test } from "./fixtures";

test.describe("guest", () => {
  test.use({ role: "guest" });

  test("login and logout switch both the page and API session", async ({ page, subject }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page).toHaveTitle("Taskly Learn | 教科別の演習と復習");
    for (const path of ["/api/catalog", "/api/admin"]) {
      expect((await page.request.get(path)).status()).toBe(401);
    }
    const login = page.getByRole("link", { name: "Taskly でログイン" });
    await expect(login).toHaveAttribute("href", /\/auth\/start/);
    await capture(page, "login");
    await login.click();
    await dismissGuide(page);
    const menu = page.getByRole("button", { name: /アカウントメニュー/ });
    await expect(menu).toBeVisible();
    const me = await (await page.request.get("/api/catalog")).json();
    expect(me.account.id).toBe(subject);
    await menu.click();
    await expect(page.getByRole("link", { name: "管理画面" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await menu.click();
    const logout = page.waitForRequest("**/auth/logout");
    await page.getByRole("button", { name: "ログアウト" }).click();
    expect((await logout).method()).toBe("POST");
    await expect(page).toHaveURL(/\/login$/);
    expect((await page.request.get("/api/catalog")).status()).toBe(401);
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login\?returnTo=admin$/);
  });

  test("a failed login can be retried on a narrow screen", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/login?error=auth");
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      "ログインできませんでした",
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
    await page.getByRole("link", { name: "Taskly でログイン" }).click();
    await expect(page.getByRole("heading", { name: "科学技術英語" })).toBeVisible();
  });
});

test("ordinary learners cannot read admin reports or open the admin page", async ({ page }) => {
  const response = await page.request.get("/api/admin");
  expect(response.status()).toBe(403);
  expect(Object.keys(await response.json())).toEqual(["error"]);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/login\?error=forbidden$/);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("管理画面を表示できません");
  await expect(page.getByRole("button", { name: "アカウントを変更" })).toBeVisible();
  await page.getByRole("link", { name: "学習画面に戻る" }).click();
  await expect(page.getByRole("heading", { name: "科学技術英語" })).toBeVisible();
});
