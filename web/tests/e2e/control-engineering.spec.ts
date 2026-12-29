import { capture, dismissGuide, expect, test } from "./fixtures";

test("control engineering supports illustrated practice, grading and review", async ({
  context,
  page,
}) => {
  const figureRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/lesson-media/")) {
      figureRequests.push(request.url());
    }
  });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await dismissGuide(page);
  await page.getByRole("button", { name: "教科", exact: true }).click();
  await page
    .getByRole("dialog", { name: "教科を選ぶ" })
    .getByRole("button", { name: "制御工学IB", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "制御工学IB" })).toBeVisible();
  await expect(page.getByRole("button", { name: /必修\s*36問/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("button", { name: /全問\s*48問/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /磁気浮上系とPD制御/ })).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await context.setOffline(true);

  await page.getByRole("button", { name: /伝達関数と1次系の応答/ }).click();
  const figure = page.getByRole("img", { name: /応答曲線 A、B、C/ });
  await expect(page.getByRole("heading", { name: "選択問題" })).toBeVisible();
  await expect(figure).toHaveAttribute("data-rendered", "true");
  await expect(figure).toHaveAttribute("data-theme", "light");
  const lightBackground = await figure.evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
    if (!pixels?.some((value, index) => value !== pixels[index % 4])) {
      throw new Error("The figure has no plotted content");
    }
    return pixels[0];
  });
  await expect(page.getByRole("progressbar")).toHaveAttribute("max", "3");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(figure).toHaveAttribute("data-theme", "dark");
  const darkBackground = await figure.evaluate(
    (element) => (element as HTMLCanvasElement).getContext("2d")?.getImageData(0, 0, 1, 1).data[0],
  );
  expect(lightBackground).toBeGreaterThan((darkBackground ?? 255) + 100);
  await page.reload();
  await expect(figure).toHaveAttribute("data-rendered", "true");
  await expect(figure).toHaveAttribute("data-theme", "dark");
  await context.setOffline(false);
  await expect(page.getByRole("complementary", { name: "学習の同期" })).toHaveCount(0);
  await capture(page, "content-illustrated-practice-dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(figure).toHaveAttribute("data-theme", "light");
  await capture(page, "content-illustrated-practice");

  await page.getByRole("radio", { name: "曲線 B", exact: true }).check();
  await page.getByRole("button", { name: "答え合わせ" }).click();
  await expect(page.getByRole("heading", { name: "不正解" })).toBeVisible();
  await expect(page.getByText("解説", { exact: true })).toBeVisible();
  await expect(page.getByText(/t = 1 s で約0.63/)).toBeVisible();
  await page.getByRole("button", { name: "演習を閉じる" }).click();
  await page.getByRole("link", { name: "復習", exact: true }).click();
  await page.getByRole("button", { name: "復習をはじめる" }).click();
  await expect(figure).toHaveAttribute("data-rendered", "true");
  await page.getByRole("radio", { name: "曲線 A", exact: true }).check();
  await page.getByRole("button", { name: "答え合わせ" }).click();
  await expect(page.getByRole("heading", { name: "正解！" })).toBeVisible();
  await page.getByRole("button", { name: "演習を閉じる" }).click();
  await expect(page.getByText("復習する問題はありません。")).toBeVisible();
  expect(figureRequests).toEqual([]);
});
