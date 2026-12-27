import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { catalog, check } from "../../src/lib/api";
import { learnerEndpoint } from "../../src/lib/origins";

const question = {
  id: "se-1-1",
  prompt: "このグラフは時間と温度の関係を示している。",
  hint: "",
  required: true,
};
const unit = { id: "se-1", title: "基本構文", questions: [question] };
const subject = { id: "science-english", title: "科学技術英語", units: [unit] };
const solution = {
  correct: true,
  method: "exact",
  model: "This graph shows the relationship between time and temperature.",
  alternatives: ["This graph shows how temperature changes over time."],
  explanation: "主語は単数なので、動詞 show に s を付けます。",
};
const fetchMock = vi.fn<typeof fetch>();
const signal = new AbortController().signal;
const submit = () => check(question.id, solution.model, signal);
const invalid = /データを読み取れません/;

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("production API", () => {
  it("uses the dedicated endpoint without browser credentials for reading and grading", async () => {
    vi.stubGlobal("location", { origin: "https://learn.taskly.iy0306.com" });
    fetchMock
      .mockResolvedValueOnce(Response.json({ subjects: [subject] }))
      .mockResolvedValueOnce(Response.json(solution));
    await catalog(signal);
    await submit();
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://api.learn.taskly.iy0306.com/api/catalog",
      expect.objectContaining({ credentials: "omit", redirect: "error" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://api.learn.taskly.iy0306.com/api/check",
      expect.objectContaining({ credentials: "omit", method: "POST", redirect: "error" }),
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

describe("catalog", () => {
  it("preserves course order and only exposes learner-facing fields", async () => {
    const second = {
      id: "physics",
      title: "物理",
      units: [{ ...unit, id: "p1", questions: [{ ...question, id: "p1_1", required: false }] }],
    };
    const source = { ...subject, units: [{ ...unit, questions: [{ ...question, ...solution }] }] };
    fetchMock.mockResolvedValue(Response.json({ subjects: [source, second] }));
    await expect(catalog(signal)).resolves.toEqual([subject, second]);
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
    fetchMock.mockResolvedValue(Response.json(payload));
    await expect(catalog(signal)).rejects.toThrow(invalid);
  });

  it.each([{ id: "" }, { prompt: "  " }, { hint: false }, { required: 1 }])(
    "rejects invalid question %j",
    async (change) => {
      const units = [{ ...unit, questions: [{ ...question, ...change }] }];
      fetchMock.mockResolvedValue(Response.json({ subjects: [{ ...subject, units }] }));
      await expect(catalog(signal)).rejects.toThrow(invalid);
    },
  );

  it("distinguishes empty courses from temporary outages", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ subjects: [] }))
      .mockResolvedValueOnce(new Response("", { status: 503 }));
    await expect(catalog(signal)).rejects.toThrow(/教材がありません/);
    await expect(catalog(signal)).rejects.toThrow(/教材を読み込めません/);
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
    const result = { ...solution, method, correct };
    fetchMock.mockResolvedValue(Response.json(result));
    await expect(submit()).resolves.toEqual(result);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/check",
      expect.objectContaining({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: question.id, answer: solution.model }),
        redirect: "error",
      }),
    );
  });

  it("allows a 64-character ID, 500 Unicode characters and no alternatives", async () => {
    const result = { ...solution, alternatives: [] };
    fetchMock.mockResolvedValue(Response.json(result));
    await expect(check("A".repeat(64), "𠮷".repeat(500), signal)).resolves.toEqual(result);
  });

  it.each([
    ["bad id", "A"],
    ["", "A"],
    [question.id, " \n　"],
    [question.id, "a".repeat(501)],
  ])("rejects invalid input before sending", async (id, answer) => {
    await expect(check(id, answer, signal)).rejects.toThrow(/問題が見つかりません|1〜500文字/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    { correct: "true" },
    { method: "pending" },
    { method: "reject" },
    { correct: false },
    { model: " " },
    { explanation: null },
    { alternatives: null },
    { alternatives: [""] },
    { alternatives: ["a", "a"] },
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
    const pending = check(question.id, solution.model, stop.signal);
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
