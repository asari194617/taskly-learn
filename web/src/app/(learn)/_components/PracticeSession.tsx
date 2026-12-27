"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { check, type Catalog, SessionExpired } from "../../../lib/api";
import { mastered, type Question, wrong } from "../../../lib/learn";
import { learnPaths, studyUnits, unitTitle } from "../../../lib/learn-routes";
import type { WritingResult } from "../../../components/Writing";
import { useLearn } from "./LearnSession";

type Selection = { title: string; subject: string; questions: Question[] };

function selectQuestions(
  { subjects, progress }: Catalog,
  params: URLSearchParams,
): Selection | undefined {
  const unitId = params.get("unit");
  const reviewId = params.get("review");
  if (unitId && !reviewId) {
    const subject = subjects.find((item) => item.units.some((unit) => unit.id === unitId));
    if (!subject) return;
    const units = studyUnits(subject, params.get("all") === "1");
    const index = units.findIndex((unit) => unit.id === unitId);
    const unit = units[index];
    if (!unit) return;
    const remaining =
      params.get("remaining") === "1" ? unit.questions.filter((q) => !mastered(progress, q)) : [];
    return {
      title: unitTitle(index, unit.title),
      subject: subject.id,
      questions: remaining.length ? remaining : unit.questions,
    };
  }
  if (reviewId && !unitId) {
    const subject = subjects.find((item) => item.id === reviewId);
    if (!subject) return;
    return {
      title: "復習",
      subject: subject.id,
      questions: subject.units.flatMap((unit) => unit.questions).filter((q) => wrong(progress, q)),
    };
  }
}

type Summary = { total: number; missed: Question[] };

type PracticeState = {
  title: string;
  questions: Question[];
  index: number;
  attempt: number;
  summary?: Summary;
  busy: boolean;
  result?: WritingResult;
  error: string;
  returnTo: string;
  close: () => void;
  submit: (answer: string) => Promise<void>;
  next: () => void;
  retry: () => void;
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
  const { data, setSubject, setGradeBusy, updateHistory, expire } = useLearn();
  const router = useRouter();
  const params = new URLSearchParams(query);
  const returnTo = params.has("review") ? learnPaths.review : learnPaths.study;
  const [selection] = useState(() => selectQuestions(data, params));
  const [questions, setQuestions] = useState(() => selection?.questions ?? []);
  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [missed, setMissed] = useState<Question[]>([]);
  const [summary, setSummary] = useState<Summary>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<WritingResult>();
  const [error, setError] = useState("");
  const request = useRef<AbortController | undefined>(undefined);
  const question = questions[index];

  useEffect(() => {
    if (selection) setSubject(selection.subject);
  }, [selection, setSubject]);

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
      const { history, ...value } = await check(
        data.account.id,
        question.id,
        answer,
        controller.signal,
      );
      if (controller.signal.aborted) return;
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

  function next() {
    if (!question || !result) return;
    const nextMissed = result.correct ? missed : [...missed, question];
    if (index + 1 === questions.length) {
      setSummary({ total: questions.length, missed: nextMissed });
      router.replace(`${learnPaths.result}?${query}`);
      return;
    }
    setMissed(nextMissed);
    setResult(undefined);
    setIndex(index + 1);
    window.scrollTo(0, 0);
  }

  function retry() {
    if (!summary?.missed.length) return;
    setQuestions(summary.missed);
    setIndex(0);
    setResult(undefined);
    setAttempt(attempt + 1);
    setMissed([]);
    router.replace(`${learnPaths.practice}?${query}`);
  }

  return (
    <PracticeContext.Provider
      value={{
        title: attempt ? "復習" : (selection?.title ?? ""),
        questions,
        index,
        attempt,
        summary,
        busy,
        result,
        error,
        returnTo,
        close,
        submit,
        next,
        retry,
      }}
    >
      {children}
    </PracticeContext.Provider>
  );
}
