import type { WritingResult } from "../components/Writing";
import {
  type Account,
  answerLength,
  answerLimit,
  type ExerciseFormat,
  exerciseFormats,
  type History,
  type OverviewQuestion,
  type OverviewSubject,
  type OverviewUnit,
  type Progress,
  type Question,
  readHistory,
  type Subject,
  type VocabularyTerm,
} from "./learn";
import { isLessonMediaPath } from "./lesson-media";
import { learnerEndpoint } from "./origins";

type LearningSnapshot<S extends OverviewSubject> = {
  subjects: S[];
  account: Account;
  progress: Progress;
};
export type Overview = LearningSnapshot<OverviewSubject>;
export type Catalog = LearningSnapshot<Subject>;
export class SessionExpired extends Error {}

export class RequestFailed extends Error {
  constructor(
    message: string,
    readonly status = 0,
    readonly retryAfter = 0,
    readonly network = false,
  ) {
    super(message);
  }

  get retryable() {
    return this.network || this.status === 429 || this.status >= 500;
  }
}

const invalidData = "受信したデータを読み取れません。もう一度お試しください。";
const invalidAnswer = `解答は1〜${answerLimit}文字で入力してください。`;

function failure(status: number, grading: boolean) {
  if (status === 429) return "送信回数の上限です。少し待ってから再試行してください。";
  if (!grading) return "教材を読み込めませんでした。もう一度お試しください。";
  if (status === 400) return invalidAnswer;
  if (status === 410) return "保存から時間が経ったため採点できませんでした。";
  if (status === 404) return "問題が見つかりません。ページを再読み込みしてください。";
  if (status === 503) return "採点を保留しました。少し待ってから再送してください。";
  return "採点できませんでした。もう一度送信してください。";
}

type Submission = {
  accountId: string;
  questionId: string;
  answer: string;
  attemptId?: string;
  answeredAt?: string;
};
type RequestTarget = "/api/catalog" | "/api/overview" | Submission;

const retryDelay = 500;

function waitToRetry(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, retryDelay);
    signal.addEventListener("abort", done, { once: true });
  });
}

async function request(signal: AbortSignal, target: RequestTarget) {
  const timeout = typeof target === "string" ? 10_000 : 25_000;
  const started = performance.now();
  try {
    return await requestOnce(signal, target, timeout);
  } catch (error) {
    // Only retry fast failures. Slow failures go through the existing offline and sync paths.
    // Reuse the original attempt ID so a lost grading response cannot count twice.
    if (
      signal.aborted ||
      !navigator.onLine ||
      (typeof target !== "string" && !target.attemptId) ||
      !(error instanceof RequestFailed) ||
      error.retryAfter > 0 ||
      !(error.network || [502, 503, 504].includes(error.status)) ||
      performance.now() - started > 1500
    )
      throw error;
    await waitToRetry(signal);
    if (!navigator.onLine && !signal.aborted) throw error;
    return requestOnce(signal, target, Math.max(0, timeout - (performance.now() - started)));
  }
}

