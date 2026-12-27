import type { WritingResult } from "../components/Writing";
import type { Subject } from "./learn";
import { learnerEndpoint } from "./origins";

const invalidData = "受信したデータを読み取れません。もう一度お試しください。";
const invalidAnswer = "解答は1〜500文字で入力してください。";

function failure(status: number, grading: boolean) {
  if (status === 429) return "送信回数の上限です。少し待ってから再試行してください。";
  if (!grading) return "教材を読み込めませんでした。もう一度お試しください。";
  if (status === 400) return invalidAnswer;
  if (status === 404) return "問題が見つかりません。ページを再読み込みしてください。";
  if (status === 503) return "採点を保留しました。少し待ってから再送してください。";
  return "採点できませんでした。もう一度送信してください。";
}

async function request(signal: AbortSignal, submission?: { questionId: string; answer: string }) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (signal.aborted) cancel();
  signal.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, submission ? 25_000 : 10_000);

  let response: Response;
  let data: unknown;
  try {
    controller.signal.throwIfAborted();
    response = await fetch(learnerEndpoint(submission ? "/api/check" : "/api/catalog"), {
      credentials: "omit",
      signal: controller.signal,
      cache: "no-store",
      redirect: "error",
      ...(submission && {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submission),
      }),
    });
    if (response.ok) data = await response.json();
    controller.signal.throwIfAborted();
  } catch (error) {
    if (signal.aborted) throw new Error("通信を中止しました。");
    if (controller.signal.aborted)
      throw new Error("通信がタイムアウトしました。もう一度お試しください。");
    if (error instanceof SyntaxError) throw new Error(invalidData);
    throw new Error("通信できませんでした。接続を確認してください。");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
  if (!response.ok) throw new Error(failure(response.status, Boolean(submission)));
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

// A repeated question ID would merge progress for two different exercises.
function entries(value: unknown, ids: Set<string>) {
  if (!Array.isArray(value) || value.length === 0) throw new Error(invalidData);
  return value.map((entry: unknown) => {
    if (!object(entry) || !validId(entry.id) || ids.has(entry.id)) throw new Error(invalidData);
    ids.add(entry.id);
    return { id: entry.id, data: entry };
  });
}

export async function catalog(signal: AbortSignal): Promise<Subject[]> {
  const { subjects } = await request(signal);
  const unitIds = new Set<string>();
  const questionIds = new Set<string>();
  if (Array.isArray(subjects) && subjects.length === 0)
    throw new Error("現在、学習できる教材がありません。");
  return entries(subjects, new Set()).map(({ id, data }) => {
    if (!text(data.title)) throw new Error(invalidData);
    const units = entries(data.units, unitIds).map(({ id, data }) => {
      if (!text(data.title)) throw new Error(invalidData);
      const questions = entries(data.questions, questionIds).map(({ id, data }) => {
        const { prompt, hint, required } = data;
        if (!text(prompt) || typeof hint !== "string" || typeof required !== "boolean")
          throw new Error(invalidData);
        return { id, prompt, hint, required };
      });
      return { id, title: data.title, questions };
    });
    return { id, title: data.title, units };
  });
}

function validMethod(method: unknown, correct: boolean): method is string {
  if (method === "ai") return true;
  return correct ? method === "exact" || method === "alternative" : method === "reject";
}

export async function check(
  questionId: string,
  answer: string,
  signal: AbortSignal,
): Promise<WritingResult> {
  if (!validId(questionId)) throw new Error(failure(404, true));
  if (!text(answer) || Array.from(answer).length > 500) throw new Error(invalidAnswer);
  const { correct, method, model, alternatives, explanation } = await request(signal, {
    questionId,
    answer,
  });
  if (
    typeof correct !== "boolean" ||
    !validMethod(method, correct) ||
    !text(model) ||
    typeof explanation !== "string" ||
    !Array.isArray(alternatives) ||
    !alternatives.every(text) ||
    new Set(alternatives).size !== alternatives.length
  )
    throw new Error(invalidData);
  return { correct, method, model, alternatives, explanation };
}
