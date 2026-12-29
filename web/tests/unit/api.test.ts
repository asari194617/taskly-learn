import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { catalog, check, overview, SessionExpired } from "../../src/lib/api";
import { learnerEndpoint } from "../../src/lib/origins";

const question = {
  id: "se-1-1",
  prompt: "このグラフは時間と温度の関係を示している。",
  hint: "",
  required: true,
};
const unit = { id: "se-1", title: "基本構文", questions: [question] };
const subject = { id: "science-english", title: "科学技術英語", units: [unit] };
const account = { id: "18446744073709551615", name: "受講者", admin: false };
const auth = { account, progress: {} };
const history = { last: true, correct: 1, daily: { 20001: 1 } };
const solution = {
  history,
  correct: true,
  method: "exact",
  model: "This graph shows the relationship between time and temperature.",
};
const fetchMock = vi.fn<typeof fetch>();
const signal = new AbortController().signal;
const submit = () => check(account.id, question.id, solution.model, signal);
const invalid = /データを読み取れません/;

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("validates optional presentation metadata from the catalog", async () => {
  const figure = { src: "/lesson-media/addition.webp", alt: "数直線" };
  const exercise = {
    ...question,
    format: "reading",
    passage: "整数の加法",
    options: ["2", "3"],
    generalChoice: true,
    figure,
  };
  const newSubject = {
    ...subject,
    theme: "blue",
    icon: "activity",
    artwork: "/lesson-media/math.jpg",
    units: [{ ...unit, questions: [exercise] }],
  };
  fetchMock.mockResolvedValueOnce(Response.json({ ...auth, subjects: [newSubject] }));
  expect((await catalog(signal)).subjects).toEqual([newSubject]);

  for (const invalidFigure of [
    { ...figure, src: "https://example.com/addition.webp" },
    { ...figure, src: "/lesson-media/../addition.webp" },
    { ...figure, alt: " " },
  ]) {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        ...auth,
        subjects: [
          {
            ...newSubject,
            units: [{ ...unit, questions: [{ ...exercise, figure: invalidFigure }] }],
          },
        ],
      }),
    );
    await expect(catalog(signal)).rejects.toThrow(invalid);
  }
});

describe("production API", () => {
  it("uses the dedicated endpoint with browser credentials for reading and grading", async () => {
    vi.stubGlobal("location", { origin: "https://learn.taskly.iy0306.com" });
    fetchMock
      .mockResolvedValueOnce(Response.json({ ...auth, subjects: [subject] }))
      .mockResolvedValueOnce(Response.json(solution));
    await catalog(signal);
    await submit();
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://api.learn.taskly.iy0306.com/api/catalog",
      expect.objectContaining({ credentials: "include", redirect: "error", cache: "no-store" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://api.learn.taskly.iy0306.com/api/check",
      expect.objectContaining({
        credentials: "include",
        method: "POST",
        redirect: "error",
        cache: "default",
      }),
    );
  });

  it.each([
    "http://learn.taskly.iy0306.com",
    "https://learn.taskly.iy0306.com.test",
    "https://learn.taskly.iy0306.com:1234",
    "http://localhost:3472",
  ])("keeps %s isolated from production", (origin) => {
    expect(learnerEndpoint("/api/check", origin)).toBe("/api/check");
  });
});

describe("overview", () => {
  const brief = { id: question.id, required: true };
  const compact = {
    ...subject,
    theme: "teal",
    icon: "book",
    units: [{ ...unit, questions: [brief, { id: "se-1-extra", required: false }] }],
  };
  const progress = { [brief.id]: history };

  it("uses the same-origin summary and preserves metadata and progress without full questions", async () => {
    vi.stubGlobal("location", { origin: "https://learn.taskly.iy0306.com" });
    fetchMock.mockResolvedValueOnce(Response.json({ account, progress, subjects: [compact] }));

    await expect(overview(signal)).resolves.toEqual({ account, progress, subjects: [compact] });
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "/api/overview",
      expect.objectContaining({ credentials: "include", redirect: "error", cache: "default" }),
    );
  });

  it.each([
    { questions: [{ id: brief.id }] },
    { questions: [{ ...brief, required: 1 }] },
    { questions: [brief, brief] },
  ])("rejects invalid or duplicate compact questions", async ({ questions }) => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        ...auth,
        subjects: [{ ...subject, units: [{ ...unit, questions }] }],
      }),
    );
    await expect(overview(signal)).rejects.toThrow(invalid);
  });

  it("signals an expired session", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
    await expect(overview(signal)).rejects.toBeInstanceOf(SessionExpired);
  });
});

