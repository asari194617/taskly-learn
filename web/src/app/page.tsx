"use client";
import { useState, useEffect, useRef } from "react";
import { CircleHelp, ListChecks, RotateCcw, Target, Trophy } from "lucide-react";
import { Course } from "../components/Course";
import { Header, type Tab } from "../components/Header";
import { LearnGuide } from "../components/LearnGuide";
import { Mascot } from "../components/Mascot";
import { UnitTile } from "../components/UnitTile";
import { Writing, type WritingResult } from "../components/Writing";
import { catalog, check } from "../lib/api";
import {
  type Subject,
  type Question,
  type Progress,
  load,
  save,
  record,
  mastered,
  wrong,
  nextUnit,
  stats,
} from "../lib/learn";

const tips = [
  "単位の m と M は区別して書こう。",
  "文末のピリオドは省略しても採点できます。",
  "迷った問題は「ヒント」を開いてみよう。",
];
const guideSeenKey = "taskly.learn.guide.seen";
type Run = { title: string; questions: Question[]; index: number; missed: Question[] };
function topOfPage() {
  window.scrollTo(0, 0);
}

export default function Home() {
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [retry, setRetry] = useState(0);
  const [failure, setFailure] = useState("");
  const [tip, setTip] = useState(0);
  const [progress, setProgress] = useState<Progress>({});
  const [guideOpen, setGuideOpen] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [tab, select] = useState<Tab>("study");
  const [subjectIndex, switchSubject] = useState(0);
  const [all, setAll] = useState(false);
  const [run, setRun] = useState<Run>();
  const [result, setResult] = useState<WritingResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const guideButton = useRef<HTMLButtonElement>(null);
  const request = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    const controller = new AbortController();
    setTip((Math.floor(Math.random() * tips.length) + retry) % tips.length);
    const savedProgress = load();
    setProgress(savedProgress);
    if (Object.keys(savedProgress).length === 0) {
      try {
        setGuideOpen(localStorage.getItem(guideSeenKey) !== "1");
      } catch {
        setGuideOpen(true);
      }
    }
    catalog(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setSubjects(data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setFailure(err.message);
      });
    return () => {
      controller.abort();
      request.current?.abort();
    };
  }, [retry]);
  const subject = subjects[subjectIndex];
  if (!subject)
    return (
      <main className="center" aria-live="polite">
        <Mascot mood="think" />
        {failure ? (
          <>
            <p role="alert">{failure}</p>
            <button
              type="button"
              className="action"
              onClick={() => {
                setFailure("");
                setRetry(retry + 1);
              }}
            >
              再読み込み
            </button>
          </>
        ) : (
          <>
            <strong>読み込み中…</strong>
            <p>
              <b>Tip</b>　{tips[tip]}
            </p>
          </>
        )}
      </main>
    );
  function begin(title: string, questions: Question[]) {
    setRun({ title, questions, index: 0, missed: [] });
    setResult(undefined);
    setError("");
    topOfPage();
  }
  function dismissGuide() {
    setGuideOpen(false);
    guideButton.current?.focus({ preventScroll: true });
    try {
      localStorage.setItem(guideSeenKey, "1");
    } catch {
      // The learner can continue even when this browser cannot remember the dismissal.
    }
  }
  async function submit(q: Question, answer: string) {
    if (busy) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const value = await check(q.id, answer, controller.signal);
      if (controller.signal.aborted) return;
      setResult(value);
      const updated = record(progress, q.id, value.correct);
      setProgress(updated);
      setUnsaved(!save(updated));
    } catch (e) {
      if (!controller.signal.aborted && e instanceof Error) setError(e.message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  function close() {
    request.current?.abort();
    setRun(undefined);
    setBusy(false);
    topOfPage();
  }
  const warning = unsaved && (
    <p className="warning" role="alert">
      このブラウザでは学習記録を保存できません。ページを閉じると今回の記録が消えます。
    </p>
  );
  if (run) {
    const { questions, index, title, missed } = run;
    const q = questions[index];
    if (q)
      return (
        <main className="frame">
          {warning}
          <Writing
            key={q.id}
            unit={title}
            index={index}
            total={questions.length}
            prompt={q.prompt}
            hint={q.hint}
            busy={busy}
            result={result}
            error={error}
            onClose={close}
            onCheck={(answer) => submit(q, answer)}
            onNext={() => {
              setRun({
                ...run,
                index: index + 1,
                missed: result?.correct ? missed : [...missed, q],
              });
              setResult(undefined);
              topOfPage();
            }}
          />
          <p className="privacy">
            別解の判定に AI を使う場合があります。個人情報は入力しないでください。
          </p>
        </main>
      );
    return (
      <main className="center">
        {warning}
        <Mascot mood="happy" />
        <h1>学習結果</h1>
        <strong>
          {questions.length}問中 {questions.length - missed.length}問正解
        </strong>
        {missed.length > 0 && (
          <button type="button" className="action" onClick={() => begin("復習", missed)}>
            <RotateCcw size={19} />
            間違えた問題を解き直す
          </button>
        )}
        <button
          type="button"
          className={missed.length ? "back" : "action"}
          onClick={() => {
            select("study");
            close();
          }}
        >
          学習に戻る
        </button>
      </main>
    );
  }
  const questions = subject.units.flatMap((u) => u.questions);
  const review = questions.filter((q) => wrong(progress, q));
  const score = stats(progress, questions);
  const units = subject.units
    .map((u) => ({ ...u, questions: u.questions.filter((q) => all || q.required) }))
    .filter((u) => u.questions.length);
  const current = nextUnit(progress, units);
  const unitName = (i: number) => `Unit ${i + 1}　${units[i].title}`;
  const remaining = units[current]?.questions.filter((q) => !mastered(progress, q));
  const practice = remaining?.length ? remaining : units[current]?.questions;
  const counts = units.map((u) => u.questions.filter((q) => mastered(progress, q)).length);
  const max = Math.max(1, ...score.week);
  return (
    <>
      <Header tab={tab} days={score.days} onSelect={select} />
      {guideOpen && <LearnGuide onDismiss={dismissGuide} />}
      <main className="frame home">
        {warning}
        {subjects.length > 1 && (
          <select
            aria-label="科目"
            value={subjectIndex}
            onChange={(e) => switchSubject(Number(e.target.value))}
          >
            {subjects.map((s, i) => (
              <option key={s.id} value={i}>
                {s.title}
              </option>
            ))}
          </select>
        )}
        {tab === "study" && (
          <>
            {practice && (
              <Course
                subject={subject.title}
                unit={unitName(current)}
                started={score.attempts > 0}
                onStart={() => begin(unitName(current), practice)}
              />
            )}
            <button
              ref={guideButton}
              className="guide-link"
              type="button"
              aria-haspopup="dialog"
              onClick={() => setGuideOpen(true)}
            >
              <CircleHelp size={18} aria-hidden="true" />
              使い方ガイド
            </button>
            <div className="heading">
              <h2>
                <ListChecks aria-hidden="true" />
                単元一覧
              </h2>
              <div className="modes">
                <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>
                  必修 <span>{questions.filter((q) => q.required).length}問</span>
                </button>
                <button type="button" aria-pressed={all} onClick={() => setAll(true)}>
                  全問 <span>{questions.length}問</span>
                </button>
              </div>
            </div>
            <div className="tiles">
              {units.map((u, i) => (
                <UnitTile
                  key={u.id}
                  number={i + 1}
                  title={u.title}
                  completed={counts[i]}
                  total={u.questions.length}
                  onClick={() => begin(unitName(i), u.questions)}
                />
              ))}
            </div>
            {!practice && <p>必修問題はありません。「全問」に切り替えてください。</p>}
          </>
        )}
        {tab === "review" && (
          <section className="center">
            <Mascot mood={review.length ? "study" : "happy"} />
            <h1>復習</h1>
            {review.length ? (
              <>
                <strong>前回間違えた問題　{review.length}問</strong>
                <button className="action" type="button" onClick={() => begin("復習", review)}>
                  復習をはじめる
                </button>
              </>
            ) : (
              <>
                <p>復習する問題はありません。</p>
                <button type="button" className="action" onClick={() => select("study")}>
                  学習に戻る
                </button>
              </>
            )}
          </section>
        )}
        {tab === "stats" && (
          <section className="records">
            <h1>学習記録</h1>
            <div className="totals">
              <div>
                <Target aria-hidden="true" />
                解答数<strong>{score.attempts}問</strong>
              </div>
              <div>
                <Trophy aria-hidden="true" />
                正答率
                <strong>
                  {score.attempts ? Math.round((score.correct / score.attempts) * 100) : 0}%
                </strong>
              </div>
              <div>
                <ListChecks aria-hidden="true" />
                習得した問題
                <strong>
                  {score.mastered} / {questions.length}問
                </strong>
              </div>
            </div>
            <h2>最近7日間の解答数</h2>
            <div className="week">
              {score.week.map((n, i) => {
                const day = new Date();
                day.setDate(day.getDate() - 6 + i);
                const label = i === 6 ? "今日" : `${day.getMonth() + 1}/${day.getDate()}`;
                return (
                  <div key={label}>
                    <b>{n}問</b>
                    <div style={{ height: 6 + (110 * n) / max }} />
                    {label}
                  </div>
                );
              })}
            </div>
            <p className="privacy">
              記録はこのブラウザに保存されます。入力した英文は保存しません。
            </p>
          </section>
        )}
      </main>
    </>
  );
}
