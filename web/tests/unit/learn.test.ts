import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  load,
  mastered,
  nextUnit,
  type Progress,
  type Question,
  record,
  save,
  stats,
  type Unit,
  wrong,
} from "../../src/lib/learn";

const first: Question = { id: "se-1-1", prompt: "最初の問題", hint: "ヒント", required: true };
const second = { ...first, id: "se-2-1", required: false };
const units: Unit[] = [
  { id: "se-1", title: "基本構文", questions: [first] },
  { id: "se-2", title: "動詞", questions: [second] },
];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59, 999));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("writing progress", () => {
  it("distinguishes unanswered, incorrect, corrected, and forgotten questions", () => {
    const empty = {};
    expect(wrong(empty, first)).toBe(false);
    expect(mastered(empty, first)).toBe(false);
    expect(stats(empty, [first])).toEqual({
      correct: 0,
      mastered: 0,
      attempts: 0,
      days: 0,
      week: [0, 0, 0, 0, 0, 0, 0],
    });
    const missed = record(empty, first.id, false);
    const corrected = record(missed, first.id, true);
    const again = record(corrected, first.id, false);
    expect(wrong(missed, first)).toBe(true);
    expect(mastered(corrected, first)).toBe(true);
    expect(wrong(corrected, first)).toBe(false);
    expect(mastered(again, first)).toBe(false);
    expect(stats(again, [first])).toEqual({
      correct: 1,
      mastered: 0,
      attempts: 3,
      days: 1,
      week: [0, 0, 0, 0, 0, 0, 3],
    });
  });

  it("only includes questions in the current subject and mode", () => {
    const one = record({}, first.id, true);
    const both = record(one, second.id, false);
    expect(stats(both, [first])).toEqual(stats(one, [first]));
    expect(stats(both, [first, second])).toEqual({
      correct: 1,
      mastered: 1,
      attempts: 2,
      days: 1,
      week: [0, 0, 0, 0, 0, 0, 2],
    });
    expect(stats(both, []).days).toBe(0);
  });

  it("continues with the earliest incomplete unit and wraps after completion", () => {
    const one = record({}, first.id, true);
    const all = record(one, second.id, true);
    expect(nextUnit({}, [])).toBe(0);
    expect(nextUnit({}, units)).toBe(0);
    expect(nextUnit(one, units)).toBe(1);
    expect(nextUnit(all, units)).toBe(0);
    expect(nextUnit(record(all, first.id, false), units)).toBe(0);
  });

  it("handles inherited property names as ordinary IDs", () => {
    const q = { ...first, id: "__proto__" };
    expect(stats({}, [q]).attempts).toBe(0);
    const p = record({}, q.id, true);
    expect(mastered(p, q)).toBe(true);
    expect(Object.getPrototypeOf(p)).toBe(Object.prototype);
  });

  it("rolls over at local midnight, keeping yesterday's streak until a full day is missed", () => {
    let progress = record({}, first.id, true);
    vi.advanceTimersByTime(1);
    expect(stats(progress, [first])).toMatchObject({ days: 1, week: [0, 0, 0, 0, 0, 1, 0] });
    progress = record(progress, first.id, false);
    expect(stats(progress, [first]).days).toBe(2);
    vi.setSystemTime(new Date(2027, 0, 3));
    expect(stats(progress, [first]).days).toBe(0);
    expect(stats(record(progress, first.id, true), [first]).days).toBe(1);
  });

  it.each([new Date(2026, 2, 8), new Date(2026, 10, 1)])(
    "uses calendar days even if midnight is not 24 hours away on %s",
    (day) => {
      vi.setSystemTime(day);
      const initial = record({}, first.id, true);
      vi.setSystemTime(new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1));
      const p = record(initial, first.id, true);
      expect(stats(p, [first])).toMatchObject({ days: 2, week: [0, 0, 0, 0, 0, 1, 1] });
    },
  );

  it("keeps a streak older than seven days over a leap day", () => {
    let progress: Progress = {};
    for (let i = 0; i < 8; i++) {
      vi.setSystemTime(new Date(2028, 1, 26 + i));
      progress = record(progress, first.id, true);
    }
    expect(stats(progress, [first])).toEqual({
      correct: 8,
      attempts: 8,
      mastered: 1,
      days: 8,
      week: [1, 1, 1, 1, 1, 1, 1],
    });
  });
});

describe("local progress storage", () => {
  it("persists counters and last outcome without question or answer content", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (name: string) => values.get(name) ?? null,
      setItem: (name: string, value: string) => values.set(name, value),
    });
    const p = record(load(), first.id, false);
    expect(save(p)).toBe(true);
    expect(load()).toEqual(p);
    expect(Object.keys(load()[first.id]).sort()).toEqual(["correct", "daily", "last"]);
    expect(values.size).toBe(1);
  });

  it.each(["", "}{", "null", "false", "0", "[]", '"text"'])("ignores malformed state %j", (raw) => {
    vi.stubGlobal("localStorage", { getItem: () => raw });
    expect(load()).toEqual({});
  });

  it("recovers valid questions and removes invalid counters or unrecognized fields", () => {
    const valid = record({}, first.id, true)[first.id];
    const raw = {
      [first.id]: { ...valid, answer: "private" },
      "": valid,
      old: null,
      badType: { ...valid, last: 1 },
      badCounter: { ...valid, correct: "1" },
      badDate: { ...valid, daily: { "1e5": 1 } },
      noAttempts: { ...valid, daily: {} },
      zero: { ...valid, daily: { 1: 0 } },
      negativeCorrect: { ...valid, correct: -1 },
      negative: { ...valid, daily: { 1: -1 } },
      fraction: { ...valid, daily: { 1: 1.5 } },
      invalid: { ...valid, correct: 3 },
      inconsistent: { ...valid, last: false },
      array: { ...valid, daily: [1] },
    };
    vi.stubGlobal("localStorage", { getItem: () => JSON.stringify(raw) });
    expect(load()).toEqual({ [first.id]: valid });
  });

  it("preserves in-memory practice when reads are blocked or storage is full", () => {
    vi.stubGlobal("localStorage", {
      getItem() {
        throw new Error("SecurityError");
      },
      setItem() {
        throw new Error("QuotaExceededError");
      },
    });
    const p = record(load(), first.id, true);
    expect(save(p)).toBe(false);
    expect(mastered(p, first)).toBe(true);
  });
});
