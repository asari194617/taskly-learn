"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { check, type Catalog, SessionExpired } from "../../../lib/api";
import {
  mastered,
  type Question,
  type Subject,
  type Unit,
  type VocabularyTerm,
  wrong,
} from "../../../lib/learn";
import { learnPaths, studyUnits, unitTitle } from "../../../lib/learn-routes";
import type { WritingResult } from "../../../components/Writing";
import { useLearn } from "./LearnSession";

type PracticeQuestion = Question & Pick<Unit, "vocabulary">;
type Selection = {
  title: string;
  subject: string;
  all?: boolean;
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
  subjectId?: string;
  questions: PracticeQuestion[];
  index: number;
  attempt: number;
  preparation?: VocabularyTerm[];
  prepared: boolean;
  begin: () => void;
  completedTotal?: number;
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
  const { data, setSubject, setAll, setGradeBusy, updateHistory, expire } = useLearn();
  const router = useRouter();
  const params = new URLSearchParams(query);
  const returnTo = params.has("review") ? learnPaths.review : learnPaths.study;
  const [selection] = useState(() => selectQuestions(data, params));
  const [questions, setQuestions] = useState(() => selection?.questions ?? []);
  const [index, setIndex] = useState(0);
  const [prepared, setPrepared] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [missed, setMissed] = useState<PracticeQuestion[]>([]);
  const [completedTotal, setCompletedTotal] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<WritingResult>();
  const [error, setError] = useState("");
  const request = useRef<AbortController | undefined>(undefined);
  const pending = useRef<{ answer: string; id: string } | undefined>(undefined);
  const question = questions[index];
  const lastQuestion = index + 1 === questions.length;
  const needsReview = missed.length > 0 || result?.correct === false;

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
    if (!question || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setGradeBusy(true);
    setBusy(true);
    setError("");
    try {
      // Keep the same ID only for an unchanged retry in this exercise.
      // Never persist the draft or its identifier to browser storage.
      if (pending.current?.answer !== answer) {
        pending.current = { answer, id: crypto.randomUUID() };
      }
      const { history, ...value } = await check(
        data.account.id,
        question.id,
        answer,
        controller.signal,
        pending.current.id,
      );
      if (controller.signal.aborted) return;
      pending.current = undefined;
      setResult(value);
      updateHistory(question.id, history);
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
    if (!selection || !question || !result || completedTotal !== undefined) return;
    const nextMissed = result.correct ? missed : [...missed, question];
    if (!lastQuestion) {
      setMissed(nextMissed);
      setIndex(index + 1);
    } else if (nextMissed.length > 0) {
      setQuestions(nextMissed);
      setMissed([]);
      setIndex(0);
      setAttempt(attempt + 1);
    } else {
      setCompletedTotal(selection.questions.length);
      router.replace(`${learnPaths.result}?${query}`);
      return;
    }
    setResult(undefined);
    window.scrollTo(0, 0);
  }

  return (
    <PracticeContext.Provider
      value={{
        title: attempt ? "復習" : (selection?.title ?? ""),
        subjectId: selection?.subject,
        questions,
        index,
        attempt,
        preparation: selection?.preparation,
        prepared,
        begin,
        completedTotal,
        busy,
        result,
        error,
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
