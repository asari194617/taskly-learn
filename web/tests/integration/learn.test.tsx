import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Page from "../../src/app/page";
import { load, type Subject, stats } from "../../src/lib/learn";

const first = {
  id: "se-1-1",
  prompt: "このグラフは時間と温度の関係を示している。",
  hint: "「〜の関係」は the relationship between A and B を使います。",
  required: true,
};
const extra = {
  id: "se-1-2",
  prompt: "水は熱を吸収する。",
  hint: "",
  required: false,
};
const subject: Subject = {
  id: "science-english",
  title: "科学技術英語",
  units: [
    { id: "se-1", title: "基本構文", questions: [first, extra] },
    ...[
      "動詞の構文と受動態",
      "助動詞",
      "不定詞",
      "分詞による修飾",
      "動名詞と不定詞",
      "関係代名詞",
    ].map((title, i) => ({
      id: `se-${i + 2}`,
      title,
      questions: [{ ...first, id: `se-${i + 2}-1`, prompt: `${title}の例題。` }],
    })),
  ],
};
const catalog = { subjects: [subject] };
const graded = {
  correct: true,
  method: "exact",
  model: "This graph shows the relationship between time and temperature.",
  alternatives: ["This graph shows how temperature changes over time."],
  explanation: "主語は単数なので、動詞 show に s を付けます。",
};

const api = vi.fn<typeof fetch>();
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const input = () => screen.getByRole("textbox", { name: "あなたの解答" });
const marks = () => stats(load(), [first, extra]);

beforeEach(() => {
  api.mockReset();
  vi.stubGlobal("fetch", api);
  vi.stubGlobal("scrollTo", vi.fn());
  window.localStorage.setItem("taskly.learn.guide.seen", "1");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

async function open(data = catalog) {
  const user = userEvent.setup();
  api.mockResolvedValueOnce(Response.json(data));
  const view = render(<Page />);
  await screen.findByRole("heading", { name: subject.title });
  return { user, ...view };
}

async function start() {
  const view = await open();
  await view.user.click(button("学習をはじめる"));
  expect(screen.getByText(first.prompt)).toBeVisible();
  return view;
}

describe("catalog", () => {
  it("displays a writing tip while waiting and cancels the catalog request on unmount", async () => {
    const pending = Promise.withResolvers<Response>();
    api.mockReturnValueOnce(pending.promise);
    const { unmount } = render(<Page />);
    expect(screen.getByText("読み込み中…")).toBeVisible();
    expect(screen.getByText("Tip")).toBeVisible();
    unmount();
    expect(api.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await act(async () => {
      pending.resolve(Response.json(catalog));
    });
    expect(screen.queryByRole("heading", { name: subject.title })).not.toBeInTheDocument();
  });

  it.each([
    [500, {}, "教材を読み込めませんでした"],
    [200, { subjects: [] }, "現在、学習できる教材がありません"],
    [200, { subjects: [subject, subject] }, "受信したデータを読み取れません"],
    [200, null, "受信したデータを読み取れません"],
  ] as const)("shows a recoverable catalog error %# (%i)", async (status, data, message) => {
    const user = userEvent.setup();
    api
      .mockResolvedValueOnce(Response.json(data, { status }))
      .mockResolvedValueOnce(Response.json(catalog));
    render(<Page />);
    expect(await screen.findByText(new RegExp(message))).toBeVisible();
    await user.click(button(/再試行|再読み込み|もう一度/));
    expect(await screen.findByRole("heading", { name: subject.title })).toBeVisible();
    expect(api).toHaveBeenCalledTimes(2);
  });

  it("distinguishes a connection failure from an unreadable response on retry", async () => {
    const user = userEvent.setup();
    api.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(new Response("{"));
    render(<Page />);
    expect(await screen.findByRole("alert")).toHaveTextContent("接続を確認してください");
    await user.click(button("再読み込み"));
    expect(await screen.findByRole("alert")).toHaveTextContent("受信したデータを読み取れません");
  });

  it("ignores corrupted progress on arrival", async () => {
    window.localStorage.setItem("taskly.learn.progress.v1", "{");
    await open();
    expect(button(/Unit 1\s*基本構文\s*0 \/ 1問/)).toBeEnabled();
    expect(screen.getAllByRole("button", { name: /Unit \d/ })).toHaveLength(7);
  });
});

describe("writing", () => {
  it("submits the question ID and trimmed answer, shows the model, then persists only the outcome", async () => {
    const { user, unmount } = await start();
    expect(button("答え合わせ")).toBeDisabled();
    await user.click(screen.getByText("ヒント"));
    expect(screen.getByText(first.hint)).toBeVisible();
    await user.click(input());
    await user.paste("  ");
    expect(button("答え合わせ")).toBeDisabled();
    await user.paste(graded.model);
    api.mockResolvedValueOnce(Response.json(graded));
    await user.click(button("答え合わせ"));
    expect(api).toHaveBeenLastCalledWith(
      "/api/check",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ questionId: first.id, answer: graded.model }),
      }),
    );
    expect(await screen.findByRole("heading", { name: "正解！" })).toHaveFocus();
    expect(screen.getByText(graded.alternatives[0])).toBeVisible();
    expect(screen.getByText(graded.explanation)).toBeVisible();
    expect(marks()).toMatchObject({ attempts: 1, mastered: 1 });
    expect(JSON.stringify(window.localStorage)).not.toContain(graded.model);
    await user.click(button("結果を見る"));
    unmount();

    const resumed = await open();
    expect(button(/Unit 1\s*基本構文\s*1 \/ 1問/)).toBeEnabled();
    await resumed.user.click(button("つづきから"));
    expect(screen.getByText(subject.units[1].questions[0].prompt)).toBeVisible();
  });

  it.each([
    [400, "解答は1〜500文字"],
    [404, "問題が見つかりません"],
    [429, "送信回数の上限"],
    [500, "採点できませんでした"],
    [503, "採点を保留しました"],
    [200, "受信したデータを読み取れません"],
  ] as const)("keeps the draft and does not count a failed grade (%i)", async (status, message) => {
    const { user } = await start();
    await user.click(input());
    await user.paste(graded.alternatives[0]);
    api.mockResolvedValueOnce(Response.json({ error: "unavailable" }, { status }));
    await user.click(button("答え合わせ"));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(input()).toHaveValue(graded.alternatives[0]);
    expect(marks().attempts).toBe(0);

    api.mockResolvedValueOnce(Response.json({ ...graded, method: "alternative" }));
    await user.click(button("もう一度送信"));
    expect(await screen.findByRole("heading", { name: "正解！" })).toBeVisible();
    expect(marks().attempts).toBe(1);
  });

  it("prevents double submission and discards a response that arrives after closing", async () => {
    const { user } = await start();
    const pending = Promise.withResolvers<Response>();
    api.mockReturnValueOnce(pending.promise);
    await user.click(input());
    await user.paste("x".repeat(501));
    expect(input()).toHaveValue("x".repeat(500));
    await user.click(button("答え合わせ"));
    expect(button(/採点中/)).toBeDisabled();
    expect(input()).toHaveAttribute("readonly");
    await user.click(button("演習を閉じる"));
    expect(api.mock.calls[1][1]?.signal?.aborted).toBe(true);
    await act(async () => {
      pending.resolve(Response.json(graded));
    });
    expect(button("学習をはじめる")).toBeVisible();
    expect(marks().attempts).toBe(0);
  });
});

