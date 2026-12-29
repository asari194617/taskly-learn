export const exerciseFormats = [
  "writing",
  "grammar",
  "rewrite",
  "composition",
  "reading",
  "translation",
] as const;

export type ExerciseFormat = (typeof exerciseFormats)[number];

export const answerLimit = 500;

// Match the Go API's Unicode code point count, including supplementary characters.
export function answerLength(value: string) {
  return Array.from(value).length;
}

export type OverviewQuestion = {
  id: string;
  required: boolean;
};
export type Question = OverviewQuestion & {
  prompt: string;
  hint: string;
  format?: ExerciseFormat;
  passage?: string;
  options?: string[];
  generalChoice?: boolean;
  figure?: { src: string; alt: string };
};
export type VocabularyTerm = { term: string; meaning: string; forms?: string[] };
export type OverviewUnit<Q extends OverviewQuestion = OverviewQuestion> = {
  id: string;
  title: string;
  questions: Q[];
};
export type Unit = OverviewUnit<Question> & {
  vocabulary?: VocabularyTerm[];
};
export type SubjectAppearance = {
  theme?: "teal" | "blue";
  icon?: "book" | "activity";
  artwork?: string;
};
export type OverviewSubject<U extends OverviewUnit = OverviewUnit> = SubjectAppearance & {
  id: string;
  title: string;
  units: U[];
};
export type Subject = OverviewSubject<Unit>;

export type Account = { id: string; name: string; admin: boolean };
export type History = {
  last: boolean;
  correct: number;
  daily: Record<number, number>;
};

export type Progress = Record<string, History>;

// Use the same JST epoch days as the API, independent of the device time zone.
const dayMs = 86_400_000;
export function today() {
  return Math.floor((Date.now() + 9 * 3_600_000) / dayMs);
}

export function dayLabel(epochDay: number) {
  const date = new Date(epochDay * dayMs);
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function readHistory(value: unknown): History | undefined {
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

function lookup(progress: Progress, id: string) {
  return Object.hasOwn(progress, id) ? progress[id] : undefined;
}

export function mastered(progress: Progress, question: Pick<OverviewQuestion, "id">) {
  return lookup(progress, question.id)?.last === true;
}

export function wrong(progress: Progress, question: Pick<OverviewQuestion, "id">) {
  return lookup(progress, question.id)?.last === false;
}

export function nextUnit(progress: Progress, units: OverviewUnit[]) {
  return Math.max(
    0,
    units.findIndex((unit) => unit.questions.some((q) => !mastered(progress, q))),
  );
}

export function stats(
  progress: Progress,
  questions: Pick<OverviewQuestion, "id">[],
  now = today(),
) {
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
  const week = Array.from({ length: 7 }, (_, i) => daily.get(now - 6 + i) ?? 0);
  // Yesterday's streak is still active until the learner misses all of today.
  const latest = daily.has(now) ? now : now - 1;
  let days = 0;
  while (daily.has(latest - days)) days++;
  return { correct, attempts, mastered: learned, days, week };
}
