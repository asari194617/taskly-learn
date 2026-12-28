"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type { WritingResult } from "../../../components/Writing";
import { type Catalog, check, SessionExpired } from "../../../lib/api";
import {
  mastered,
  type Question,
  type Subject,
  type Unit,
  type VocabularyTerm,
  wrong,
} from "../../../lib/learn";
import { learnPaths, studyUnits, unitTitle } from "../../../lib/learn-routes";
import { playSoundEffect, prepareSoundEffects } from "../../../lib/sound-effects";
import { useLearn } from "./LearnSession";

type PracticeQuestion = Question & Pick<Unit, "vocabulary">;
type Selection = {
  title: string;
  subject: string;
  all?: boolean;
  unitId?: string;
  questions: PracticeQuestion[];
  preparation?: VocabularyTerm[];
};

function practiceQuestions(unit: Unit): PracticeQuestion[] {
  return unit.questions.map((question) => ({ ...question, vocabulary: unit.vocabulary }));
}

function reviewQuestions(subject: Subject, progress: Catalog["progress"]) {
  return subject.units.flatMap(practiceQuestions).filter((question) => wrong(progress, question));
}

function selectQuestions(
  { subjects, progress }: Catalog,
  params: URLSearchParams,
): Selection | undefined {
  const unitId = params.get("unit");
  const reviewId = params.get("review");
  if (unitId && !reviewId) {
    const subject = subjects.find((item) => item.units.some((unit) => unit.id === unitId));
    if (!subject) return;
    const all = params.get("all") === "1";
    const units = studyUnits(subject, all);
    const index = units.findIndex((unit) => unit.id === unitId);
    const unit = units[index];
    if (!unit) return;
    const review = reviewQuestions(subject, progress);
    if (review.length) {
      return { title: "復習", subject: subject.id, all, questions: review };
    }
    const questions = practiceQuestions(unit);
    const remaining =
      params.get("remaining") === "1" ? questions.filter((q) => !mastered(progress, q)) : [];
    return {
      title: unitTitle(index, unit.title),
      unitId,
      subject: subject.id,
      all,
      questions: remaining.length ? remaining : questions,
      preparation: unit.vocabulary,
    };
  }
  if (reviewId && !unitId) {
    const subject = subjects.find((item) => item.id === reviewId);
    if (!subject) return;
    return {
      title: "復習",
      subject: subject.id,
      questions: reviewQuestions(subject, progress),
    };
  }
}

type PracticeState = {
  title: string;
  questions: PracticeQuestion[];
  index: number;
  attempt: number;
  progress: { correct: number; total: number };
  preparation?: VocabularyTerm[];
  prepared: boolean;
  begin: () => void;
  completedTotal?: number;
  completedWithDeferred: boolean;
  submittedAnswer?: string;
  pending: boolean;
  retry?: () => void;
  busy: boolean;
  result?: WritingResult;
  error: string;
  returnTo: string;
  close: () => void;
  submit: (answer: string) => Promise<void>;
  next: () => void;
  nextLabel: string;
};

const PracticeContext = createContext<PracticeState | null>(null);

export function usePractice() {
  const state = useContext(PracticeContext);
  if (!state) throw new Error("PracticeSession is required");
  return state;
}

export function PracticeSession({ children }: { children: ReactNode }) {
  const query = useSearchParams().toString();
  return (
    <PracticeRun key={query} query={query}>
      {children}
    </PracticeRun>
  );
}

