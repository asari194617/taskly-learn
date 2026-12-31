import type { CDPSession, Page } from "@playwright/test";
import type { Subject } from "../../src/lib/learn";
import { capture, dismissGuide, expect, identify, test, uniqueSubject } from "./fixtures";

const first = "このグラフは時間と温度の関係を示している。";
const model = "This graph shows the relationship between time and temperature.";
const alternative = "This graph shows how temperature changes over time.";
const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const field = (page: Page) => page.getByRole("textbox", { name: "あなたの解答" });
const vocabularyChoices = (page: Page) =>
  page.getByRole("group", { name: "日本語の意味を選んでください" });
async function begin(page: Page) {
  await expect(page).toHaveURL(/\/practice\?unit=/);
  const unitId = new URL(page.url()).searchParams.get("unit");
  const { subjects }: { subjects: Subject[] } = await (
    await page.request.get("/api/catalog")
  ).json();
  const vocabulary = subjects
    .flatMap((subject) => subject.units)
    .find((unit) => unit.id === unitId)?.vocabulary;
  expect(vocabulary?.length).toBeGreaterThan(0);
  for (const { term, meaning } of vocabulary ?? []) {
    await expect(page.getByRole("heading", { name: term, exact: true })).toBeFocused();
    await vocabularyChoices(page).getByRole("button", { name: meaning, exact: true }).click();
  }
}
const guide = (page: Page) => page.getByRole("dialog", { name: "Taskly Learn の使い方" });

async function start(page: Page) {
  await page.goto("/");
  await dismissGuide(page);
  await button(page, "学習をはじめる").click();
  await begin(page);
  await expect(page.getByText(first)).toBeVisible();
}

async function setVisualViewport(
  page: Page,
  height: number,
  offsetTop: number,
  innerHeight: number,
  event = "resize",
) {
  await page.evaluate(
    ({ height, offsetTop, innerHeight, event }) => {
      const viewport = window.visualViewport;
      if (!viewport) throw new Error("VisualViewport is unavailable");
      Object.defineProperty(window, "innerHeight", { configurable: true, value: innerHeight });
      Object.defineProperties(viewport, {
        height: { configurable: true, value: height },
        offsetTop: { configurable: true, value: offsetTop },
      });
      viewport.dispatchEvent(new Event(event));
    },
    { height, offsetTop, innerHeight, event },
  );
}

test("desktop navigation works with an additional course and restores focus", async ({ page }) => {
  const added = {
    id: "e2e-math",
    title: "数学",
    theme: "blue",
    icon: "activity",
    artwork: "/lesson-media/waveform.webp",
    units: [
      {
        id: "e2e-arithmetic",
        title: "整数の加法",
        questions: [{ id: "e2e-sum", prompt: "1 + 1 は？", hint: "", required: true }],
      },
    ],
  };
  const { subjects } = await (await page.request.get("/api/catalog")).json();
  for (const path of ["overview", "catalog"]) {
    await page.route(`**/api/${path}`, async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      await route.fulfill({ response, json: { ...data, subjects: [...data.subjects, added] } });
    });
  }

  await page.goto("/");
  await dismissGuide(page);
  const previous = button(page, "前の教科");
  const next = button(page, "次の教科");
  const picker = button(page, "教科");
  const dialog = page.getByRole("dialog", { name: "教科を選ぶ" });
  const courseHeading = page.getByRole("heading", { level: 1 });

  await expect(courseHeading).toHaveText(subjects[0].title);
  await expect(previous).toBeDisabled();
  await next.click();
  await expect(courseHeading).toHaveText(subjects[1].title);
  await expect(next).toBeEnabled();

  await picker.click();
  await expect(
    dialog.getByRole("button", { name: subjects[1].title, pressed: true }),
  ).toBeVisible();
  await dialog.getByRole("heading", { name: "教科を選ぶ" }).click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(8, 8);
  await expect(dialog).toBeHidden();
  await expect(picker).toBeFocused();
  await expect(courseHeading).toHaveText(subjects[1].title);

  await picker.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(picker).toBeFocused();

  await picker.click();
  await expect(dialog.getByRole("listitem")).toHaveCount(subjects.length + 1);
  await capture(page, "content-subject-picker", false);
  await dialog.getByRole("button", { name: added.title, exact: true }).click();
  await expect(picker).toBeFocused();
  await expect(courseHeading).toHaveText(added.title);
  await expect(button(page, /Unit 1 整数の加法/)).toBeVisible();
  await expect(next).toBeDisabled();

  const card = page.getByRole("region", { name: "教科カルーセル" }).locator(".course").last();
  await expect(card).toHaveAttribute("data-theme", added.theme);
  await expect(card.locator("canvas.course-artwork")).toHaveAttribute("data-rendered", "true");
});

test("backdrop dismissal works without native support and ignores drags", async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(HTMLDialogElement.prototype, "closedBy"));
  await page.goto("/");
  await dismissGuide(page);
  const picker = button(page, "教科");
  await picker.click();
  const dialog = page.getByRole("dialog", { name: "教科を選ぶ" });
  // Removing the attribute also turns off Chromium's native dismissal behavior.
  await dialog.evaluate((element) => element.removeAttribute("closedby"));
  const bounds = await dialog.boundingBox();
  if (!bounds) throw new Error("The subject picker must be laid out");

  await page.mouse.move(bounds.x + 8, bounds.y + 25);
  await page.mouse.down();
  await page.mouse.move(8, 8);
  await page.mouse.up();
  await expect(dialog).toBeVisible();

  await page.mouse.click(8, 8);
  await expect(dialog).toBeHidden();
  await expect(picker).toBeFocused();
});

async function swipe(touch: CDPSession, start: [number, number], end: [number, number]) {
  const [x, y] = start;
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y }],
  });
  for (let step = 1; step <= 6; step++) {
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          x: x + ((end[0] - x) * step) / 6,
          y: y + ((end[1] - y) * step) / 6,
        },
      ],
    });
  }
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

