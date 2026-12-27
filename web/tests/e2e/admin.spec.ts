import { capture, expect, test } from "./fixtures";

test("the admin proxy delivers aggregate data without giving the browser a bearer token", async ({
  page,
  request,
}) => {
  // The Go origin never trusts an unauthenticated request, even from loopback.
  const direct = await request.get("http://127.0.0.1:3473/api/admin");
  expect(direct.status()).toBe(401);
  const pending = page.waitForResponse("**/api/admin");
  await page.goto("/admin");
  const response = await pending;
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect((await response.request().allHeaders()).authorization).toBeUndefined();
  const report = await response.json();
  expect(report.providers).toEqual({ cohere: false, deepinfra: false, openai: false });
  expect(report.subjects[0].units[0]).toEqual({
    id: "se-1",
    title: "基本構文",
    total: 10,
    required: 4,
  });

  await expect(page.getByRole("heading", { level: 1, name: "管理画面" })).toBeVisible();
  for (const name of ["教材の登録状況", "判定の内訳", "AIの設定状況"]) {
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }
  await expect(page.getByRole("rowheader", { name: "関係代名詞" })).toBeVisible();
  await expect(page.getByRole("link", { name: "ログアウト" })).toHaveAttribute(
    "href",
    "/cdn-cgi/access/logout",
  );
  await expect(page.getByRole("row", { name: /合計 28問 69問/ })).toBeVisible();
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
  await capture(page, "admin");

  await request.post("/api/check", { data: { questionId: "se-1-1", answer: "unrelated" } });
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
});

test("an expired admin session hides data until access is restored", async ({ page }) => {
  await page.goto("/admin");
  const row = page.getByRole("rowheader", { name: "基本構文" });
  await expect(row).toBeVisible();
  const refresh = page.getByRole("button", { name: "更新" });
  for (const [status, message] of [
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
