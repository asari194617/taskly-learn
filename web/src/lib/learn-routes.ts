import type { OverviewSubject, OverviewUnit } from "./learn";

export const learnPaths = {
  study: "/",
  review: "/review",
  records: "/records",
  practice: "/practice",
  result: "/practice/result",
} as const;

export function studyUnits<U extends OverviewUnit>(subject: OverviewSubject<U>, all: boolean) {
  return subject.units
    .map((unit) => ({ ...unit, questions: unit.questions.filter((q) => all || q.required) }))
    .filter((unit) => unit.questions.length > 0);
}

export function unitTitle(index: number, title: string) {
  return `Unit ${index + 1}　${title}`;
}

export function unitPracticeHref(unit: string, all: boolean, remaining = false) {
  const params = new URLSearchParams({ unit });
  if (all) params.set("all", "1");
  if (remaining) params.set("remaining", "1");
  return `${learnPaths.practice}?${params}`;
}

export function reviewPracticeHref(subject: string) {
  return `${learnPaths.practice}?${new URLSearchParams({ review: subject })}`;
}
