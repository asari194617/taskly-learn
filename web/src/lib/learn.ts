export type Question = { id: string; prompt: string; hint: string; required: boolean };
export type Unit = { id: string; title: string; questions: Question[] };
export type Subject = { id: string; title: string; units: Unit[] };

type History = {
  last: boolean;
  correct: number;
  daily: Record<number, number>;
};

export type Progress = Record<string, History>;

const key = "taskly.learn.progress.v1";

// Convert local calendar dates to consecutive day numbers, even across DST changes.
function today() {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000;
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readHistory(value: unknown): History | undefined {
  if (!object(value)) return;
  const { last, correct, daily } = value;
  if (
    typeof last !== "boolean" ||
    typeof correct !== "number" ||
    !Number.isSafeInteger(correct) ||
    !object(daily)
  )
    return;

  let attempts = 0;
  const counts: Record<number, number> = {};
  for (const [day, count] of Object.entries(daily)) {
    if (
      !/^(0|[1-9]\d{0,7})$/.test(day) ||
      typeof count !== "number" ||
      !Number.isSafeInteger(count) ||
      count < 1
    )
      return;
    counts[Number(day)] = count;
    attempts += count;
  }
  if (!Number.isSafeInteger(attempts) || correct < 0 || correct > attempts) return;
  // A perfect score cannot end with a miss, nor can zero correct answers end with a hit.
  if (last ? correct === 0 : correct === attempts) return;
  return { last, correct, daily: counts };
}

export function load(): Progress {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (!object(raw)) return {};
    const progress: Progress = Object.create(null);
    for (const [id, entry] of Object.entries(raw)) {
      const history = readHistory(entry);
      if (id && history) progress[id] = history;
    }
    return progress;
  } catch {
    return {};
  }
}

export function save(progress: Progress): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

function lookup(progress: Progress, id: string) {
  return Object.hasOwn(progress, id) ? progress[id] : undefined;
}

export function record(progress: Progress, id: string, correct: boolean): Progress {
  const day = today();
  const prior = lookup(progress, id);
  return {
    ...progress,
    [id]: {
      last: correct,
      correct: (prior?.correct ?? 0) + Number(correct),
      daily: { ...prior?.daily, [day]: (prior?.daily[day] ?? 0) + 1 },
    },
  };
}

export function mastered(progress: Progress, question: Question) {
  return lookup(progress, question.id)?.last === true;
}

export function wrong(progress: Progress, question: Question) {
  return lookup(progress, question.id)?.last === false;
}

export function nextUnit(progress: Progress, units: Unit[]) {
  return Math.max(
    0,
    units.findIndex((unit) => unit.questions.some((q) => !mastered(progress, q))),
  );
}

export function stats(progress: Progress, questions: Question[]) {
  const daily = new Map<number, number>();
  let correct = 0;
  let attempts = 0;
  let learned = 0;
  for (const { id } of questions) {
    const history = lookup(progress, id);
    if (!history) continue;
    correct += history.correct;
    learned += Number(history.last);
    for (const [date, count] of Object.entries(history.daily)) {
      const day = Number(date);
      attempts += count;
      daily.set(day, (daily.get(day) ?? 0) + count);
    }
  }
  const now = today();
  const week = Array.from({ length: 7 }, (_, i) => daily.get(now - 6 + i) ?? 0);
  // Yesterday's streak is still active until the learner misses all of today.
  const latest = daily.has(now) ? now : now - 1;
  let days = 0;
  while (daily.has(latest - days)) days++;
  return { correct, attempts, mastered: learned, days, week };
}
