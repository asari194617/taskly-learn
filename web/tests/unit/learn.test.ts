import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  today,
  dayLabel,
  readHistory,
  mastered,
  nextUnit,
  type Progress,
  type Question,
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
  vi.setSystemTime(new Date("2026-12-31T23:59:59.999+09:00"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function record(progress: Progress, id: string, correct: boolean): Progress {
  const prior = Object.hasOwn(progress, id) ? progress[id] : undefined;
  return {
    ...progress,
    [id]: {
      last: correct,
      correct: (prior?.correct ?? 0) + Number(correct),
      daily: { ...prior?.daily, [today()]: (prior?.daily[today()] ?? 0) + 1 },
    },
  };
}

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

  it("rolls over at midnight in Japan, keeping yesterday's streak until a full day is missed", () => {
    let progress = record({}, first.id, true);
    expect(dayLabel(today())).toBe("12/31");
    vi.advanceTimersByTime(1);
    expect(dayLabel(today())).toBe("1/1");
    expect(stats(progress, [first])).toMatchObject({ days: 1, week: [0, 0, 0, 0, 0, 1, 0] });
    progress = record(progress, first.id, false);
    expect(stats(progress, [first]).days).toBe(2);
    vi.setSystemTime(new Date("2027-01-03T00:00:00+09:00"));
    expect(stats(progress, [first]).days).toBe(0);
    expect(stats(record(progress, first.id, true), [first]).days).toBe(1);
  });

  it("keeps a streak older than seven days over a leap day", () => {
    let progress: Progress = {};
    for (let i = 0; i < 8; i++) {
      vi.setSystemTime(new Date(Date.UTC(2028, 1, 26 + i)));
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

describe("server history", () => {
  const valid = { last: true, correct: 1, daily: { 0: 1 } };
  it("only returns validated counters", () => {
    expect(readHistory({ ...valid, answer: "unused" })).toEqual(valid);
  });
  it.each([
    null,
    { ...valid, last: 1 },
    { ...valid, correct: "1" },
    { ...valid, daily: { "1e5": 1 } },
    { ...valid, daily: {} },
    { ...valid, daily: { 1: 0 } },
    { ...valid, correct: -1 },
    { ...valid, daily: { 1: -1 } },
    { ...valid, daily: { 1: 1.5 } },
    { ...valid, correct: 3 },
    { ...valid, last: false },
    { ...valid, daily: [1] },
    { ...valid, daily: { 1: Number.MAX_SAFE_INTEGER, 2: 2 } },
  ])("rejects malformed counters %#", (entry) => {
    expect(readHistory(entry)).toBeUndefined();
  });
});