describe("learning history", () => {
  it("records the required and extra questions together, while filtering the unit total by mode", async () => {
    const { user } = await open();
    await user.click(button(/全問/));
    await user.click(button(/Unit 1\s*基本構文\s*0 \/ 2問/));
    expect(screen.getByRole("progressbar")).toHaveAttribute("max", "2");
    await user.click(input());
    await user.paste(graded.model);
    api.mockResolvedValueOnce(Response.json(graded));
    await user.click(button("答え合わせ"));
    await user.click(button("次へ"));
    expect(screen.getByText(extra.prompt)).toBeVisible();
    expect(input()).toHaveValue("");
    expect(screen.queryByText("ヒント")).not.toBeInTheDocument();
    await user.click(input());
    await user.paste("Water takes in heat.");
    api.mockResolvedValueOnce(
      Response.json({
        method: "ai",
        correct: true,
        model: "Water absorbs heat.",
        alternatives: [],
        explanation: "「吸収する」は absorb と表せます。",
      }),
    );
    await user.click(button("答え合わせ"));
    expect(screen.getByText("AI判定")).toBeVisible();
    expect(screen.queryByText("別解")).not.toBeInTheDocument();
    await user.click(button("結果を見る"));
    expect(marks()).toMatchObject({ correct: 2, attempts: 2, mastered: 2 });
    await user.click(button("学習に戻る"));
    expect(button(/Unit 1\s*基本構文\s*2 \/ 2問/)).toBeEnabled();
    await user.click(button(/必修/));
    expect(button(/Unit 1\s*基本構文\s*1 \/ 1問/)).toBeEnabled();
  });

  it("keeps per-subject progress separate when the learner switches subjects", async () => {
    const physics = {
      id: "physics",
      title: "物理",
      units: [
        {
          id: "p1",
          title: "力学",
          questions: [{ ...first, id: "p-1", prompt: "質量の単位を書きなさい。" }],
        },
      ],
    };
    const { user } = await open({ subjects: [subject, physics] });
    await user.selectOptions(
      screen.getByRole("combobox"),
      screen.getByRole("option", { name: physics.title }),
    );
    expect(screen.getByRole("heading", { name: physics.title })).toBeVisible();
    await user.click(button(/Unit 1\s*力学/));
    expect(screen.getByText(physics.units[0].questions[0].prompt)).toBeVisible();
    await user.click(input());
    await user.paste("kg");
    api.mockResolvedValueOnce(
      Response.json({
        correct: true,
        method: "exact",
        model: "kg",
        alternatives: [],
        explanation: "質量のSI基本単位はキログラムです。",
      }),
    );
    await user.click(button("答え合わせ"));
    await user.click(button("結果を見る"));
    await user.click(button("学習に戻る"));
    expect(button(/Unit 1\s*力学\s*1 \/ 1問/)).toBeEnabled();
    await user.click(button("つづきから"));
    expect(screen.getByText(physics.units[0].questions[0].prompt)).toBeVisible();
    await user.click(button("演習を閉じる"));
    await user.selectOptions(
      screen.getByRole("combobox"),
      screen.getByRole("option", { name: subject.title }),
    );
    expect(button(/Unit 1\s*基本構文\s*0 \/ 1問/)).toBeEnabled();
  });

  it("allows practice without persistent storage", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage full", "QuotaExceededError");
    });
    const { user } = await start();
    await user.click(input());
    await user.paste(graded.model);
    api.mockResolvedValueOnce(Response.json(graded));
    await user.click(button("答え合わせ"));
    expect(screen.getByRole("heading", { name: "正解！" })).toBeVisible();
    await user.click(button("演習を閉じる"));
    expect(button(/Unit 1\s*基本構文\s*1 \/ 1問/)).toBeEnabled();
    expect(screen.getByRole("alert")).toHaveTextContent("学習記録を保存できません");
    expect(marks().attempts).toBe(0);
  });
});