function PracticeRun({ children, query }: { children: ReactNode; query: string }) {
  const { data, setSubject, setAll, setGradeBusy, updateProgress, expire, disconnected, sync } =
    useLearn();
  const router = useRouter();
  const params = new URLSearchParams(query);
  const returnTo = params.has("review") ? learnPaths.review : learnPaths.study;
  const [selection] = useState(() => selectQuestions(data, params));
  const [questions, setQuestions] = useState(() => selection?.questions ?? []);
  const [resume] = useState(() =>
    sync.answers.findLast((answer) =>
      questions.some((question) => question.id === answer.questionId),
    ),
  );
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      questions.findIndex((question) => question.id === resume?.questionId),
    ),
  );
  const [prepared, setPrepared] = useState(Boolean(resume));
  const [attempt, setAttempt] = useState(0);
  const [missed, setMissed] = useState<PracticeQuestion[]>([]);
  // Keep one entry per question across rounds. Answers awaiting a grade keep their submission ID.
  const [answered, setAnswered] = useState(() => {
    const entries = new Map<string, true | string>();
    for (const question of questions.slice(0, index)) {
      const pending = sync.answers.find((answer) => answer.questionId === question.id);
      if (pending) entries.set(question.id, pending.id);
      else if (mastered(data.progress, question)) entries.set(question.id, true);
    }
    return entries;
  });
  const [completedTotal, setCompletedTotal] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [deferred, setDeferred] = useState(Boolean(resume));
  const [submission, setSubmission] = useState<{ id: string; answer: string }>();
  const [directResult, setDirectResult] = useState<{ id: string; value: WritingResult }>();
  const [error, setError] = useState("");
  const request = useRef<AbortController | undefined>(undefined);
  const direct = useRef<{ answer: string; id: string } | undefined>(undefined);
  const gradeToPlay = useRef<string | undefined>(undefined);
  const question = questions[index];
  const saved = sync.answers.find((item) => item.questionId === question?.id);
  const submitted = submission ?? saved;
  const grade = sync.grades.find((item) => item.id === submitted?.id)?.value;
  const result = directResult?.value ?? grade;
  const resultId = directResult?.id ?? submitted?.id;
  const pending = Boolean(saved && !saved.failure && !result);
  const waiting = pending && !disconnected && !sync.deferred;
  const lastQuestion = index + 1 === questions.length;
  const needsReview = missed.length > 0 || result?.correct === false;
  const vocabularyTotal = selection?.preparation?.length ?? 0;
  const progress = {
    correct:
      (prepared ? vocabularyTotal : 0) +
      [...answered.values()].filter((entry) => entry === true).length +
      (question && result?.correct && answered.get(question.id) !== true ? 1 : 0),
    total: (selection?.questions.length ?? 0) + vocabularyTotal,
  };

  useEffect(() => {
    if (!result || !resultId || gradeToPlay.current !== resultId || completedTotal !== undefined)
      return;
    gradeToPlay.current = undefined;
    void playSoundEffect(result.correct ? "correct" : "incorrect");
  }, [completedTotal, result, resultId]);

  useEffect(() => {
    // A queued answer may be graded after the learner has moved to another question.
    let updated: Map<string, true | string> | undefined;
    for (const [questionId, entry] of answered) {
      if (entry === true) continue;
      const grade = sync.grades.find((grade) => grade.id === entry);
      if (!grade) continue;
      updated ??= new Map(answered);
      if (grade.value.correct) updated.set(questionId, true);
      else updated.delete(questionId);
    }
    if (updated) setAnswered(updated);
  }, [answered, sync.grades]);

  useEffect(() => {
    // Remember the queued answer when resuming this question after a reload.
    if (saved && !submission) setSubmission({ id: saved.id, answer: saved.answer });
  }, [saved, submission]);

  useEffect(() => {
    if (!selection) return;
    setSubject(selection.subject);
    if (selection.all !== undefined) setAll(selection.all);
  }, [selection, setSubject, setAll]);

  useEffect(
    () => () => {
      if (request.current) {
        request.current.abort();
        request.current = undefined;
        setGradeBusy(false);
      }
    },
    [setGradeBusy],
  );

  async function submit(answer: string) {
    if (!question || request.current || pending) return;
    prepareSoundEffects();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const attempt = {
        id: crypto.randomUUID(),
        questionId: question.id,
        answer,
        answeredAt: new Date().toISOString(),
      };
      gradeToPlay.current = attempt.id;
      const saved = await sync.save(attempt);
      if (controller.signal.aborted) return;
      if (saved) {
        setSubmission(saved);
        return;
      }

      // Without persistent storage, only an unchanged in-page retry can reuse the ID.
      if (direct.current?.answer !== answer) direct.current = attempt;
      const attemptId = direct.current.id;
      gradeToPlay.current = attemptId;
      setGradeBusy(true);
      const { history, ...value } = await check(
        data.account.id,
        question.id,
        answer,
        controller.signal,
        attemptId,
      );
      if (controller.signal.aborted) return;
      direct.current = undefined;
      setDirectResult({ id: attemptId, value });
      updateProgress({ [question.id]: history });
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof SessionExpired) return expire();
      if (error instanceof Error) setError(error.message);
    } finally {
      if (!controller.signal.aborted) {
        request.current = undefined;
        setGradeBusy(false);
        setBusy(false);
      }
    }
  }

  function retry() {
    prepareSoundEffects();
    gradeToPlay.current = submitted?.id;
    sync.retry();
  }

  function close() {
    if (request.current) {
      request.current.abort();
      request.current = undefined;
      setGradeBusy(false);
    }
    router.replace(returnTo);
  }

  function begin() {
    setPrepared(true);
    window.scrollTo(0, 0);
  }

  function next() {
    if (!selection || !question || (!result && !pending) || completedTotal !== undefined) return;
    if (!result) setDeferred(true);
    const entry = result ? result.correct : submitted?.id;
    if (entry) setAnswered((current) => new Map(current).set(question.id, entry));
    const nextMissed = result?.correct === false ? [...missed, question] : missed;
    if (!lastQuestion) {
      setMissed(nextMissed);
      setIndex(index + 1);
    } else if (nextMissed.length > 0) {
      setQuestions(nextMissed);
      setMissed([]);
      setIndex(0);
      setAttempt(attempt + 1);
    } else {
      if (selection.unitId && result && !deferred) {
        prepareSoundEffects();
        void playSoundEffect("complete");
      }
      setCompletedTotal(progress.total);
      router.replace(`${learnPaths.result}?${query}`);
      return;
    }
    setDirectResult(undefined);
    setSubmission(undefined);
    setError("");
    window.scrollTo(0, 0);
  }

  return (
    <PracticeContext.Provider
      value={{
        title: attempt ? "復習" : (selection?.title ?? ""),
        questions,
        index,
        attempt,
        progress,
        preparation: selection?.preparation,
        prepared,
        begin,
        completedTotal,
        busy: busy || waiting,
        result,
        error: error || saved?.failure || "",
        submittedAnswer: submitted?.answer,
        pending: pending && !waiting,
        retry: navigator.onLine ? retry : undefined,
        completedWithDeferred: deferred,
        returnTo,
        close,
        submit,
        next,
        nextLabel: lastQuestion ? (needsReview ? "復習へ進む" : "結果を見る") : "次へ",
      }}
    >
      {children}
    </PracticeContext.Provider>
  );
}
