import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ComponentProps, useSyncExternalStore } from "react";
import OverviewLayout from "../../src/app/(learn)/(overview)/layout";
import StudyPage from "../../src/app/(learn)/(overview)/page";
import RecordsPage from "../../src/app/(learn)/(overview)/records/page";
import ReviewPage from "../../src/app/(learn)/(overview)/review/page";
import LearnLayout from "../../src/app/(learn)/layout";
import PracticeLayout from "../../src/app/(learn)/practice/layout";
import PracticePage from "../../src/app/(learn)/practice/page";
import ResultPage from "../../src/app/(learn)/practice/result/page";
import type { Overview } from "../../src/lib/api";
import { today, type Subject } from "../../src/lib/learn";
import { allowOffline, offlineAccount, offlineOwner } from "../../src/lib/offline-learn";
import * as soundEffects from "../../src/lib/sound-effects";

function navigate(href: string, replace = false) {
  if (replace) window.history.replaceState(null, "", href);
  else window.history.pushState(null, "", href);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

const browserLocation = window.location;

function usePathname() {
  return useSyncExternalStore(subscribe, () => browserLocation.pathname);
}

const router = { push: navigate, replace: (href: string) => navigate(href, true) };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  usePathname,
  useSearchParams: () =>
    new URLSearchParams(useSyncExternalStore(subscribe, () => browserLocation.search)),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    replace,
    ...props
  }: ComponentProps<"a"> & { href: string; replace?: boolean }) => (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        event.preventDefault();
        navigate(href, replace);
      }}
    />
  ),
}));

function Page() {
  const path = usePathname();
  return (
    <LearnLayout>
      {path.startsWith("/practice") ? (
        <PracticeLayout>
          {path === "/practice/result" ? <ResultPage /> : <PracticePage />}
        </PracticeLayout>
      ) : (
        <OverviewLayout>
          {path === "/review" ? (
            <ReviewPage />
          ) : path === "/records" ? (
            <RecordsPage />
          ) : (
            <StudyPage />
          )}
        </OverviewLayout>
      )}
    </LearnLayout>
  );
}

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
const account = { id: "11", name: "学習者", admin: false };
const catalog = { subjects: [subject], account, progress: {} };
const overview: Overview = {
  ...catalog,
  subjects: [
    {
      ...subject,
      units: subject.units.map((unit) => ({
        ...unit,
        questions: unit.questions.map(({ id, required }) => ({ id, required })),
      })),
    },
  ],
};
const history = { last: true, correct: 1, daily: { [today()]: 1 } };
const missed = { last: false, correct: 0, daily: { [today()]: 1 } };
const corrected = { last: true, correct: 1, daily: { [today()]: 2 } };
const graded = {
  history,
  correct: true,
  method: "exact",
  model: "This graph shows the relationship between time and temperature.",
  alternatives: ["This graph shows how temperature changes over time."],
  explanation: "主語は単数なので、動詞 show に s を付けます。",
};

const api = vi.fn<typeof fetch>();
const overviewApi = vi.fn<typeof fetch>();
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const link = (name: string) => screen.getByRole("link", { name });
const input = () => screen.getByRole("textbox", { name: "あなたの解答" });

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  api.mockReset();
  overviewApi.mockReset().mockImplementation(async () => new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", ((resource, options) =>
    (String(resource) === "/api/overview" ? overviewApi : api)(
      resource,
      options,
    )) satisfies typeof fetch);
  vi.stubGlobal("scrollTo", vi.fn());
  window.localStorage.setItem(`taskly.learn.guide.seen.${account.id}`, "1");
  window.localStorage.setItem("taskly.learn.guide.seen.12", "1");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

