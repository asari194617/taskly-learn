import { capture, dismissGuide, expect, test } from "./fixtures";

for (const lesson of [
  {
    subject: "電気回路ⅡB",
    unit: /RL回路の立ち上がり/,
    diagram: /12 V の直流電源/,
    answer: "0 A",
    explanation: /12 V がすべてコイルにかかります/,
    screenshot: "circuits-rl",
  },
  {
    subject: "応用数学ⅠB",
    unit: /極座標と面積要素/,
    diagram: /半径 1 と 3 の円弧/,
    answer: "1 ≤ r ≤ 3、0 ≤ θ ≤ π/2",
    explanation: /距離 1 から 3 までが対象/,
    screenshot: "math-polar",
  },
  {
    subject: "物理学ⅠB",
    unit: /滑らずに転がる運動/,
    diagram: /時計回りに回りながら/,
    answer: "ゼロ",
    explanation: /地面に触れた瞬間だけ静止します/,
    screenshot: "physics-rolling",
  },
]) {
  test(`${lesson.subject} opens an illustrated lesson and explains the answer`, async ({
    page,
  }) => {
    const mobile = lesson.subject === "物理学ⅠB";
    if (mobile) await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({
      colorScheme: mobile ? "dark" : "light",
      reducedMotion: mobile ? "reduce" : "no-preference",
    });
    await page.goto("/");
    await dismissGuide(page);
    await page.getByRole("button", { name: "教科", exact: true }).click();
    const picker = page.getByRole("dialog", { name: "教科を選ぶ" });
    if (lesson.subject === "電気回路ⅡB") await capture(page, "subject-picker", false);
    await picker.getByRole("button", { name: lesson.subject, exact: true }).click();
    await expect(page.getByRole("heading", { name: lesson.subject })).toBeVisible();
    await expect(page.locator(".course-slide:not([inert])")).toBeInViewport({ ratio: 0.98 });
    await expect(page.locator(".course-slide:not([inert]) canvas")).toHaveAttribute(
      "data-rendered",
      "true",
    );
    await expect(page.getByRole("button", { name: /必修\s*40問/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const all = page.getByRole("button", { name: /全問\s*60問/ });
    await expect(all).toBeVisible();
    if (mobile) await all.click();
    await page.getByRole("button", { name: lesson.unit }).click();
    await expect(page.getByRole("img", { name: lesson.diagram })).toHaveAttribute(
      "data-rendered",
      "true",
    );
    await expect(page.getByRole("progressbar")).toHaveAttribute("max", mobile ? "6" : "4");
    if (!mobile) await capture(page, lesson.screenshot);
    await page.getByRole("radio", { name: lesson.answer, exact: true }).check();
    await page.getByRole("button", { name: "答え合わせ" }).click();
    await expect(page.getByRole("heading", { name: "正解！" })).toBeVisible();
    await expect(page.getByText(lesson.explanation)).toBeVisible();
    if (mobile) {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      await capture(page, lesson.screenshot);
    }
  });
}

test("a course selected across several cards stays centered on resize", async ({ page }) => {
  await page.goto("/");
  await dismissGuide(page);
  await page.getByRole("button", { name: "教科", exact: true }).click();
  await page.getByRole("button", { name: "電気回路ⅡB", exact: true }).click();
  const course = page.getByRole("heading", { name: "電気回路ⅡB" });
  await expect(course).toBeInViewport();
  for (const width of [390, 820, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(course).toBeInViewport();
    await expect(page.getByRole("button", { name: /RL回路の立ち上がり/ })).toBeVisible();
  }
});