test.describe("touch subject carousel", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("swiping the course updates the units and the mobile picker scrolls between choices", async ({
    page,
  }) => {
    const { subjects } = await (await page.request.get("/api/catalog")).json();
    const [initial, target] = subjects;
    const unit = target.units.find((item: { questions: { required: boolean }[] }) =>
      item.questions.some((question) => question.required),
    );
    await page.goto("/");
    await dismissGuide(page);
    await expect(button(page, "次の教科")).toBeHidden();
    await expect(button(page, "前の教科")).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    const track = page.locator(".course-track");
    const alternate = track.locator(".course-slide").nth(1);
    const bounds = await track.boundingBox();
    const preview = await alternate.boundingBox();
    if (!bounds || !preview) throw new Error("The course and its neighbor must be laid out");
    expect(preview.x).toBeLessThan(bounds.x + bounds.width);
    expect(preview.x + preview.width).toBeGreaterThan(bounds.x + bounds.width);

    const touch = await page.context().newCDPSession(page);
    await swipe(touch, [320, bounds.y + 100], [53, bounds.y + 100]);
    await expect(page.getByRole("heading", { level: 1, name: target.title })).toBeVisible();
    await expect(page.getByRole("button").filter({ hasText: unit.title })).toBeVisible();

    const picker = button(page, "教科");
    await picker.tap();
    const dialog = page.getByRole("dialog", { name: "教科を選ぶ" });
    await page.touchscreen.tap(12, 12);
    await expect(dialog).toBeHidden();
    await expect(picker).toBeFocused();
    await expect(page.getByRole("heading", { level: 1, name: target.title })).toBeVisible();

    // Force overflow even when the catalog contains only the two courses used here.
    await page.setViewportSize({ width: 390, height: 280 });
    await picker.tap();
    const choices = dialog.getByRole("list");
    await expect.poll(() => choices.evaluate((list) => list.scrollTop)).toBeGreaterThan(0);
    expect(await choices.evaluate((list) => list.scrollWidth)).toBe(
      await choices.evaluate((list) => list.clientWidth),
    );
    const pickerBounds = await choices.boundingBox();
    if (!pickerBounds) throw new Error("The subject choices must be laid out");
    await swipe(touch, [195, pickerBounds.y + 24], [195, pickerBounds.y + 120]);
    await expect.poll(() => choices.evaluate((list) => list.scrollTop)).toBe(0);
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: initial.title }).tap();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("heading", { level: 1, name: initial.title })).toBeVisible();
  });
});

test("the mobile keyboard leaves the prompt visible while typing", async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 714 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/practice?unit=se-1");
  await begin(page);
  const answer = field(page);
  await answer.click();
  // A direct tap in iPhone Safari shrank innerHeight to 473 while the layout stayed at 714.
  await setVisualViewport(page, 376, 262, 473);

  const editor = page.locator(".writing-exercise form");
  await expect(editor).toHaveCSS("position", "fixed");
  await expect(editor).toHaveCSS("top", "262px");
  await expect(editor).toHaveCSS("height", "376px");
  await expect(answer).toBeFocused();
  await answer.fill(model);
  for (const element of [page.getByText(first), answer]) {
    const box = await element.boundingBox();
    if (!box) throw new Error("The prompt and answer field must be visible");
    expect(box.y).toBeGreaterThanOrEqual(262);
    expect(box.y + box.height).toBeLessThanOrEqual(638);
  }

  await setVisualViewport(page, 376, 140, 473, "scroll");
  await expect(editor).toHaveCSS("top", "140px");

  await setVisualViewport(page, 714, 0, 714);
  await expect(editor).toHaveCSS("position", "static");
  await expect(answer).toHaveValue(model);
  await button(page, "答え合わせ").click();
  await expect(page.getByRole("heading", { name: "正解！" })).toBeVisible();
});

test("the catalog withholds solutions and the API validates blank, unknown and oversized answers", async ({
  page,
  subject,
}) => {
  const request = page.request;
  const response = await request.get("/api/catalog");
  expect(response.ok()).toBe(true);
  expect(response.headers()["x-robots-tag"]).toContain("noindex");
  const data = await response.json();
  expect(data.account).toMatchObject({ id: subject, admin: false });
  expect(data.progress).toEqual({});
  expect(data.subjects[0].units[0].vocabulary[0]).toMatchObject({
    term: "graph",
    meaning: "グラフ",
  });
  const question = data.subjects[0].units[0].questions[0];
  expect(Object.keys(question).sort()).toEqual(["format", "hint", "id", "prompt", "required"]);
  expect(question.prompt).toBe(first);
  expect(JSON.stringify(data)).not.toContain(model);

  for (const [answer, questionId, status] of [
    ["   ", question.id, 400],
    ["a".repeat(501), question.id, 400],
    ["x", "missing-question", 404],
  ] as const) {
    const result = await request.post("/api/check", {
      headers: { "X-Learn-Account": subject },
      data: { questionId, answer },
    });
    expect(result.status()).toBe(status);
    expect(Object.keys(await result.json())).toEqual(["error"]);
  }
});