async function requestOnce(signal: AbortSignal, target: RequestTarget, timeout: number) {
  const endpoint = typeof target === "string" ? target : "/api/check";
  const submission = typeof target === "string" ? undefined : target;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal.aborted) cancel();
  signal.addEventListener("abort", cancel, { once: true });
  if (timeout <= 0) cancel();
  const timer = setTimeout(cancel, timeout);

  let response: Response;
  let data: unknown;
  try {
    controller.signal.throwIfAborted();
    response = await fetch(learnerEndpoint(endpoint), {
      credentials: "include",
      signal: controller.signal,
      // A default request can consume the overview preload and retain the grading
      // preflight cache. The Worker marks every learner response private, no-store.
      cache: endpoint === "/api/catalog" ? "no-store" : "default",
      redirect: "error",
      ...(submission && {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Learn-Account": submission.accountId },
        body: JSON.stringify({
          questionId: submission.questionId,
          answer: submission.answer,
          attemptId: submission.attemptId,
          answeredAt: submission.answeredAt,
        }),
      }),
    });
    if (response.ok) data = await response.json();
    else if (response.status === 503 && submission) data = await response.json().catch(() => null);
    controller.signal.throwIfAborted();
  } catch (error) {
    if (signal.aborted) throw new Error("通信を中止しました。");
    if (controller.signal.aborted)
      throw new RequestFailed("通信がタイムアウトしました。もう一度お試しください。", 0, 0, true);
    if (error instanceof SyntaxError) throw new Error(invalidData);
    throw new RequestFailed("通信できませんでした。接続を確認してください。", 0, 0, true);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
  if (response.status === 401 || response.status === 403) throw new SessionExpired();
  if (!response.ok) {
    const retryAfter = Number(response.headers.get("Retry-After"));
    throw new RequestFailed(
      failure(response.status, Boolean(submission)),
      // The grader explicitly reports when an answer could not be evaluated or recorded.
      object(data) && data.error === "grading_unavailable" ? 422 : response.status,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 0,
    );
  }
  if (!object(data)) throw new Error(invalidData);
  return data;
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

type Entry = { id: string; data: Record<string, unknown> };

// A repeated question ID would merge progress for two different exercises.
function entries(value: unknown, ids: Set<string>): Entry[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error(invalidData);
  return value.map((entry: unknown) => {
    if (!object(entry) || !validId(entry.id) || ids.has(entry.id)) throw new Error(invalidData);
    ids.add(entry.id);
    return { id: entry.id, data: entry };
  });
}

function validAccountId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[1-9]\d{0,19}$/.test(value) &&
    BigInt(value) <= 18446744073709551615n
  );
}

function isExerciseFormat(value: unknown): value is ExerciseFormat {
  return exerciseFormats.some((format) => format === value);
}

function readOverviewQuestion({ id, data }: Entry): OverviewQuestion {
  if (typeof data.required !== "boolean") throw new Error(invalidData);
  return { id, required: data.required };
}

function readQuestion(entry: Entry): Question {
  const { data } = entry;
  const { prompt, hint, format, passage, options, generalChoice, figure } = data;
  const base = readOverviewQuestion(entry);
  if (!text(prompt) || typeof hint !== "string") throw new Error(invalidData);
  if (format !== undefined && !isExerciseFormat(format)) throw new Error(invalidData);
  const choice = format === "grammar" || format === "reading";
  if (
    generalChoice !== undefined &&
    (typeof generalChoice !== "boolean" || (generalChoice && !choice))
  )
    throw new Error(invalidData);
  if ((choice || format === "translation" || passage !== undefined) && !text(passage))
    throw new Error(invalidData);
  const question = {
    ...base,
    prompt,
    hint,
    format,
    passage: text(passage) ? passage : undefined,
    generalChoice,
    figure: readFigure(figure),
  };
  if (!choice && options === undefined) return question;
  if (
    !choice ||
    !Array.isArray(options) ||
    options.length < 2 ||
    options.length > 6 ||
    !options.every(
      (option) => text(option) && option.trim() === option && answerLength(option) <= answerLimit,
    ) ||
    new Set(options).size !== options.length
  )
    throw new Error(invalidData);
  return { ...question, options };
}

function readFigure(value: unknown): Question["figure"] {
  if (value === undefined) return;
  if (!object(value) || !isLessonMediaPath(value.src) || !text(value.alt))
    throw new Error(invalidData);
  return { src: value.src, alt: value.alt };
}

function readVocabulary(value: unknown): VocabularyTerm[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new Error(invalidData);
  const seen = new Set<string>();
  return value.map((entry: unknown) => {
    if (!object(entry) || !text(entry.term) || !text(entry.meaning)) throw new Error(invalidData);
    const { term, meaning, forms } = entry;
    if (forms !== undefined && (!Array.isArray(forms) || !forms.every(text)))
      throw new Error(invalidData);
    for (const word of [term, ...(forms ?? [])]) {
      const key = word.toLowerCase();
      if (!/^[a-z][a-z0-9'-]*(?: [a-z0-9][a-z0-9'-]*)*$/i.test(word) || seen.has(key))
        throw new Error(invalidData);
      seen.add(key);
    }
    return { term, meaning, forms };
  });
}