describe("catalog", () => {
  it("keeps the unit glossary with its display order and alternate forms", async () => {
    const vocabulary = [
      { term: "measure", meaning: "測る", forms: ["measured"] },
      { term: "flow rate", meaning: "流量" },
    ];
    const units = [{ ...unit, vocabulary }];
    fetchMock.mockResolvedValue(Response.json({ ...auth, subjects: [{ ...subject, units }] }));
    await expect(catalog(signal)).resolves.toEqual({ ...auth, subjects: [{ ...subject, units }] });
  });

  it.each([
    {},
    [null],
    [{ term: "", meaning: "測る" }],
    [{ term: "measure", meaning: " " }],
    [{ term: "measure", meaning: "測る", forms: [42] }],
    [{ term: "measure", meaning: "測る", forms: ["MEASURE"] }],
    [{ term: ".*", meaning: "測る" }],
  ])("rejects invalid or ambiguous vocabulary %j", async (vocabulary) => {
    const units = [{ ...unit, vocabulary }];
    fetchMock.mockResolvedValue(Response.json({ ...auth, subjects: [{ ...subject, units }] }));
    await expect(catalog(signal)).rejects.toThrow(invalid);
  });

  it("preserves course order and only exposes learner-facing fields", async () => {
    const second = {
      id: "physics",
      title: "物理",
      units: [{ ...unit, id: "p1", questions: [{ ...question, id: "p1_1", required: false }] }],
    };
    const source = { ...subject, units: [{ ...unit, questions: [{ ...question, ...solution }] }] };
    fetchMock.mockResolvedValue(Response.json({ ...auth, subjects: [source, second] }));
    await expect(catalog(signal)).resolves.toEqual({ ...auth, subjects: [subject, second] });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/catalog",
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it.each([
    null,
    [],
    {},
    { subjects: [null] },
    { subjects: [subject, subject] },
    { subjects: [{ ...subject, id: "a".repeat(65) }] },
    { subjects: [{ ...subject, title: null }] },
    { subjects: [{ ...subject, units: [] }] },
    { subjects: [{ ...subject, units: [{ ...unit, title: " " }] }] },
    { subjects: [{ ...subject, units: [unit, { ...unit, id: "u2" }] }] },
  ])("rejects invalid or ambiguous catalogs %j", async (payload) => {
    fetchMock.mockResolvedValue(
      Response.json(payload && !Array.isArray(payload) ? { ...auth, ...payload } : payload),
    );
    await expect(catalog(signal)).rejects.toThrow(invalid);
  });

  it("preserves the format, source text and option order", async () => {
    const choice = {
      ...question,
      format: "grammar",
      passage: "The fan is spinning.",
      options: ["is spinning", "the fan", "𠮷".repeat(500)],
    };
    const units = [{ ...unit, questions: [choice] }];
    fetchMock.mockResolvedValue(Response.json({ ...auth, subjects: [{ ...subject, units }] }));
    await expect(catalog(signal)).resolves.toEqual({ ...auth, subjects: [{ ...subject, units }] });
  });

  it.each([
    { id: "" },
    { prompt: "  " },
    { hint: false },
    { required: 1 },
    { format: "unknown" },
    { format: "translation", passage: " " },
    { format: "reading", passage: "A test." },
    { format: "grammar", passage: "A test.", options: ["one"] },
    { format: "grammar", passage: "A test.", options: ["one", "one"] },
    { format: "grammar", passage: "A test.", options: ["one", " "] },
    { format: "grammar", passage: "A test.", options: ["one", "x".repeat(501)] },
    { format: "reading", passage: "A test.", options: ["one", "𠮷".repeat(501)] },
    { format: "writing", options: ["one", "two"] },
  ])("rejects invalid question %j", async (change) => {
    const units = [{ ...unit, questions: [{ ...question, ...change }] }];
    fetchMock.mockResolvedValue(Response.json({ ...auth, subjects: [{ ...subject, units }] }));
    await expect(catalog(signal)).rejects.toThrow(invalid);
  });

  it("distinguishes empty courses from continued temporary outages", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ ...auth, subjects: [] }))
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(new Response("", { status: 503 }));
    await expect(catalog(signal)).rejects.toThrow(/教材がありません/);
    await expect(catalog(signal)).rejects.toThrow(/教材を読み込めません/);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

describe("check", () => {
  it.each([
    ["exact", true],
    ["alternative", true],
    ["reject", false],
    ["ai", false],
    ["ai", true],
  ])("accepts %s with correct=%s", async (method, correct) => {
    const result = {
      ...solution,
      method,
      correct,
      history: { ...history, last: correct, correct: Number(correct) },
    };
    fetchMock.mockResolvedValue(Response.json(result));
    await expect(submit()).resolves.toEqual(result);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/check",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Learn-Account": account.id },
        body: JSON.stringify({ questionId: question.id, answer: solution.model }),
        redirect: "error",
      }),
    );
  });

  it("keeps the latest history when an earlier attempt is replayed", async () => {
    const attemptId = crypto.randomUUID();
    const latest = { last: false, correct: 1, daily: { 1: 2 } };
    const replay = { ...solution, history: latest, replayed: true };
    fetchMock.mockImplementation(async () => Response.json(replay));
    await expect(
      check(account.id, question.id, solution.model, signal, attemptId),
    ).resolves.toEqual({
      ...solution,
      history: latest,
    });
    await expect(submit()).rejects.toThrow(invalid);
  });

  it("allows a 64-character ID and 500 Unicode characters and reads the explanation without alternatives", async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        ...solution,
        alternatives: ["This graph shows how temperature changes over time."],
        explanation: "主語は単数なので、動詞 show に s を付けます。",
      }),
    );
    await expect(check(account.id, "A".repeat(64), "𠮷".repeat(500), signal)).resolves.toEqual({
      ...solution,
      explanation: "主語は単数なので、動詞 show に s を付けます。",
    });
  });

  it.each([
    ["bad id", "A"],
    ["", "A"],
    [question.id, " \n　"],
    [question.id, "a".repeat(501)],
    [question.id, "𠮷".repeat(501)],
  ])("rejects invalid input before sending", async (id, answer) => {
    await expect(check(account.id, id, answer, signal)).rejects.toThrow(
      /問題が見つかりません|1〜500文字/,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    { correct: "true" },
    { method: "pending" },
    { history: undefined },
    { history: { ...history, last: false, correct: 0 } },
    { method: "reject" },
    { correct: false },
    { model: " " },
  ])("rejects malformed grades %j", async (change) => {
    fetchMock.mockResolvedValue(Response.json({ ...solution, ...change }));
    await expect(submit()).rejects.toThrow(invalid);
  });

  it.each([
    [400, /1〜500文字/],
    [404, /問題が見つかりません/],
    [429, /送信回数の上限/],
    [500, /採点できません/],
    [503, /採点を保留/],
  ])(
    "maps HTTP %i to a retryable error without grading or automatic retries",
    async (status, message) => {
      fetchMock.mockResolvedValue(new Response("unexpected server output", { status }));
      await expect(submit()).rejects.toThrow(message);
      expect(fetchMock).toHaveBeenCalledOnce();
    },
  );
});

