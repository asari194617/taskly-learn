import { capture, dismissGuide, expect, test } from "./fixtures";

test.use({ role: "admin" });

test("the admin menu opens aggregate data without exposing the origin token", async ({
  page,
  subject,
}) => {
  // The Go origin never trusts an unauthenticated request, even from loopback.
  const direct = await page.request.get("http://127.0.0.1:3473/api/admin");
  expect(direct.status()).toBe(403);
  await page.goto("/");
  await dismissGuide(page);
  await page.getByRole("button", { name: /アカウントメニュー/ }).click();
  await capture(page, "account");
  const pending = page.waitForResponse("**/api/admin");
  await page.getByRole("link", { name: "管理画面" }).click();
  const response = await pending;
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect((await response.request().allHeaders())["x-learn-token"]).toBeUndefined();
  const report = await response.json();
  expect(report.providers).toEqual({ sakura: false, openai: false });
  expect(report.subjects[0].units[0]).toEqual({
    id: "se-1",
    title: "基本構文",
    total: 12,
    required: 5,
  });

  await expect(page.getByRole("heading", { level: 1, name: "管理画面" })).toBeVisible();
  await expect(page).toHaveTitle("管理画面 | Taskly Learn");
  for (const name of ["教材の登録状況", "判定の内訳", "AIの設定状況"]) {
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }
  await expect(page.getByRole("rowheader", { name: "関係代名詞" })).toBeVisible();
  const logout = page.getByRole("button", { name: "ログアウト" });
  await expect(logout).toBeVisible();
  await expect(page.getByRole("row", { name: /合計 55問 115問/ })).toBeVisible();
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
  await capture(page, "admin");

  await page.request.post("/api/check", {
    headers: { "X-Learn-Account": subject },
    data: { questionId: "se-1-1", answer: "unrelated" },
  });
  const refreshed = page.waitForResponse("**/api/admin");
  await page.getByRole("button", { name: "更新" }).click();
  const next = await (await refreshed).json();
  expect(next.grading.reject).toBe(report.grading.reject + 1);
  await expect(page.getByText("AIを使わず不正解").locator("+ dd")).toHaveText(
    `${next.grading.reject}件`,
  );
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(page.getByRole("rowheader", { name: "基本構文" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await logout.click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get("/api/admin")).status()).toBe(401);
});

test("an expired admin session hides data until access is restored", async ({ page }) => {
  await page.goto("/admin");
  const row = page.getByRole("rowheader", { name: "基本構文" });
  await expect(row).toBeVisible();
  const refresh = page.getByRole("button", { name: "更新" });
  for (const [status, message] of [
    [401, "権限がありません"],
    [403, "権限がありません"],
    [404, "管理機能を利用できません"],
    [429, "アクセスが集中しています"],
    [500, "データを取得できませんでした"],
  ] as const) {
    await page.route("**/api/admin", (route) => route.fulfill({ status }), { times: 1 });
    await refresh.click();
    await expect(page.getByRole("alert").filter({ hasText: message })).toBeVisible();
    await expect(row).toHaveCount(0);
  }
  await page.route(
    "**/api/admin",
    (route) => route.fulfill({ json: { subjects: [], providers: {}, grading: {} } }),
    { times: 1 },
  );
  const response = page.waitForResponse("**/api/admin");
  await refresh.click();
  await response;
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "データを取得できませんでした",
  );
  await refresh.click();
  await expect(row).toBeVisible();
});

test("a restored admin tab rechecks its session and can sign in back to the report", async ({
  page,
  context,
}) => {
  await page.goto("/admin");
  const table = page.getByRole("table", { name: "科学技術英語" });
  await expect(table).toBeVisible();
  await context.clearCookies({ name: "learn_test_session" });
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
  );
  await expect(page.getByRole("main").getByRole("alert")).toContainText("権限がありません");
  await expect(table).toHaveCount(0);
  await page.getByRole("link", { name: "ログイン画面に戻る" }).click();
  const start = page.getByRole("link", { name: "Taskly でログイン" });
  await expect(start).toHaveAttribute("href", "/auth/start?returnTo=admin");
  await start.click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(table).toBeVisible();
});