async function open(data: Partial<typeof catalog> = {}) {
  window.history.replaceState(null, "", "/");
  const user = userEvent.setup();
  api.mockResolvedValueOnce(Response.json({ ...catalog, ...data }));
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

it("plays unit and grade cues once and remembers the sound preference", async () => {
  const play = vi.spyOn(soundEffects, "playSoundEffect").mockResolvedValue(undefined);
  const { user, unmount } = await start();
  expect(play.mock.calls).toEqual([["start"]]);

  const wrong = { ...graded, history: missed, correct: false, method: "reject" };
  api.mockResolvedValueOnce(Response.json(wrong));
  await user.type(input(), "No.");
  await user.click(button("答え合わせ"));
  expect(await screen.findByRole("heading", { name: "不正解" })).toBeVisible();
  expect(play.mock.calls).toEqual([["start"], ["incorrect"]]);

  await user.click(button("復習へ進む"));
  api.mockResolvedValueOnce(Response.json({ ...graded, history: corrected }));
  await user.type(input(), graded.model);
  await user.click(button("答え合わせ"));
  expect(await screen.findByRole("heading", { name: "正解！" })).toBeVisible();
  expect(play.mock.calls).toEqual([["start"], ["incorrect"], ["correct"]]);
  await user.click(button("結果を見る"));
  expect(await screen.findByText("全1問正解")).toBeVisible();
  expect(play.mock.calls).toEqual([["start"], ["incorrect"], ["correct"], ["complete"]]);
  await user.click(link("学習に戻る"));

  await user.click(button(/アカウントメニュー/));
  expect(button("効果音")).toHaveAttribute("aria-pressed", "true");
  await user.click(button("効果音"));
  expect(button("効果音")).toHaveAttribute("aria-pressed", "false");
  unmount();

  const reopened = await open();
  await reopened.user.click(button(/アカウントメニュー/));
  expect(button("効果音")).toHaveAttribute("aria-pressed", "false");
});

describe("catalog", () => {
  it.each(["/practice", "/practice/"])(
    "directly loads the full catalog when first opening %s",
    async (path) => {
      navigate(`${path}?unit=se-1`);
      api.mockResolvedValueOnce(Response.json(catalog));
      render(<Page />);
      expect(await screen.findByText(first.prompt)).toBeVisible();
      expect(overviewApi).not.toHaveBeenCalled();
    },
  );

  it("opens records and review while the full catalog is pending", async () => {
    navigate("/records");
    const user = userEvent.setup();
    const progress = { [first.id]: missed };
    const pending = Promise.withResolvers<Response>();
    overviewApi.mockResolvedValueOnce(Response.json({ ...overview, progress }));
    api.mockReturnValueOnce(pending.promise);
    render(<Page />);

    expect(await screen.findByRole("heading", { name: "学習記録" })).toBeVisible();
    expect(screen.getByText("今日")).toHaveTextContent("1問");
    await user.click(link("復習"));
    expect(screen.getByText(/前回間違えた問題\s*1問/)).toBeVisible();
    await user.click(button("復習をはじめる"));
    expect(screen.getByText("読み込み中…")).toBeVisible();
    expect(screen.queryByText(first.prompt)).not.toBeInTheDocument();
    expect(api).toHaveBeenCalledTimes(1);
    expect(api.mock.calls[0][1]?.signal?.aborted).toBe(false);

    await act(async () => pending.resolve(Response.json({ ...catalog, progress })));
    expect(screen.getByText(first.prompt)).toBeVisible();
  });

  it("keeps a loaded overview usable when the background catalog fails", async () => {
    navigate("/review");
    const user = userEvent.setup();
    overviewApi.mockResolvedValueOnce(
      Response.json({ ...overview, progress: { [first.id]: missed } }),
    );
    api.mockResolvedValueOnce(Response.json({}, { status: 400 }));
    render(<Page />);

    expect(await screen.findByText(/前回間違えた問題\s*1問/)).toBeVisible();
    await user.click(button("復習をはじめる"));
    expect(await screen.findByRole("alert")).toHaveTextContent("教材を読み込めませんでした");
    api.mockResolvedValueOnce(Response.json({ ...catalog, progress: { [first.id]: missed } }));
    await user.click(button("再読み込み"));
    expect(await screen.findByText(first.prompt)).toBeVisible();
    expect(overviewApi).toHaveBeenCalledTimes(1);
  });

  it("redirects if the lightweight overview denies the session", async () => {
    const replace = vi.fn();
    vi.stubGlobal("location", { origin: window.location.origin, replace });
    overviewApi.mockResolvedValueOnce(new Response(null, { status: 401 }));
    render(<Page />);
    expect(await screen.findByRole("link", { name: "ログイン" })).toHaveAttribute("href", "/login");
    expect(replace).toHaveBeenCalledWith("/login");
    expect(api).not.toHaveBeenCalled();
  });

  it("waits for a fresh catalog when the overview and offline lease differ", async () => {
    navigate("/records");
    expect(allowOffline("12")).toBe(true);
    overviewApi.mockResolvedValueOnce(Response.json(overview));
    const pending = Promise.withResolvers<Response>();
    api.mockReturnValueOnce(pending.promise);
    render(<Page />);

    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("heading", { name: "学習記録" })).not.toBeInTheDocument();
    expect(offlineAccount()).toBeUndefined();
    expect(localStorage.getItem(offlineOwner)).toMatch(/^12:/);

    const current = { ...account, id: "12", name: "切り替え先の利用者" };
    await act(async () => pending.resolve(Response.json({ ...catalog, account: current })));
    expect(screen.getByRole("heading", { name: "学習記録" })).toBeVisible();
    expect(button(/アカウントメニュー/)).toHaveTextContent(current.name);
  });

  it("displays a writing tip while waiting and cancels the catalog request on unmount", async () => {
    const pending = Promise.withResolvers<Response>();
    api.mockReturnValueOnce(pending.promise);
    const { unmount } = render(<Page />);
    expect(screen.getByText("読み込み中…")).toBeVisible();
    expect(screen.getByText("Tip")).toBeVisible();
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    unmount();
    expect(api.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await act(async () => {
      pending.resolve(Response.json(catalog));
    });
    expect(screen.queryByRole("heading", { name: subject.title })).not.toBeInTheDocument();
  });

  it.each([
    [500, {}, "教材を読み込めませんでした"],
    [200, { ...catalog, subjects: [] }, "現在、学習できる教材がありません"],
    [200, { ...catalog, subjects: [subject, subject] }, "受信したデータを読み取れません"],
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
    api
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(new Response("{"));
    render(<Page />);
    expect(await screen.findByRole("alert")).toHaveTextContent("接続を確認してください");
    await user.click(button("再読み込み"));
    expect(await screen.findByRole("alert")).toHaveTextContent("受信したデータを読み取れません");
  });

  it("ignores legacy browser progress on arrival", async () => {
    const read = vi.spyOn(Storage.prototype, "getItem");
    await open();
    expect(button(/Unit 1\s*基本構文\s*0 \/ 1問/)).toBeEnabled();
    expect(screen.getAllByRole("button", { name: /Unit \d/ })).toHaveLength(7);
    expect(read).not.toHaveBeenCalledWith("taskly.learn.progress.v1");
  });
});

describe("writing", () => {
  it("submits the question ID and trimmed answer, shows the model, then persists only the outcome", async () => {
    const write = vi.spyOn(Storage.prototype, "setItem");
    const { user, unmount } = await start();
    expect(button("答え合わせ")).toBeDisabled();
    await user.click(screen.getByText("ヒント"));
    const phrase = screen.getByText("the relationship between A and B");
    expect(phrase).toBeVisible();
    expect(phrase).toHaveAttribute("lang", "en");
    expect(phrase.parentElement).toHaveTextContent(first.hint);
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
        credentials: "include",
        headers: expect.objectContaining({ "X-Learn-Account": account.id }),
        body: expect.any(String),
      }),
    );
    expect(JSON.parse(String(api.mock.calls[1][1]?.body))).toEqual({
      questionId: first.id,
      answer: graded.model,
      attemptId: expect.stringMatching(/^[a-f0-9-]{36}$/),
    });
    expect(await screen.findByRole("heading", { name: "正解！" })).toHaveFocus();
    expect(screen.getByText("模範解答")).toBeVisible();
    expect(screen.queryByText(graded.alternatives[0])).not.toBeInTheDocument();
    expect(screen.queryByText(graded.explanation)).not.toBeInTheDocument();
    expect(write).not.toHaveBeenCalled();
    expect(JSON.stringify(window.localStorage)).not.toContain(graded.model);
    await user.click(button("結果を見る"));
    unmount();

    const resumed = await open({ progress: { [first.id]: history } });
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
    api.mockResolvedValueOnce(
      Response.json({ error: status === 503 ? "grading_unavailable" : "unavailable" }, { status }),
    );
    await user.click(button("答え合わせ"));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(input()).toHaveValue(graded.alternatives[0]);
    expect(api).toHaveBeenCalledTimes(2);

    api.mockResolvedValueOnce(Response.json({ ...graded, method: "alternative" }));
    await user.click(button("もう一度送信"));
    expect(api.mock.calls[2][1]?.body).toBe(api.mock.calls[1][1]?.body);
    expect(await screen.findByRole("heading", { name: "正解！" })).toBeVisible();
    await user.click(button("演習を閉じる"));
    await user.click(link("学習記録"));
    expect(screen.getByText("今日")).toHaveTextContent("1問");
  });

  it("keeps overlong drafts intact and submits only after correction to 500 code points", async () => {
    const { user } = await start();
    const answer = "𠮷".repeat(500);
    await user.click(input());
    await user.paste(`${answer}𠮷`);
    expect(input()).toHaveValue(`${answer}𠮷`);
    expect(input()).toHaveAttribute("aria-invalid", "true");
    expect(input()).toHaveAccessibleDescription(/501 \/ 500 文字.*500文字以内に短くしてください/);
    expect(screen.getByRole("alert")).toBeVisible();
    expect(button("答え合わせ")).toBeDisabled();
    await user.keyboard("{Shift>}{Enter}{/Shift}");
    expect(api).toHaveBeenCalledTimes(1);
    await user.clear(input());
    await user.paste(answer);
    expect(input()).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(input()).toHaveValue(answer);
    expect(screen.getByText("500 / 500 文字")).toBeVisible();
    api.mockResolvedValueOnce(Response.json(graded));
    await user.click(button("答え合わせ"));
    expect(JSON.parse(String(api.mock.calls[1][1]?.body))).toEqual({
      questionId: first.id,
      answer,
      attemptId: expect.stringMatching(/^[a-f0-9-]{36}$/),
    });
  });

  it("preserves the entire insertion, suffix and caret when replacing a selection", async () => {
    const { user } = await start();
    const field = screen.getByRole<HTMLTextAreaElement>("textbox");
    const prefix = "あ".repeat(497);
    await user.click(field);
    await user.paste(`${prefix}a𠮷。`);
    field.setSelectionRange(prefix.length, prefix.length + 1);
    await user.paste("𠮷野");
    expect(field).toHaveValue(`${prefix}𠮷野𠮷。`);
    expect(field.selectionStart).toBe(prefix.length + 3);
    expect(field.selectionEnd).toBe(prefix.length + 3);
    expect(screen.getByRole("alert")).toBeVisible();
  });

  it("waits for IME composition to finish before validating or submitting", async () => {
    const { user } = await start();
    const field = input();
    const prefix = "a".repeat(499);
    await user.click(field);
    await user.paste(prefix);
    fireEvent.compositionStart(field);
    expect(button("答え合わせ")).toBeDisabled();
    fireEvent.input(field, { target: { value: `${prefix}よし` } });
    expect(field).toHaveValue(`${prefix}よし`);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(fireEvent.keyDown(field, { key: "Enter", shiftKey: true, isComposing: true })).toBe(
      true,
    );
    fireEvent.input(field, { target: { value: `${prefix}𠮷野` } });
    fireEvent.compositionEnd(field);
    expect(field).toHaveValue(`${prefix}𠮷野`);
    expect(screen.getByRole("alert")).toBeVisible();
    expect(button("答え合わせ")).toBeDisabled();
    fireEvent.input(field, { target: { value: `${prefix}𠮷` } });
    expect(field).toHaveValue(`${prefix}𠮷`);
    expect(button("答え合わせ")).toBeEnabled();
    expect(fireEvent.keyDown(field, { key: "Enter", shiftKey: true, keyCode: 229 })).toBe(true);
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("uses a new attempt for an edited draft and for an independent repetition", async () => {
    const { user } = await start();
    await user.click(input());
    await user.paste("Draft");
    api
      .mockRejectedValueOnce(new TypeError("response lost"))
      .mockRejectedValueOnce(new TypeError("response lost"));
    await user.click(button("答え合わせ"));
    expect(await screen.findByRole("alert")).toHaveTextContent("通信できません");
    await user.clear(input());
    await user.paste("New draft");
    const wrong = { ...graded, correct: false, method: "reject", history: missed };
    api.mockResolvedValueOnce(Response.json(wrong));
    await user.click(button("もう一度送信"));
    expect(await screen.findByRole("heading", { name: "不正解" })).toBeVisible();
    await user.click(button("復習へ進む"));
    await user.click(input());
    await user.paste("New draft");
    api.mockResolvedValueOnce(Response.json(wrong));
    await user.click(button("答え合わせ"));
    const attempts = api.mock.calls
      .slice(1)
      .map(([, options]) => JSON.parse(String(options?.body)));
    expect(attempts.map((a) => a.answer)).toEqual(["Draft", "Draft", "New draft", "New draft"]);
    expect(attempts[1]).toEqual(attempts[0]);
    expect(new Set(attempts.map((a) => a.attemptId)).size).toBe(3);
  });

  it("prevents double submission and discards a response that arrives after closing", async () => {
    const { user } = await start();
    const pending = Promise.withResolvers<Response>();
    api.mockReturnValueOnce(pending.promise);
    await user.click(input());
    await user.paste("x".repeat(500));
    expect(input()).toHaveValue("x".repeat(500));
    await user.keyboard("{Shift>}{Enter}{/Shift}");
    expect(button(/採点中/)).toBeDisabled();
    expect(input()).toHaveAttribute("readonly");
    await user.keyboard("{Shift>}{Enter}{/Shift}");
    expect(api).toHaveBeenCalledTimes(2);
    await user.click(button("演習を閉じる"));
    expect(api.mock.calls[1][1]?.signal?.aborted).toBe(true);
    await act(async () => {
      pending.resolve(Response.json(graded));
    });
    expect(button("学習をはじめる")).toBeVisible();
    expect(api).toHaveBeenCalledTimes(2);
  });
});