describe("transport", () => {
  it("recovers a catalog read after a brief gateway failure", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(Response.json({ ...auth, subjects: [subject] }));
    await expect(catalog(signal)).resolves.toEqual({ ...auth, subjects: [subject] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("replays a grading request with the same ID and answer after a lost response", async () => {
    const attemptId = crypto.randomUUID();
    const answeredAt = "2026-12-28T06:30:00Z";
    fetchMock
      .mockRejectedValueOnce(new TypeError("connection closed"))
      .mockResolvedValueOnce(Response.json({ ...solution, replayed: true }));
    await expect(
      check(account.id, question.id, solution.model, signal, attemptId, answeredAt),
    ).resolves.toEqual(solution);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [path, first] = fetchMock.mock.calls[0];
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      path,
      expect.objectContaining({ method: "POST", headers: first?.headers, body: first?.body }),
    );
    expect(JSON.parse(String(first?.body))).toMatchObject({ attemptId, answeredAt });
  });

  it("respects a server retry delay", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 503, headers: { "Retry-After": "2" } }),
    );
    await expect(catalog(signal)).rejects.toMatchObject({ status: 503, retryAfter: 2000 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not retry when the browser is offline", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      fetchMock.mockRejectedValueOnce(new TypeError("connection closed"));
      await expect(catalog(signal)).rejects.toMatchObject({ network: true });
      expect(fetchMock).toHaveBeenCalledOnce();
    } finally {
      online.mockRestore();
    }
  });

  it("cancels a retry before sending a second request", async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 502 }));
    const rejected = expect(catalog(stop.signal)).rejects.toThrow(/通信を中止/);
    await vi.advanceTimersByTimeAsync(10);
    stop.abort();
    await rejected;
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("never exposes network or parsing diagnostics", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("internal host"))
      .mockResolvedValueOnce(new Response("unexpected output"));
    await expect(submit()).rejects.toThrow("通信できませんでした。接続を確認してください。");
    await expect(catalog(signal)).rejects.toThrow(invalid);
  });

  it("does not fetch with an already cancelled signal", async () => {
    const stop = new AbortController();
    stop.abort();
    await expect(catalog(stop.signal)).rejects.toThrow(/通信を中止/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("cancels a pending request when leaving the lesson", async () => {
    const stop = new AbortController();
    fetchMock.mockResolvedValue(Response.json(solution));
    const pending = check(account.id, question.id, solution.model, stop.signal);
    stop.abort();
    await expect(pending).rejects.toThrow(/通信を中止/);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it.each([10000, 25000])("enforces the %i ms deadline", async (ms) => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const rejected = expect(ms === 10000 ? catalog(signal) : submit()).rejects.toThrow(
      /タイムアウト/,
    );
    await vi.advanceTimersByTimeAsync(ms - 1);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await rejected;
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("authenticated study", () => {
  it.each([401, 403])("requires a new session on status %i", async (status) => {
    fetchMock.mockImplementation(async () => new Response(null, { status }));
    await expect(catalog(signal)).rejects.toBeInstanceOf(SessionExpired);
    await expect(submit()).rejects.toBeInstanceOf(SessionExpired);
  });
  it.each(["", "　 "])("falls back to a display name when none is provided", async (name) => {
    fetchMock.mockResolvedValue(
      Response.json({ subjects: [subject], account: { ...account, name }, progress: {} }),
    );
    expect((await catalog(signal)).account.name).toBe("Taskly ユーザー");
  });
  it.each(["0", "-1", "01", "18446744073709551616", "1e2", " 1"])(
    "rejects non-canonical account %s",
    async (id) => {
      await expect(check(id, question.id, solution.model, signal)).rejects.toThrow(invalid);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
  it.each([
    { account: null },
    { account: { ...account, admin: 0 } },
    { account: { ...account, id: 1 } },
    { account: { ...account, name: null } },
    { progress: [] },
    { progress: { "bad id": history } },
    { progress: { [question.id]: null } },
  ])("rejects malformed user data %#", async (changes) => {
    fetchMock.mockResolvedValue(Response.json({ subjects: [subject], ...auth, ...changes }));
    await expect(catalog(signal)).rejects.toThrow(invalid);
  });
  it("keeps only the display profile and history counters", async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        subjects: [subject],
        account: { ...account, other: "unused" },
        progress: { [question.id]: { ...history, answer: "ignored" } },
      }),
    );
    await expect(catalog(signal)).resolves.toEqual({
      subjects: [subject],
      account,
      progress: { [question.id]: history },
    });
  });
});