test("the vocabulary quiz reviews missed words before the first question", async ({ page }) => {
  await page.goto("/");
  await dismissGuide(page);
  const tile = button(page, /Unit 11.*0 \/ 5問/);
  await expect(tile).toBeVisible();
  await tile.click();
  const progress = page.getByRole("progressbar", { name: "演習の進捗" });
  await expect(progress).toHaveAttribute("max", "5");
  await expect(page.getByText("13語中 0語正解")).toBeVisible();
  const catalog = await (await page.request.get("/api/catalog")).json();
  const unit = catalog.subjects[0].units.find((value: { id: string }) => value.id === "se-11");
  const words: { term: string; meaning: string }[] = unit.vocabulary;
  expect(words).toHaveLength(13);
  await expect(page.getByRole("heading", { name: words[0].term })).toBeFocused();
  const choices = vocabularyChoices(page);
  await expect(choices.getByRole("button")).toHaveCount(3);
  await capture(page, "vocabulary-quiz", false);
  await choices.getByRole("button").filter({ hasNotText: words[0].meaning }).first().click();
  for (const { term, meaning } of words.slice(1)) {
    await expect(page.getByRole("heading", { name: term, exact: true })).toBeFocused();
    await choices.getByRole("button", { name: meaning, exact: true }).click();
  }
  await expect(page.getByRole("heading", { name: "間違えた単語の訳" })).toBeFocused();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await expect(page.getByText("13問中 12問正解")).toBeVisible();
  const missed = page.locator(".vocabulary-list");
  await expect(missed.getByText(words[0].term, { exact: true })).toBeVisible();
  await expect(missed.getByText(words[0].meaning, { exact: true })).toBeVisible();
  await expect(missed.getByText(words[1].term, { exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 520 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await capture(page, "required-vocabulary-review", false);
  await button(page, "間違えた単語を復習する").click();
  await expect(page.getByRole("heading", { name: words[0].term, exact: true })).toBeFocused();
  await expect(progress).toHaveAttribute("max", "5");
  await expect(progress).toHaveAttribute("value", "0");
  await expect(page.getByText("13語中 12語正解")).toBeVisible();
  await capture(page, "practice-progress-vocabulary", false);
  await choices.getByRole("button", { name: words[0].meaning, exact: true }).click();
  await expect(page.getByRole("heading", { name: "技術英文の読解" })).toBeFocused();
  await expect(progress).toHaveAttribute("max", "5");
  await expect(progress).toHaveAttribute("value", "0");
  await capture(page, "practice-progress-exercise", false);
  const word = button(page, "switches off");
  await page.keyboard.press("Tab");
  await expect(word).toBeFocused();
  await expect(word).toHaveCSS("text-decoration-style", "dotted");
  await expect(word).toHaveAccessibleDescription("電源が切れる、停止する");
  const tooltip = page.locator(".vocabulary-tooltip");
  await expect(tooltip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tooltip).toHaveCount(0);
  await expect(word).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(tooltip).toHaveText("槽、装置内の空間");
  await capture(page, "vocabulary-focus");
});

test.describe("touch vocabulary", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("tapping a marked word displays its meaning and tapping outside closes it", async ({
    page,
  }) => {
    await page.goto("/practice?unit=se-11");
    await begin(page);
    await button(page, "chamber").tap();
    const tooltip = page.locator(".vocabulary-tooltip");
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveText("槽、装置内の空間");
    const bounds = await tooltip.boundingBox();
    expect(bounds?.x).toBeGreaterThanOrEqual(0);
    expect(bounds && bounds.x + bounds.width).toBeLessThanOrEqual(390);
    await capture(page, "vocabulary-tap", false);
    await page.getByRole("heading", { name: "技術英文の読解" }).tap();
    await expect(tooltip).toHaveCount(0);
    await expect(page.getByRole("radio", { name: /槽内が30 °C未満/ })).not.toBeChecked();
  });
});

test("final exam choice answers are graded and incorrect answers enter review", async ({
  page,
  subject,
}) => {
  await page.goto("/");
  await dismissGuide(page);
  await button(page, /Unit 8 期末対策｜構文・文法/).click();
  await begin(page);
  const choice = page.getByRole("radio", { name: "drives", exact: true });
  await expect(choice).toBeVisible();
  await expect(button(page, "答え合わせ")).toBeDisabled();
  await capture(page, "final-grammar");
  await choice.check();
  await button(page, "答え合わせ").click();
  await expect(page.getByRole("heading", { name: "不正解" })).toBeVisible();
  await expect(
    page.locator(".writing-feedback").getByText("consumes", { exact: true }),
  ).toBeVisible();

  const invalid = await page.request.post("/api/check", {
    headers: { "X-Learn-Account": subject },
    data: { questionId: "se-8-1", answer: "not an option" },
  });
  expect(invalid.status()).toBe(400);
  await button(page, "演習を閉じる").click();
  await link(page, "復習").click();
  await expect(page.getByText(/前回間違えた問題.*1問/)).toBeVisible();
  await page.goto("/practice?review=science-english");
  await page.getByRole("radio", { name: "consumes", exact: true }).check();
  await button(page, "答え合わせ").click();
  await expect(page.getByRole("heading", { name: "正解！" })).toBeVisible();
});

test("reading practice moves between choices and written Japanese", async ({ page }) => {
  await page.goto("/practice?unit=se-11");
  await begin(page);
  const choice = page.getByRole("radio", { name: /槽内が30 °C未満/ });
  await expect(choice).toBeVisible();
  await capture(page, "final-reading");
  await choice.check();
  await button(page, "答え合わせ").click();
  await expect(page.getByRole("heading", { name: "正解！" })).toBeVisible();
  await button(page, "次へ").click();
  const answer = field(page);
  await expect(answer).toHaveValue("");
  await expect(answer).toHaveAttribute("placeholder", "ここに和訳を入力");
  await expect(page.getByRole("radio")).toHaveCount(0);
  await capture(page, "final-translation");
  await answer.fill("𠮷野駅のケーブルは金属カバーで保護されている。");
  await expect(page.getByText("23 / 500 文字")).toBeVisible();
  await capture(page, "writing-unicode", false);
  await answer.fill("𠮷".repeat(501));
  await expect(answer).toHaveValue("𠮷".repeat(501));
  await expect(page.getByText("501 / 500 文字")).toBeVisible();
  const limitError = page.getByRole("main").getByRole("alert");
  await expect(limitError).toContainText("500文字以内に短くしてください");
  await expect(button(page, "答え合わせ")).toBeDisabled();
  await answer.fill("下部の溝に通されたケーブルは金属カバーで保護されている");
  await expect(limitError).toHaveCount(0);
  await button(page, "答え合わせ").click();
  await expect(page.getByRole("heading", { name: "正解！" })).toBeVisible();
  await expect(
    page.getByText("下側の溝を通るケーブルは金属製のカバーで保護されている。"),
  ).toHaveAttribute("lang", "ja");
});

test("the exam's two English writing units keep their own prompts and progress", async ({
  page,
}) => {
  for (const exercise of [
    {
      unit: "se-9",
      title: "日本語を英語に書き換え",
      answer: "This housing is made from recycled aluminium.",
      shot: "final-rewrite",
    },
    {
      unit: "se-10",
      title: "短い技術英文を作成",
      answer: "Stop the pump before replacing the filter.",
      shot: "final-composition",
    },
  ]) {
    await page.goto(`/practice?unit=${exercise.unit}`);
    await begin(page);
    await expect(page.getByRole("heading", { name: exercise.title })).toBeVisible();
    await expect(field(page)).toHaveValue("");
    await capture(page, exercise.shot);
    await field(page).fill(exercise.answer);
    await button(page, "答え合わせ").click();
    await expect(page.getByRole("heading", { name: "正解！" })).toBeVisible();
  }
});

test("review and records share the custom subject select", async ({ page }) => {
  await page.goto("/");
  await dismissGuide(page);
  await link(page, "復習").click();
  await expect(page.getByRole("heading", { name: "復習" })).toBeVisible();

  const select = page.getByRole("combobox", { name: "科目" });
  const control = page.getByRole("option", { name: "制御工学IB" });
  await select.click();
  await expect(select).toHaveCSS("outline-style", "none");
  await expect(page.getByRole("option", { selected: true })).toHaveText("科学技術英語");
  await capture(page, "course-select-review", false);
  await control.click();
  await expect(select).toHaveText("制御工学IB");

  await link(page, "学習記録").click();
  await expect(page.getByRole("heading", { name: "学習記録" })).toBeVisible();
  await expect(select).toHaveText("制御工学IB");
  await select.press("ArrowUp");
  await expect(select).toHaveCSS("outline-style", "solid");
  await expect(control).toHaveAttribute("aria-selected", "true");
  await capture(page, "course-select-records", false);
  await select.press("Home");
  await select.press("Enter");
  await expect(select).toHaveText("科学技術英語");
  await expect(select).toHaveAttribute("aria-expanded", "false");
});

test("records and review show progress while the complete catalog is still downloading", async ({
  page,
  context,
  subject,
}) => {
  for (const [questionId, answer] of [
    ["se-1-1", model],
    ["se-1-vocab-1", "曲線"],
  ]) {
    const result = await page.request.post("/api/check", {
      headers: { "X-Learn-Account": subject },
      data: { questionId, answer },
    });
    expect(result.ok()).toBe(true);
  }
  const catalog = Promise.withResolvers<void>();
  await page.route("**/api/catalog", async (route) => {
    await catalog.promise;
    await route.continue();
  });
  const requestedCatalog = page.waitForRequest("**/api/catalog");
  try {
    await page.goto("/records");
    await expect(page.getByRole("heading", { name: "学習記録" })).toBeVisible();
    await expect(page.getByText("50%", { exact: true })).toBeVisible();
    await expect(page.getByText("1 / 115問", { exact: true })).toBeVisible();
    await requestedCatalog;
    await capture(page, "learn-overview-first-records");

    await link(page, "復習").click();
    await expect(page.getByRole("heading", { name: "復習" })).toBeVisible();
    await expect(page.getByText("前回間違えた問題　1問")).toBeVisible();
    await capture(page, "learn-overview-first-review");
    await button(page, "復習をはじめる").click();
    await expect(page).toHaveURL(/\/practice\?review=science-english/);
    await expect(page.getByText("読み込み中…")).toBeVisible();
  } finally {
    catalog.resolve();
  }

  await expect(page.getByText("「axis」の日本語の意味を選んでください。")).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("「axis」の日本語の意味を選んでください。")).toBeVisible();
  await page.goto("/records");
  await expect(page.getByText("50%", { exact: true })).toBeVisible();
});

test("direct review opens before a slow catalog and falls back on an older API", async ({
  page,
}) => {
  await page.route("**/api/catalog", (route) => route.abort());
  await page.goto("/review");
  await expect(page.getByText("復習する問題はありません。")).toBeVisible();
  await page.unroute("**/api/catalog");
  await page.route("**/api/overview", (route) => route.fulfill({ status: 404, json: {} }));
  const fullCatalog = page.waitForResponse(
    (response) => response.url().endsWith("/api/catalog") && response.ok(),
  );
  await page.reload();
  await fullCatalog;
  await expect(page.getByText("復習する問題はありません。")).toBeVisible();
});

test("learning routes support history and unit links without replacing the document", async ({
  page,
}) => {
  await page.goto("/");
  await dismissGuide(page);
  await page.evaluate(() => {
    document.documentElement.dataset.learnNavigation = "same-document";
  });
  await link(page, "復習").click();
  await expect(page).toHaveURL("/review");
  await expect(page.getByRole("heading", { name: "復習" })).toBeVisible();
  await expect(page.locator(".learn-enter")).toHaveCSS("animation-name", "learn-enter");
  await capture(page, "routing-review", false);

  await link(page, "学習記録").click();
  await expect(page).toHaveURL("/records");
  await expect(link(page, "学習記録")).toHaveAttribute("aria-current", "page");
  await capture(page, "routing-records", false);
  await page.goBack();
  await expect(page).toHaveURL("/review");
  await expect(page.getByRole("heading", { name: "復習" })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL("/records");
  await expect(page.getByRole("heading", { name: "学習記録" })).toBeVisible();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await link(page, "学習").click();
  await button(page, /Unit 1 基本構文/).click();
  await begin(page);
  await expect(page).toHaveURL("/practice?unit=se-1");
  await expect(page.getByText(first)).toBeVisible();
  await expect(page.locator(".learn-enter")).toHaveCSS("animation-name", "none");
  await button(page, "演習を閉じる").click();
  await button(page, /Unit 2 動詞の構文と受動態/).click();
  await begin(page);
  await expect(page).toHaveURL("/practice?unit=se-2");
  await expect(page.getByText(/Unit 2.*動詞の構文と受動態/)).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-learn-navigation", "same-document");
  await capture(page, "routing-practice", false);

  await page.reload();
  await expect(page.getByText(/Unit 2.*動詞の構文と受動態/)).toBeVisible();
  await page.goto("/practice?unit=missing");
  await expect(page.getByRole("heading", { name: "単元を開けませんでした" })).toBeVisible();
  await page.goto("/practice/result?unit=se-2");
  await expect(page.getByText(/表示できる学習結果がありません/)).toBeVisible();
  await link(page, "学習記録を見る").click();
  await expect(page).toHaveURL("/records");
});

for (const width of [320, 375]) {
  test(`study mode counts remain visible without horizontal scrolling at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto("/");
    await dismissGuide(page);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const required = button(page, "必修 55問");
    const all = button(page, "全問 115問");
    await expect(required.getByText("55問")).toBeVisible();
    await expect(all.getByText("115問")).toBeVisible();
    await expect(required).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    await capture(page, `study-modes-${width}`, false);
    await all.click();
    await expect(all).toHaveAttribute("aria-pressed", "true");
    await expect(button(page, /Unit 1 基本構文 0 \/ 12問/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });
}

test("the mobile navigation stays at the bottom with three equal tap targets", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await dismissGuide(page);
  const navigation = page.getByRole("navigation", { name: "メインメニュー" });
  const links = navigation.getByRole("link");
  await expect(links).toHaveCount(3);
  await expect(link(page, "学習")).toHaveAttribute("aria-current", "page");

  for (const width of [320, 402, 830]) {
    await page.setViewportSize({ width, height: 740 });
    await expect(navigation).toHaveCSS("position", "fixed");
    const bounds = await links.evaluateAll((items) =>
      items.map((item) => {
        const { left, width, height } = item.getBoundingClientRect();
        return { center: left + width / 2, width, height };
      }),
    );
    bounds.forEach((item, index) => {
      expect(item.width).toBeCloseTo(width / 3, 1);
      expect(item.center).toBeCloseTo(((index + 0.5) * width) / 3, 1);
      expect(item.height).toBeGreaterThanOrEqual(44);
    });
  }

  await page.setViewportSize({ width: 831, height: 740 });
  await expect(navigation).toHaveCSS("position", "static");
  await page.setViewportSize({ width: 402, height: 874 });
  await page.mouse.move(0, 0);
  await capture(page, "mobile-bottom-nav", false);

  const lastUnit = button(page, /Unit 11 期末対策/);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(lastUnit).toBeInViewport({ ratio: 1 });
  const { top, bottom } = await navigation.evaluate((nav) => {
    const rect = nav.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom };
  });
  expect(bottom).toBe(874);
  expect(await lastUnit.evaluate((unit) => unit.getBoundingClientRect().bottom)).toBeLessThan(top);

  await link(page, "復習").click();
  await expect(page).toHaveURL("/review");
  await expect(link(page, "復習")).toHaveAttribute("aria-current", "page");
  await link(page, "学習記録").click();
  await expect(page).toHaveURL("/records");
  await expect(link(page, "学習記録")).toHaveAttribute("aria-current", "page");
  await link(page, "学習").click();
  await button(page, /Unit 1 基本構文/).click();
  await begin(page);
  await expect(page).toHaveURL("/practice?unit=se-1");
  await expect(navigation).toHaveCount(0);
});

test("the first visit guide can be reopened and dismissal is remembered for each account", async ({
  context,
  page,
  subject,
}) => {
  await page.goto("/");
  await expect(guide(page)).toBeVisible();
  const heading = guide(page).getByRole("heading", { level: 2 });
  await expect(heading).toBeFocused();
  await button(page, "学習をはじめる").focus();
  await expect(heading).toBeFocused();
  await capture(page, "guide", false);
  await dismissGuide(page);
  await expect(button(page, "使い方ガイド")).toBeFocused();

  await page.reload();
  await expect(button(page, "学習をはじめる")).toBeVisible();
  await expect(guide(page)).toHaveCount(0);
  await button(page, "使い方ガイド").click();
  await expect(guide(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(guide(page)).toHaveCount(0);
  await expect(button(page, "使い方ガイド")).toBeFocused();

  await identify(context, uniqueSubject());
  await page.reload();
  await expect(guide(page)).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide")));
  await expect(guide(page)).toHaveCount(0);
  await identify(context, subject);
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
  );
  await expect(button(page, "学習をはじめる")).toBeVisible();
  await expect(guide(page)).toHaveCount(0);
});

test("keyboard users can reveal hints, submit with Shift+Enter and retain progress across reloads", async ({
  page,
  subject,
}) => {
  await page.goto("/");
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
  await dismissGuide(page);
  await expect(button(page, "学習をはじめる")).toBeVisible();
  await capture(page, "course");
  await button(page, "学習をはじめる").press("Enter");
  await begin(page);
  const answer = field(page);
  await expect(button(page, "答え合わせ")).toBeDisabled();
  await page.getByText("ヒント", { exact: true }).press("Enter");
  await expect(page.locator(".writing details p")).toHaveText(/the relationship between A and B/, {
    useInnerText: true,
  });
  await answer.fill("  ");
  await expect(button(page, "答え合わせ")).toBeDisabled();
  await answer.press("Shift+Enter");
  await expect(answer).toHaveValue("  ");
  const draft = "  This   graph shows the relationship between time and temperature ";
  await answer.fill(draft);
  await answer.press("Enter");
  await expect(answer).toHaveValue(`${draft}\n`);
  await capture(page, "writing");
  await answer.press("Shift+Enter");
  await expect(page.getByRole("heading", { name: "正解！" })).toBeFocused();
  await expect(page.locator(".writing-example")).toHaveText(model, { useInnerText: true });
  await expect(page.getByText(alternative, { exact: true })).toHaveCount(0);
  await expect(page.getByText("解説", { exact: true })).toHaveCount(0);
  await capture(page, "answer");
  await button(page, "次へ").press("Enter");
  await expect(answer).toHaveValue("");
  await expect(page.getByText("このポンプは故障しているようだ。")).toBeVisible();
  await expect(page.getByRole("heading", { name: "英語で書いてみよう" })).toBeFocused();
  await button(page, "演習を閉じる").click();
  await expect(page).toHaveURL("/");
  // A learner with account history skips automatic display even on a fresh browser.
  await page.evaluate((id) => localStorage.removeItem(`taskly.learn.guide.seen.${id}`), subject);
  await page.reload();
  await expect(button(page, /Unit 1 基本構文 1 \/ 5問/)).toBeVisible();
  await expect(guide(page)).toHaveCount(0);
  await button(page, "つづきから").click();
  await begin(page);
  await expect(page.getByText("このポンプは故障しているようだ。")).toBeVisible();
});

test("a plausible paraphrase with AI offline is not graded as wrong and can be edited and retried", async ({
  page,
}) => {
  await start(page);
  const candidate = "This chart illustrates how the temperature varies with time.";
  await field(page).fill(candidate);
  const pending = page.waitForResponse("**/api/check");
  await button(page, "答え合わせ").click();
  expect((await pending).status()).toBe(503);
  await expect(page.getByRole("main").getByRole("alert")).toContainText("採点を保留しました");
  await expect(field(page)).toHaveValue(candidate);
  await expect(page.getByText("不正解")).toHaveCount(0);
  await field(page).fill(alternative);
  await button(page, "もう一度送信").click();
  await expect(page.getByRole("heading", { name: "正解！" })).toBeVisible();
});

test("wrong answers are reviewable on mobile, with length enforcement and no overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/");
  await expect(guide(page)).toBeVisible();
  expect(await guide(page).evaluate((dialog) => dialog.scrollWidth)).toBeLessThanOrEqual(328);
  await capture(page, "guide-mobile", false);
  await dismissGuide(page);
  await expect(button(page, /Unit 7 関係代名詞/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await capture(page, "mobile");
  await button(page, /Unit 1 基本構文/).click();
  await begin(page);
  await field(page).fill("z".repeat(501));
  await expect(field(page)).toHaveValue("z".repeat(501));
  await expect(field(page)).toHaveAttribute("aria-invalid", "true");
  await field(page).press("Backspace");
  await expect(field(page)).toHaveValue("z".repeat(500));
  const pending = page.waitForResponse("**/api/check");
  await button(page, "答え合わせ").click();
  expect(await (await pending).json()).toMatchObject({ correct: false, method: "reject" });
  await expect(page.getByRole("heading", { name: "不正解" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await button(page, "演習を閉じる").click();
  await page.goto("/practice?unit=se-2");
  await expect(page.getByText(first)).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "演習の進捗" })).toHaveAttribute("max", "1");
  await field(page).fill("unrelated");
  await button(page, "答え合わせ").click();
  await expect(page.getByRole("heading", { name: "不正解" })).toBeFocused();
  await expect(button(page, "結果を見る")).toHaveCount(0);
  await capture(page, "required-exercise-review");
  await button(page, "復習へ進む").click();
  await expect(page).toHaveURL("/practice?unit=se-2");
  await expect(page.getByRole("heading", { name: "英語で書いてみよう" })).toBeFocused();
  await field(page).fill(model);
  await button(page, "答え合わせ").click();
  await button(page, "結果を見る").click();
  await expect(page.getByText("全1問正解")).toBeVisible();
  await link(page, "学習に戻る").click();
  await link(page, "復習").click();
  await expect(page.getByText("復習する問題はありません。")).toBeVisible();
  await page.reload();
  await expect(page.getByText("復習する問題はありません。")).toBeVisible();
  await link(page, "学習").click();
  await expect(button(page, /Unit 1 基本構文 1 \/ 5問/)).toBeVisible();
  await link(page, "学習記録").click();
  await expect(page.getByText("33%")).toBeVisible();
});

test("completing a required unit advances the starting point and all mode includes extra problems", async ({
  page,
}) => {
  await page.goto("/");
  await dismissGuide(page);
  await button(page, "学習をはじめる").click();
  const answers = [
    model,
    "This pump appears to be broken.",
    "曲線",
    "This software allows us to measure vibrations.",
    "Let me check the wiring diagram.",
  ];
  const progress = page.getByRole("progressbar");
  await expect(progress).toHaveAttribute("value", "0");
  await begin(page);
  const total = answers.length;
  let correct = 0;
  await expect(progress).toHaveAttribute("max", String(total));
  for (const [index, answer] of answers.entries()) {
    await expect(progress).toHaveAttribute("value", String(correct));
    const vocabulary = answer === "曲線";
    if (vocabulary) {
      await expect(page.getByRole("heading", { name: "選択問題" })).toBeFocused();
      await expect(page.getByText("「axis」の日本語の意味を選んでください。")).toBeVisible();
      await expect(field(page)).toHaveCount(0);
      await expect(page.getByRole("radio")).toHaveCount(4);
      await capture(page, "mixed-vocabulary-question");
      await page.getByRole("radio", { name: answer, exact: true }).check();
    } else {
      await field(page).fill(answer);
    }
    await button(page, "答え合わせ").click();
    await expect(
      page.getByRole("heading", { name: vocabulary ? "不正解" : "正解！" }),
    ).toBeVisible();
    if (!vocabulary) correct++;
    await expect(progress).toHaveAttribute("value", String(correct));
    if (vocabulary) {
      await expect(page.locator(".writing-example")).toHaveText("軸");
      await expect(
        page.getByText("横軸は horizontal axis、縦軸は vertical axis といいます。"),
      ).toBeVisible();
      await capture(page, "mixed-vocabulary-feedback");
    }
    await button(page, index === answers.length - 1 ? "復習へ進む" : "次へ").click();
  }
  await expect(progress).toHaveAttribute("max", String(total));
  await expect(progress).toHaveAttribute("value", String(total - 1));
  await expect(page.getByText("復習", { exact: true })).toBeVisible();
  await capture(page, "practice-progress-review", false);
  await page.getByRole("radio", { name: "軸", exact: true }).check();
  await button(page, "答え合わせ").click();
  await expect(page.getByRole("heading", { name: "正解！" })).toBeVisible();
  await expect(progress).toHaveAttribute("value", String(total));
  await button(page, "結果を見る").click();
  await expect(page).toHaveURL("/practice/result?unit=se-1&remaining=1");
  await expect(page.getByText(`全${total}問正解`)).toBeVisible();
  await capture(page, "routing-result", false);
  await link(page, "学習に戻る").click();
  await expect(button(page, /Unit 1 基本構文 5 \/ 5問/)).toBeVisible();
  await expect(page.getByRole("heading", { name: /Unit 2/ })).toBeVisible();
  await button(page, /全問 115問/).click();
  await expect(button(page, /Unit 1 基本構文 5 \/ 12問/)).toBeVisible();
  await button(page, /Unit 2 動詞の構文と受動態 0 \/ 11問/).click();
  await expect(progress).toHaveAttribute("max", "11");
  await begin(page);
  await expect(progress).toHaveAttribute("max", "11");
  await page.reload();
  await button(page, "演習を閉じる").click();
  await expect(button(page, /全問 115問/)).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, /Unit 1 基本構文 5 \/ 12問/)).toBeVisible();
});

test("a continued outage of both overview and catalog can be retried without refreshing", async ({
  page,
}) => {
  await page.route("**/api/overview", (route) => route.fulfill({ status: 404, json: {} }));
  await page.route("**/api/catalog", (route) => route.abort(), { times: 2 });
  await page.goto("/");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(/通信できませんでした/);
  await expect(guide(page)).toHaveCount(0);
  await button(page, "再読み込み").click();
  await dismissGuide(page);
  await expect(button(page, /必修 55問/)).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, /Unit 1 基本構文/)).toBeVisible();
});

test("recovering a lost grading response automatically counts one attempt", async ({ page }) => {
  await start(page);
  await field(page).fill(model);
  await page.route(
    "**/api/check",
    async (route) => {
      // Let the real Go API commit. Only its response is lost.
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      await route.abort();
    },
    { times: 1 },
  );
  const retry = page.waitForResponse("**/api/check");
  await button(page, "答え合わせ").click();
  expect(await (await retry).json()).toMatchObject({ replayed: true, correct: true });
  await expect(page.getByRole("heading", { name: "正解！" })).toBeVisible();
  await expect(page.getByText(/端末に保存した教材を表示/)).toHaveCount(0);
  const catalog = await (await page.request.get("/api/catalog")).json();
  const saved = catalog.progress["se-1-1"];
  expect(saved.correct).toBe(1);
  expect(Object.values(saved.daily)).toEqual([1]);
});

test("rate limiting preserves the answer and an invalid response cannot award credit", async ({
  page,
}) => {
  await start(page);
  await field(page).fill(model);
  await page.route("**/api/check", (route) => route.fulfill({ status: 429 }), { times: 1 });
  await button(page, "答え合わせ").click();
  const pending = page.getByRole("main").getByRole("status");
  await expect(pending).toContainText("解答を端末に保存");
  await expect(field(page)).toHaveValue(model);
  await page.route("**/api/check", (route) => route.fulfill({ json: { correct: true } }));
  await button(page, "同期を試す").click();
  await expect(pending).toContainText("解答を端末に保存");
  await button(page, "演習を閉じる").click();
  await expect(button(page, /Unit 1 基本構文 0 \/ 5問/)).toBeVisible();
  await link(page, "学習記録").click();
  await expect(page.getByText("0%", { exact: true })).toBeVisible();
});

test("the course and exercise follow the system color scheme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await expect(guide(page)).toHaveCSS("background-color", "rgb(27, 46, 64)");
  await dismissGuide(page);
  await expect(button(page, "学習をはじめる")).toBeVisible();
  const body = page.locator("body");
  await expect(body).toHaveCSS("background-color", "rgb(16, 30, 43)");
  await expect(body).toHaveCSS("color", "rgb(241, 248, 255)");
  await capture(page, "dark");
  await button(page, "学習をはじめる").click();
  await begin(page);
  await expect(field(page)).toHaveCSS("background-color", "rgb(20, 39, 55)");
  await field(page).fill(model);
  await expect(field(page)).toHaveCSS("background-color", "rgb(27, 46, 64)");
  await capture(page, "writing-dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(body).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(field(page)).toHaveValue(model);
  await button(page, "答え合わせ").click();
  await expect(page.getByRole("heading", { name: "正解！" })).toBeVisible();
});

test("the same account syncs progress between browsers despite unavailable localStorage", async ({
  page,
  subject,
  browser,
  baseURL,
}) => {
  const second = await browser.newContext({ baseURL, timezoneId: "America/Los_Angeles" });
  try {
    await identify(second, subject);
    const other = await second.newPage();
    await other.goto("/");
    await dismissGuide(other);
    await expect(button(other, /Unit 1 基本構文 0 \/ 5問/)).toBeVisible();
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("Unavailable", "SecurityError");
        },
      });
    });
    await start(page);
    await field(page).fill(model);
    const pending = page.waitForResponse("**/api/check");
    await button(page, "答え合わせ").click();
    const response = await pending;
    expect(response.request().headers()["x-learn-account"]).toBe(subject);
    const { history } = await response.json();
    expect(history).toMatchObject({ last: true, correct: 1 });
    expect(Object.values(history.daily)).toEqual([1]);
    await expect(page.getByRole("heading", { name: "正解！" })).toBeVisible();
    await page.reload();
    await begin(page);
    await expect(field(page)).toBeVisible();
    await button(page, "演習を閉じる").click();
    await expect(button(page, /Unit 1 基本構文 1 \/ 5問/)).toBeVisible();
    await expect(guide(page)).toHaveCount(0);

    const refresh = Promise.withResolvers<void>();
    await other.route(
      "**/api/catalog",
      async (route) => {
        await refresh.promise;
        await route.continue();
      },
      { times: 1 },
    );
    try {
      // Simulate a tab return because headless pages can stay visible in both contexts.
      await Promise.all([
        other.waitForRequest("**/api/catalog"),
        other.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))),
      ]);
      await expect(other.getByText("読み込み中…", { exact: true })).toHaveCount(0);
      await link(other, "学習記録").click();
      await capture(other, "background-refresh", false);
    } finally {
      refresh.resolve();
    }
    await expect(other.getByText("100%", { exact: true })).toBeVisible();
    const progress = await (await second.request.get("/api/catalog")).json();
    expect(progress.progress).toEqual({ "se-1-1": history });
    expect(JSON.stringify(progress)).not.toContain(model);
  } finally {
    await second.close();
  }
});

test("switching accounts isolates progress and resumes a pending answer for its owner", async ({
  page,
  context,
  subject,
}) => {
  await start(page);
  await field(page).fill(model);
  await button(page, "答え合わせ").click();
  await button(page, "次へ").click();
  await field(page).fill("This pump appears to be broken.");
  const otherID = uniqueSubject();
  await identify(context, otherID);
  const pending = page.waitForResponse("**/api/check");
  await button(page, "答え合わせ").click();
  const stale = await pending;
  expect(stale.status()).toBe(401);
  const { attemptId } = stale.request().postDataJSON();
  expect(attemptId).toEqual(expect.any(String));
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await dismissGuide(page);
  await expect(button(page, /Unit 1 基本構文 0 \/ 5問/)).toBeVisible();
  const other = await (await page.request.get("/api/catalog")).json();
  expect(other.account.id).toBe(otherID);
  expect(other.progress).toEqual({});

  const resumed = page.waitForResponse("**/api/check");
  await identify(context, subject);
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
  );
  const grade = await resumed;
  expect(grade.ok()).toBe(true);
  expect(grade.request().headers()["x-learn-account"]).toBe(subject);
  expect(grade.request().postDataJSON().attemptId).toBe(attemptId);
  await expect(button(page, /Unit 1 基本構文 2 \/ 5問/)).toBeVisible();
});

test("opens an unvisited exercise after preparing the first page for offline learning", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await dismissGuide(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await context.setOffline(true);

  await button(page, "学習をはじめる").click();
  const practice = page.getByRole("heading", { name: "単語を確認", exact: true });
  await expect(practice).toBeVisible();
  await page.reload();
  await expect(practice).toBeVisible();
});

test("caches only visited Japanese font subsets for offline study", async ({ page, context }) => {
  const fontUsage = () =>
    page.evaluate(async () => {
      await document.fonts.ready;
      const japanese = (url: string) => /\/m-plus-rounded-1c-[^/]+\.woff2$/.test(url);
      const requested = new Set(
        performance
          .getEntriesByType("resource")
          .map(({ name }) => name)
          .filter(japanese),
      );
      const cacheName = (await caches.keys()).find((name) =>
        name.startsWith("taskly-learn-shell-"),
      );
      if (!cacheName) throw new Error("Offline shell cache unavailable");
      const cache = await caches.open(cacheName);
      const stored = (await cache.keys()).map(({ url }) => url).filter(japanese);
      return {
        requested: requested.size,
        stored,
        unvisited: stored.filter((url) => !requested.has(url)),
      };
    });

  await page.goto("/");
  await dismissGuide(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const initial = await fontUsage();
  expect(initial.requested).toBeGreaterThan(0);
  expect(initial.unvisited).toEqual([]);

  // After the worker takes control, browser font requests fill the cache on demand.
  await page.reload();
  await expect(button(page, "学習をはじめる")).toBeVisible();
  await expect.poll(async () => (await fontUsage()).stored.length).toBeGreaterThan(0);
  await context.setOffline(true);
  await page.reload();
  await expect(button(page, "学習をはじめる")).toBeVisible();
  expect(
    await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].some(
        ({ family, weight, status }) =>
          family.replaceAll('"', "") === "M PLUS Rounded 1c" &&
          weight === "800" &&
          status === "loaded",
      );
    }),
  ).toBe(true);
});

test("continues studying offline, reopens saved material, and syncs each answer once", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  const progress = page.getByRole("progressbar");
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const initialUrl = page.url();
  await context.setOffline(true);
  await field(page).fill(model);
  await button(page, "答え合わせ").click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("解答を端末に保存");
  await expect(progress).toHaveAttribute("value", "0");
  await capture(page, "learn-offline-queued");
  await button(page, "次へ").click();
  await expect(page.getByText("このポンプは故障しているようだ。")).toBeVisible();
  await field(page).fill("It looks like this pump is out of order.");
  await button(page, "答え合わせ").click();
  await expect(page.getByRole("complementary").getByRole("status")).toContainText("解答 2 件");
  await page.reload();
  await expect(field(page)).toHaveValue("It looks like this pump is out of order.");
  await expect(page.getByRole("complementary").getByRole("status")).toContainText("解答 2 件");
  await expect(progress).toHaveAttribute("value", "0");
  await button(page, "演習を閉じる").click();
  await expect(page).toHaveURL("/");
  await link(page, "学習記録").click();
  await expect(page.getByRole("heading", { name: "学習記録" })).toBeVisible();
  await expect(page.getByText("0%", { exact: true })).toBeVisible();
  const fresh = await context.newPage();
  await fresh.goto(initialUrl);
  await expect(fresh.getByRole("main").getByRole("alert")).toContainText("オンライン");
  await fresh.close();

  await context.setOffline(false);
  await expect
    .poll(async () => {
      const { progress } = await (await page.request.get("/api/catalog")).json();
      return Object.fromEntries(
        Object.entries(progress).map(([id, entry]) => [
          id,
          Object.values((entry as { daily: Record<string, number> }).daily),
        ]),
      );
    })
    .toEqual({ "se-1-1": [1], "se-1-2": [1] });
  await expect(page.getByRole("complementary", { name: "学習の同期" })).toHaveCount(0);
});