describe("vocabulary in practice", () => {
  const readingSubject: Subject = {
    ...subject,
    units: [
      {
        id: "se-11",
        title: "技術英文の読解",
        questions: [
          {
            ...first,
            id: "se-11-1",
            format: "reading",
            passage: "The chamber cools when the heater switches off.",
            options: ["槽が冷える。", "槽が温まる。"],
          },
        ],
        vocabulary: [
          { term: "chamber", meaning: "槽" },
          { term: "switch off", meaning: "電源が切れる", forms: ["switches off"] },
        ],
      },
    ],
  };

  it("reviews missed translations before showing the first exercise", async () => {
    const { user } = await open({ subjects: [readingSubject] });
    await user.click(button(/Unit 1\s*技術英文の読解\s*0 \/ 1問/));
    const progress = () => screen.getByRole("progressbar", { name: "演習の進捗" });
    expect(progress()).toHaveAttribute("max", "1");
    expect(progress()).toHaveAttribute("value", "0");
    expect(screen.getByRole("heading", { name: "chamber" })).toHaveFocus();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await user.click(button("電源が切れる"));
    expect(screen.getByRole("heading", { name: "switch off" })).toHaveFocus();
    expect(progress()).toHaveAttribute("value", "0");
    await user.click(button("電源が切れる"));
    expect(screen.getByRole("heading", { name: "間違えた単語の訳" })).toHaveFocus();
    expect(screen.getByText("2語中 1語正解")).toBeVisible();
    expect(screen.getByText("2問中 1問正解")).toBeVisible();
    expect(screen.getByText("槽", { exact: true })).toBeVisible();
    expect(screen.queryByText("switch off")).not.toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await user.click(button("間違えた単語を復習する"));
    expect(screen.getByRole("heading", { name: "chamber" })).toHaveFocus();
    await user.click(button("槽"));
    expect(screen.getByRole("heading", { name: "技術英文の読解" })).toHaveFocus();
    expect(progress()).toHaveAttribute("max", "1");
    expect(progress()).toHaveAttribute("value", "0");

    const chamber = button("chamber");
    await user.tab();
    expect(chamber).toHaveFocus();
    expect(chamber).toHaveAccessibleDescription("槽");
    expect(document.querySelector(".vocabulary-tooltip")).toHaveTextContent("槽");

    const switchOff = button("switches off");
    await user.click(switchOff);
    expect(switchOff).toHaveAccessibleDescription("電源が切れる");
    expect(document.querySelector(".vocabulary-tooltip")).toHaveTextContent("電源が切れる");
    await user.keyboard("{Escape}");
    expect(switchOff).toHaveFocus();
    expect(document.querySelector(".vocabulary-tooltip")).toBeNull();
    await user.click(switchOff);
    await user.click(screen.getByRole("heading", { name: "技術英文の読解" }));
    expect(document.querySelector(".vocabulary-tooltip")).toBeNull();
    expect(button("答え合わせ")).toBeDisabled();
    expect(api).toHaveBeenCalledTimes(1);
    await user.click(button("演習を閉じる"));
    expect(screen.getByRole("heading", { name: subject.title })).toBeVisible();
  });

  it("opens the first exercise on the final correct answer", async () => {
    const { user } = await open({ subjects: [readingSubject] });
    await user.click(button("学習をはじめる"));
    await user.click(button("槽"));
    await user.click(button("電源が切れる"));
    expect(screen.getByRole("heading", { name: "技術英文の読解" })).toHaveFocus();
    expect(screen.getByRole("progressbar", { name: "演習の進捗" })).toHaveAttribute("value", "0");
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("keeps the glossary in review and places the tooltip within the visible viewport", async () => {
    const viewport = Object.assign(new EventTarget(), {
      width: 390,
      height: 300,
      offsetTop: 100,
      offsetLeft: 4,
    });
    vi.stubGlobal("visualViewport", viewport);
    const { user } = await open({
      subjects: [readingSubject],
      progress: { "se-11-1": missed },
    });
    await user.click(link("復習"));
    await user.click(button("復習をはじめる"));
    expect(screen.queryByRole("heading", { name: "単語を確認" })).not.toBeInTheDocument();
    const word = button("chamber");
    const position = vi
      .spyOn(word, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(360, 381, 12, 14));
    await user.click(word);
    const tooltip = document.querySelector(".vocabulary-tooltip");
    expect(tooltip).toHaveStyle({ top: "375px", visibility: "visible" });
    position.mockReturnValue(new DOMRect(360, 50, 12, 14));
    viewport.dispatchEvent(new Event("scroll"));
    expect(tooltip).toHaveStyle({ visibility: "hidden" });
    position.mockReturnValue(new DOMRect(100, 150, 12, 14));
    viewport.dispatchEvent(new Event("resize"));
    expect(tooltip).toHaveStyle({ top: "170px", visibility: "visible" });
    await user.tab();
    expect(button("switches off")).toHaveFocus();
    expect(document.querySelector(".vocabulary-tooltip")).toHaveTextContent("電源が切れる");
  });

  it.each([
    "invalid",
    [{ term: "chamber", meaning: "" }],
    [{ term: "chamber", meaning: "槽", forms: "chambers" }],
    [{ term: "chamber", meaning: "槽", forms: ["CHAMBER"] }],
  ])("shows a retryable catalog error for invalid vocabulary %#", async (vocabulary) => {
    const units = [{ ...readingSubject.units[0], vocabulary }];
    api.mockResolvedValueOnce(Response.json({ ...catalog, subjects: [{ ...subject, units }] }));
    render(<Page />);
    expect(await screen.findByRole("alert")).toHaveTextContent("受信したデータを読み取れません");
  });
});

describe("learning history", () => {
  it("restores the unit link's question mode when returning to the study page", async () => {
    const user = userEvent.setup();
    navigate("/practice?unit=se-1&all=1&remaining=1");
    api.mockResolvedValueOnce(Response.json({ ...catalog, progress: { [first.id]: history } }));
    render(<Page />);
    expect(await screen.findByText(extra.prompt)).toBeVisible();
    await user.click(button("演習を閉じる"));
    expect(button(/全問/)).toHaveAttribute("aria-pressed", "true");
    expect(button(/Unit 1\s*基本構文\s*1 \/ 2問/)).toBeVisible();

    act(() => navigate("/practice?unit=se-1"));
    expect(screen.getByText(first.prompt)).toBeVisible();
    await user.click(button("演習を閉じる"));
    expect(button(/必修/)).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the selected mode across review and invalid unit links", async () => {
    const { user } = await open({ progress: { [first.id]: missed } });
    await user.click(button(/全問/));
    await user.click(link("復習"));
    await user.click(button("復習をはじめる"));
    await user.click(button("演習を閉じる"));
    await user.click(link("学習"));
    expect(button(/全問/)).toHaveAttribute("aria-pressed", "true");

    act(() => navigate("/practice?unit=missing"));
    await user.click(link("学習に戻る"));
    expect(button(/全問/)).toHaveAttribute("aria-pressed", "true");
  });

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
    expect(screen.getByRole("heading", { name: "英語で書いてみよう" })).toHaveFocus();
    expect(input()).toHaveValue("");
    expect(screen.queryByText("ヒント")).not.toBeInTheDocument();
    await user.click(input());
    await user.paste("Water takes in heat.");
    api.mockResolvedValueOnce(
      Response.json({
        history,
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
    expect(screen.getByText("全2問正解")).toBeVisible();
    await user.click(link("学習に戻る"));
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
    await user.click(button("次の教科"));
    expect(screen.getByRole("heading", { name: physics.title })).toBeVisible();
    await user.click(button(/Unit 1\s*力学/));
    expect(screen.getByText(physics.units[0].questions[0].prompt)).toBeVisible();
    await user.click(input());
    await user.paste("kg");
    api.mockResolvedValueOnce(
      Response.json({
        correct: true,
        history,
        method: "exact",
        model: "kg",
        alternatives: [],
        explanation: "質量のSI基本単位はキログラムです。",
      }),
    );
    await user.click(button("答え合わせ"));
    await user.click(button("結果を見る"));
    await user.click(link("学習に戻る"));
    expect(button(/Unit 1\s*力学\s*1 \/ 1問/)).toBeEnabled();
    await user.click(button("つづきから"));
    expect(screen.getByText(physics.units[0].questions[0].prompt)).toBeVisible();
    await user.click(button("演習を閉じる"));
    await user.click(button("前の教科"));
    expect(button(/Unit 1\s*基本構文\s*0 \/ 1問/)).toBeEnabled();
  });
});

it("filters both overview pages and carries the selected subject between them", async () => {
  const physics = {
    id: "physics",
    title: "物理",
    units: [
      {
        id: "p1",
        title: "力学",
        questions: [
          { ...first, id: "p-1" },
          { ...extra, id: "p-2" },
        ],
      },
    ],
  };
  const { user } = await open({
    subjects: [subject, physics],
    progress: { "p-1": missed },
  });
  const select = () => screen.getByRole("combobox", { name: "科目" });
  expect(screen.queryByRole("combobox", { name: "科目" })).not.toBeInTheDocument();

  await user.click(link("復習"));
  expect(select()).toHaveTextContent(subject.title);
  expect(screen.getByText("復習する問題はありません。")).toBeVisible();
  await user.click(select());
  await user.click(screen.getByRole("option", { name: physics.title }));
  expect(button("復習をはじめる")).toBeVisible();

  await user.click(link("学習記録"));
  expect(select()).toHaveTextContent(physics.title);
  expect(screen.getByText("0 / 2問")).toBeVisible();
  select().focus();
  await user.keyboard("{Escape}{Shift}{Control>}{Home}{/Control}");
  expect(select()).toHaveAttribute("aria-expanded", "false");

  await user.keyboard("{ArrowUp}{ArrowUp}");
  expect(screen.getByRole("option", { selected: true })).toHaveTextContent(physics.title);
  await user.keyboard("{Escape}");
  expect(select()).toHaveTextContent(physics.title);

  await user.click(select());
  await user.click(select());
  expect(select()).toHaveAttribute("aria-expanded", "false");

  await user.keyboard("z科学");
  expect(select()).toHaveAttribute(
    "aria-activedescendant",
    screen.getByRole("option", { name: subject.title }).id,
  );
  await user.keyboard("{Tab}");
  expect(select()).toHaveTextContent(subject.title);
  expect(screen.getByText("0 / 8問")).toBeVisible();
  await user.click(select());
  await user.click(screen.getByRole("heading", { name: "学習記録" }));
  expect(select()).toHaveAttribute("aria-expanded", "false");

  select().focus();
  await user.keyboard("{Enter}{End} ");
  expect(select()).toHaveTextContent(physics.title);
  await user.keyboard("{Home}{Enter}");
  expect(select()).toHaveTextContent(subject.title);
  await user.click(link("復習"));
  expect(screen.getByText("復習する問題はありません。")).toBeVisible();
});

describe("review", () => {
  it("repeats only missed questions before showing the results for the whole session", async () => {
    const { user } = await open();
    await user.click(button(/全問/));
    await user.click(button(/Unit 1\s*基本構文\s*0 \/ 2問/));
    const wrong = { ...graded, history: missed, correct: false, method: "reject" };
    await user.type(input(), "No.");
    api.mockResolvedValueOnce(Response.json(wrong));
    await user.click(button("答え合わせ"));
    expect(screen.getByRole("heading", { name: "不正解" })).toBeVisible();
    expect(screen.getByText("模範解答").nextElementSibling).toHaveTextContent(graded.model);
    expect(screen.queryByText("解説")).not.toBeInTheDocument();
    expect(screen.queryByText(graded.explanation)).not.toBeInTheDocument();
    expect(screen.queryByText("別解")).not.toBeInTheDocument();
    expect(screen.queryByText(graded.alternatives[0])).not.toBeInTheDocument();
    await user.click(button("次へ"));

    expect(screen.getByText(extra.prompt)).toBeVisible();
    await user.type(input(), "Water absorbs heat.");
    api.mockResolvedValueOnce(Response.json({ ...graded, model: "Water absorbs heat." }));
    await user.click(button("答え合わせ"));
    expect(screen.queryByRole("button", { name: "結果を見る" })).not.toBeInTheDocument();
    await user.click(button("復習へ進む"));

    expect(screen.getByText(first.prompt)).toBeVisible();
    expect(screen.getByRole("progressbar")).toHaveAttribute("max", "2");
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1");
    expect(screen.getByRole("heading", { name: "英語で書いてみよう" })).toHaveFocus();
    expect(input()).toHaveValue("");
    await user.type(input(), "Still wrong.");
    api.mockResolvedValueOnce(
      Response.json({ ...wrong, history: { ...missed, daily: { [today()]: 2 } } }),
    );
    await user.click(button("答え合わせ"));
    expect(screen.queryByRole("button", { name: "結果を見る" })).not.toBeInTheDocument();
    await user.click(button("復習へ進む"));

    expect(screen.getByText(first.prompt)).toBeVisible();
    expect(input()).toHaveValue("");
    await user.type(input(), graded.model);
    api.mockResolvedValueOnce(
      Response.json({ ...graded, history: { ...corrected, daily: { [today()]: 3 } } }),
    );
    await user.click(button("答え合わせ"));
    await user.click(button("結果を見る"));
    expect(screen.getByText("全2問正解")).toBeVisible();
    await user.click(link("学習に戻る"));
    await user.click(link("復習"));
    expect(screen.getByText("復習する問題はありません。")).toBeVisible();
  });

  it("uses existing misses before opening another unit in the same subject", async () => {
    const { user } = await open({ progress: { [extra.id]: missed } });
    await user.click(button(/Unit 2\s*動詞の構文と受動態/));
    expect(screen.getByText("復習", { exact: true })).toBeVisible();
    expect(screen.getByText(extra.prompt)).toBeVisible();
    expect(screen.getByRole("progressbar")).toHaveAttribute("max", "1");
    await user.type(input(), "Water absorbs heat.");
    api.mockResolvedValueOnce(Response.json({ ...graded, history: corrected }));
    await user.click(button("答え合わせ"));
    await user.click(button("結果を見る"));
    await user.click(link("学習に戻る"));
    await user.click(button(/Unit 2\s*動詞の構文と受動態/));
    expect(screen.getByText(subject.units[1].questions[0].prompt)).toBeVisible();
  });
});

it("shows the same progress in the study, review and history tabs", async () => {
  const { user } = await open();
  await user.click(link("学習記録"));
  expect(screen.getByText("0%")).toBeVisible();
  await user.click(link("復習"));
  expect(screen.getByText("復習する問題はありません。")).toBeVisible();
  await user.click(link("学習に戻る"));
  await user.click(button("学習をはじめる"));
  await user.click(input());
  await user.paste("No.");
  api.mockResolvedValueOnce(
    Response.json({ ...graded, history: missed, correct: false, method: "reject" }),
  );
  await user.click(button("答え合わせ"));
  await user.click(button("演習を閉じる"));
  await user.click(link("復習"));
  await user.click(button("復習をはじめる"));
  expect(screen.getByText(first.prompt)).toBeVisible();
  await user.click(input());
  await user.paste(graded.model);
  api.mockResolvedValueOnce(Response.json({ ...graded, history: corrected }));
  await user.click(button("答え合わせ"));
  await user.click(button("演習を閉じる"));
  expect(screen.getByText("復習する問題はありません。")).toBeVisible();
  await user.click(link("学習記録"));
  expect(screen.getByText("50%")).toBeVisible();
  expect(screen.getByText("1 / 8問")).toBeVisible();
  expect(screen.getByText("今日")).toHaveTextContent("2問");
  await user.click(link("Taskly Learn"));
  expect(link("学習")).toHaveAttribute("aria-current", "page");
});

it("offers all questions when a course contains no required lessons", async () => {
  const user = userEvent.setup();
  const optional = { ...subject, units: [{ ...subject.units[0], questions: [extra] }] };
  api.mockResolvedValueOnce(Response.json({ ...catalog, subjects: [optional] }));
  render(<Page />);
  expect(await screen.findByText(/必修問題はありません/)).toBeVisible();
  await user.click(button(/全問/));
  expect(button(/Unit 1\s*基本構文/)).toBeEnabled();
  await user.click(button(/必修/));
  expect(screen.getByText(/必修問題はありません/)).toBeVisible();
});

describe("account sessions", () => {
  it.each([401, 403])("hides the study session and redirects after a %i grade", async (status) => {
    const replace = vi.fn();
    vi.stubGlobal("location", { origin: window.location.origin, replace });
    const { user } = await start();
    await user.click(input());
    await user.paste("Private draft");
    api.mockResolvedValueOnce(new Response(null, { status }));
    await user.click(button("答え合わせ"));
    expect(replace).toHaveBeenCalledWith("/login");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "ログイン" })).toHaveAttribute("href", "/login");
  });

  it("does not disclose previous progress or menu access when login expires", async () => {
    const replace = vi.fn();
    vi.stubGlobal("location", { origin: window.location.origin, replace });
    const { user } = await open({
      account: { ...account, admin: true },
      progress: { [first.id]: history },
    });
    await user.click(button(/アカウントメニュー/));
    expect(screen.getByRole("link", { name: "管理画面" })).toHaveAttribute("href", "/admin");
    api.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(replace).toHaveBeenCalledWith("/login");
    expect(screen.queryByText(/アカウントメニュー/)).not.toBeInTheDocument();
    expect(screen.queryByText(/基本構文/)).not.toBeInTheDocument();
  });

  it("hides the admin link from a learner, supports keyboard dismissal, and logs out by POST", async () => {
    const { user } = await open({ account: { ...account, name: "" } });
    const toggle = button(/アカウントメニュー/);
    expect(toggle).toHaveTextContent("Taskly ユーザー");
    await user.click(toggle);
    expect(screen.queryByRole("link", { name: "管理画面" })).not.toBeInTheDocument();
    const logout = button("ログアウト").closest("form");
    expect(logout).toHaveAttribute("action", "/auth/logout");
    expect(logout).toHaveAttribute("method", "post");
    await user.tab();
    await user.keyboard("{Escape}");
    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    await user.click(link("学習記録"));
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("takes up the server's latest progress after switching devices", async () => {
    const { user } = await start();
    await user.click(input());
    await user.paste(graded.model);
    api.mockResolvedValueOnce(
      Response.json({ ...graded, history: { last: true, correct: 3, daily: { [today()]: 4 } } }),
    );
    await user.click(button("答え合わせ"));
    await user.click(button("演習を閉じる"));
    await user.click(link("学習記録"));
    expect(screen.getByText("75%")).toBeVisible();
    expect(screen.getByText("今日")).toHaveTextContent("4問");
    expect(screen.getByText(/学習記録はアカウントに保存/)).toBeVisible();
    api.mockResolvedValueOnce(Response.json({ ...catalog, progress: { [first.id]: corrected } }));
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.getByText("50%")).toBeVisible();
    expect(screen.getByText("今日")).toHaveTextContent("2問");
  });
});

describe("tab restoration", () => {
  it("keeps the draft editable when focus returns and reuses the pending refresh", async () => {
    const { user } = await start();
    await user.type(input(), "My answer");
    const refresh = Promise.withResolvers<Response>();
    api.mockReturnValueOnce(refresh.promise);
    act(() => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(api).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("読み込み中…")).not.toBeInTheDocument();
    await user.type(input(), " in progress");
    await act(async () => {
      refresh.resolve(Response.json(catalog));
    });
    expect(input()).toHaveValue("My answer in progress");
  });

  it("retains a draft for the same account but discards it if the account changed while cached", async () => {
    const { user } = await start();
    await user.click(input());
    await user.paste("Draft for this user");
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(api).toHaveBeenCalledTimes(1);
    const refresh = Promise.withResolvers<Response>();
    api.mockReturnValueOnce(refresh.promise);
    hidden.mockReturnValue(false);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(api).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("読み込み中…")).not.toBeInTheDocument();
    await user.type(input(), " in progress");
    await act(async () => {
      refresh.resolve(Response.json(catalog));
    });
    expect(input()).toHaveValue("Draft for this user in progress");
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    api.mockResolvedValueOnce(
      Response.json({ ...catalog, account: { ...account, id: "12", name: "別の利用者" } }),
    );
    await act(async () => {
      window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    });
    expect(button(/アカウントメニュー/)).toHaveTextContent("別の利用者");
    expect(screen.queryByDisplayValue("Draft for this user")).not.toBeInTheDocument();
    await user.click(button("学習をはじめる"));
    expect(input()).toHaveValue("");
  });

  it("keeps the draft and recovers a brief background outage without the offline notice", async () => {
    const { user } = await start();
    const refresh = Promise.withResolvers<Response>();
    api
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockReturnValueOnce(refresh.promise);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.type(input(), "Still editing");
    await waitFor(() => expect(api).toHaveBeenCalledTimes(3));
    expect(screen.queryByText(/端末に保存した教材を表示/)).not.toBeInTheDocument();
    await act(async () => refresh.resolve(Response.json(catalog)));
    expect(input()).toHaveValue("Still editing");
  });

  it("restarts the refresh after grading and resets the results on account change", async () => {
    const { user } = await start();
    const refresh = Promise.withResolvers<Response>();
    const grade = Promise.withResolvers<Response>();
    api
      .mockReturnValueOnce(refresh.promise)
      .mockReturnValueOnce(grade.promise)
      .mockResolvedValueOnce(Response.json({ ...catalog, account: { ...account, id: "12" } }));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await user.click(input());
    await user.paste(graded.model);
    await user.click(button("答え合わせ"));
    expect(api.mock.calls[1][1]?.signal?.aborted).toBe(true);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(api).toHaveBeenCalledTimes(3);
    expect(input()).toBeVisible();
    await act(async () => {
      grade.resolve(Response.json(graded));
    });
    expect(api).toHaveBeenCalledTimes(4);
    expect(button(/Unit 1\s*基本構文\s*0 \/ 1問/)).toBeEnabled();
    expect(screen.queryByText(graded.explanation)).not.toBeInTheDocument();
  });

  it("ignores a slow response superseded by a tab return", async () => {
    const stale = Promise.withResolvers<Response>();
    api.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(Response.json(catalog));
    render(<Page />);
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    hidden.mockReturnValue(false);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(api.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await act(async () => {
      stale.resolve(Response.json({ ...catalog, progress: { [first.id]: history } }));
    });
    expect(button(/Unit 1\s*基本構文\s*0 \/ 1問/)).toBeEnabled();
  });
});

it("saves a disconnected submission locally and never reports a correct result before grading", async () => {
  const { IDBFactory } = await import("fake-indexeddb");
  vi.stubGlobal("indexedDB", new IDBFactory());
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  const { user } = await start();
  online.mockReturnValue(false);
  act(() => window.dispatchEvent(new Event("offline")));
  await user.type(input(), graded.model);
  await user.click(button("答え合わせ"));
  expect(await screen.findByText(/採点を待つ間も学習を続けられます/)).toBeVisible();
  expect(input()).toHaveAttribute("readonly");
  expect(api).toHaveBeenCalledTimes(1);
  await user.click(button("結果を見る"));
  expect(await screen.findByRole("heading", { name: "学習結果" })).toBeVisible();
  expect(screen.queryByText("全1問正解")).not.toBeInTheDocument();
  expect(screen.getByText(/保留中の解答を採点します/)).toBeVisible();
});

it("credits a queued answer only when it is graded, even after advancing", async () => {
  const { IDBFactory } = await import("fake-indexeddb");
  vi.stubGlobal("indexedDB", new IDBFactory());
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  const { user } = await open({ account: { ...account, id: "12" } });
  await user.click(button(/全問/));
  await user.click(button(/Unit 1\s*基本構文\s*0 \/ 2問/));
  online.mockReturnValue(false);
  act(() => window.dispatchEvent(new Event("offline")));
  await user.type(input(), graded.model);
  await user.click(button("答え合わせ"));
  await screen.findByText(/採点を待つ間も学習を続けられます/);
  await user.click(button("次へ"));
  expect(screen.getByText(extra.prompt)).toBeVisible();
  expect(screen.getByRole("progressbar")).toHaveAttribute("value", "0");

  api.mockImplementation(async (url) =>
    String(url).endsWith("/api/check")
      ? Response.json(graded)
      : Response.json({ ...catalog, account: { ...account, id: "12" } }),
  );
  online.mockReturnValue(true);
  act(() => window.dispatchEvent(new Event("online")));
  expect(await screen.findByText("正解 1 / 2")).toBeVisible();
  expect(screen.getByText(extra.prompt)).toBeVisible();
});