function readUnit<Q extends OverviewQuestion>(
  { id, data }: Entry,
  questionIds: Set<string>,
  question: (entry: Entry) => Q,
): OverviewUnit<Q> {
  if (!text(data.title)) throw new Error(invalidData);
  return {
    id,
    title: data.title,
    questions: entries(data.questions, questionIds).map(question),
  };
}

function readSnapshot<U extends OverviewUnit>(
  { subjects, account, progress }: Record<string, unknown>,
  unit: (entry: Entry, questionIds: Set<string>) => U,
): LearningSnapshot<OverviewSubject<U>> {
  if (
    !object(account) ||
    !validAccountId(account.id) ||
    typeof account.name !== "string" ||
    typeof account.admin !== "boolean" ||
    !object(progress)
  )
    throw new Error(invalidData);
  const histories: Progress = Object.create(null);
  for (const [id, entry] of Object.entries(progress)) {
    const history = readHistory(entry);
    if (!validId(id) || !history) throw new Error(invalidData);
    histories[id] = history;
  }
  const unitIds = new Set<string>();
  const questionIds = new Set<string>();
  if (Array.isArray(subjects) && subjects.length === 0)
    throw new Error("現在、学習できる教材がありません。");
  const courses = entries(subjects, new Set()).map(({ id, data }): OverviewSubject<U> => {
    const { title, theme, icon, artwork } = data;
    if (
      !text(title) ||
      (theme !== undefined && theme !== "teal" && theme !== "blue") ||
      (icon !== undefined && icon !== "book" && icon !== "activity") ||
      (artwork !== undefined && !isLessonMediaPath(artwork))
    )
      throw new Error(invalidData);
    const units = entries(data.units, unitIds).map((entry) => unit(entry, questionIds));
    return { id, title, units, theme, icon, artwork };
  });
  return {
    subjects: courses,
    account: {
      id: account.id,
      name: account.name.trim() || "Taskly ユーザー",
      admin: account.admin,
    },
    progress: histories,
  };
}

export async function overview(signal: AbortSignal): Promise<Overview> {
  // On a slow or unavailable overview, fall back to the complete catalog promptly.
  return readSnapshot(await requestOnce(signal, "/api/overview", 2000), (entry, ids) =>
    readUnit(entry, ids, readOverviewQuestion),
  );
}

export async function catalog(signal: AbortSignal): Promise<Catalog> {
  return readSnapshot(await request(signal, "/api/catalog"), (entry, ids) => ({
    ...readUnit(entry, ids, readQuestion),
    vocabulary: readVocabulary(entry.data.vocabulary),
  }));
}

function validMethod(method: unknown, correct: boolean): method is string {
  if (method === "ai") return true;
  return correct ? method === "exact" || method === "alternative" : method === "reject";
}

export async function check(
  accountId: string,
  questionId: string,
  answer: string,
  signal: AbortSignal,
  attemptId?: string,
  answeredAt?: string,
): Promise<WritingResult & { history: History }> {
  if (!validAccountId(accountId)) throw new Error(invalidData);
  if (!validId(questionId)) throw new Error(failure(404, true));
  if (!text(answer) || answerLength(answer) > answerLimit) throw new Error(invalidAnswer);
  const {
    correct,
    method,
    model,
    explanation,
    history: entry,
    replayed,
  } = await request(signal, {
    accountId,
    questionId,
    answer,
    attemptId,
    answeredAt,
  });
  if (typeof correct !== "boolean" || !validMethod(method, correct) || !text(model))
    throw new Error(invalidData);
  const history = readHistory(entry);
  // A retry can replay an earlier grade after a different device has answered.
  if (replayed !== undefined && !(replayed === true && attemptId)) throw new Error(invalidData);
  if (!history || (!replayed && history.last !== correct)) throw new Error(invalidData);
  return { correct, method, model, history, ...(text(explanation) && { explanation }) };
}