describe("review", () => {
  it("retries a missed question from the results and removes it from review on success", async () => {
    const { user } = await start();
    await user.click(input());
    await user.paste("No.");
    api.mockResolvedValueOnce(Response.json({ ...graded, correct: false, method: "reject" }));
    await user.click(button("答え合わせ"));
    expect(screen.getByRole("heading", { name: "不正解" })).toBeVisible();
    await user.click(button("結果を見る"));
    expect(screen.getByText("1問中 0問正解")).toBeVisible();
    await user.click(button("間違えた問題を解き直す"));
    expect(screen.getByText(first.prompt)).toBeVisible();
    expect(input()).toHaveValue("");
    await user.click(input());
    await user.paste(graded.model);
    api.mockResolvedValueOnce(Response.json(graded));
    await user.click(button("答え合わせ"));
    await user.click(button("結果を見る"));
    expect(screen.getByText("1問中 1問正解")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "間違えた問題を解き直す" }),
    ).not.toBeInTheDocument();
    expect(marks()).toMatchObject({ attempts: 2, correct: 1, mastered: 1 });
    await user.click(button("学習に戻る"));
    expect(screen.getByTitle("連続学習日数")).toHaveTextContent("1日");
  });
});

it("shows the same progress in the study, review and history tabs", async () => {
  const { user } = await open();
  await user.click(button("学習記録"));
  expect(screen.getByText("0%")).toBeVisible();
  await user.click(button("復習"));
  expect(screen.getByText("復習する問題はありません。")).toBeVisible();
  await user.click(button("学習に戻る"));
  await user.click(button("学習をはじめる"));
  await user.click(input());
  await user.paste("No.");
  api.mockResolvedValueOnce(Response.json({ ...graded, correct: false, method: "reject" }));
  await user.click(button("答え合わせ"));
  await user.click(button("演習を閉じる"));
  await user.click(button("復習"));
  await user.click(button("復習をはじめる"));
  expect(screen.getByText(first.prompt)).toBeVisible();
  await user.click(input());
  await user.paste(graded.model);
  api.mockResolvedValueOnce(Response.json(graded));
  await user.click(button("答え合わせ"));
  await user.click(button("演習を閉じる"));
  expect(screen.getByText("復習する問題はありません。")).toBeVisible();
  await user.click(button("学習記録"));
  expect(screen.getByText("50%")).toBeVisible();
  expect(screen.getByText("1 / 8問")).toBeVisible();
  expect(screen.getByText("今日")).toHaveTextContent("2問");
  await user.click(button("Taskly Learn"));
  expect(button("学習")).toHaveAttribute("aria-current", "page");
});

it("offers all questions when a course contains no required lessons", async () => {
  const user = userEvent.setup();
  const optional = { ...subject, units: [{ ...subject.units[0], questions: [extra] }] };
  api.mockResolvedValueOnce(Response.json({ subjects: [optional] }));
  render(<Page />);
  expect(await screen.findByText(/必修問題はありません/)).toBeVisible();
  await user.click(button(/全問/));
  expect(button(/Unit 1\s*基本構文/)).toBeEnabled();
  await user.click(button(/必修/));
  expect(screen.getByText(/必修問題はありません/)).toBeVisible();
});
