"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import { flushSync } from "react-dom";
import { CircleHelp, ListChecks, RotateCcw, Target, Trophy } from "lucide-react";
import { Course } from "../components/Course";
import { Header, type Tab } from "../components/Header";
import { LearnGuide } from "../components/LearnGuide";
import { Mascot } from "../components/Mascot";
import { UnitTile } from "../components/UnitTile";
import { Writing, type WritingResult } from "../components/Writing";
import { catalog, check, type Catalog, SessionExpired } from "../lib/api";
import {
  type Question,
  type History,
  dayLabel,
  today,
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
type Run = { title: string; questions: Question[]; index: number; missed: Question[] };
function topOfPage() {
  window.scrollTo(0, 0);
}

export default function Home() {
  const [data, setData] = useState<Catalog>();
  const [status, setStatus] = useState<"loading" | "ready" | "hidden" | "expired" | "failed">(
    "loading",
  );
  const [failure, setFailure] = useState("");
  const [tip, setTip] = useState(0);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState<number | null>(0);
  const catalogRequest = useRef<AbortController | undefined>(undefined);

  const refreshCatalog = useCallback(() => {
    catalogRequest.current?.abort();
    setRevision((previous) => (previous ?? 0) + 1);
  }, []);

  const expire = useCallback(() => {
    setData(undefined);
    setStatus("expired");
  }, []);

  useEffect(() => {
    if (status === "expired") location.replace("/login");
  }, [status]);

  useEffect(() => {
    // Mask the page before the browser can save it in the back/forward cache.
    const hide = () =>
      flushSync(() => setStatus((current) => (current === "expired" ? current : "hidden")));
    const refreshVisible = () => {
      if (document.hidden) return;
      const request = catalogRequest.current;
      if (!request || request.signal.aborted) refreshCatalog();
    };
    const onVisibility = () => {
      if (document.hidden) catalogRequest.current?.abort();
      else refreshVisible();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setStatus((current) => (current === "hidden" ? "loading" : current));
        refreshCatalog();
      }
    };
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshCatalog]);

  useEffect(() => {
    // Wait for a submitted grade to commit before refreshing the server's progress snapshot.
    if (revision === null || busy || status === "hidden" || status === "expired") return;
    const controller = new AbortController();
    catalogRequest.current = controller;
    if (status === "loading")
      setTip((Math.floor(Math.random() * tips.length) + revision) % tips.length);
    catalog(controller.signal)
      .then((snapshot) => {
        if (controller.signal.aborted) return;
        setData(snapshot);
        setStatus("ready");
        setRevision(null);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setRevision(null);
        if (error instanceof SessionExpired) return expire();
        if (status === "ready") return;
        setFailure(error.message);
        setStatus("failed");
      });
    return () => {
      controller.abort();
      catalogRequest.current = undefined;
    };
  }, [status, busy, revision, expire]);

  function setGradeBusy(value: boolean) {
    if (value) catalogRequest.current?.abort();
    setBusy(value);
  }

  function updateHistory(id: string, history: History) {
    setData(
      (current) => current && { ...current, progress: { ...current.progress, [id]: history } },
    );
  }

  return (
    <>
      {status !== "ready" && (
        <main className="center" aria-live="polite">
          <Mascot mood="think" />
          {status === "failed" ? (
            <>
              <p role="alert">{failure}</p>
              <button
                type="button"
                className="action"
                onClick={() => {
                  setStatus("loading");
                  refreshCatalog();
                }}
              >
                再読み込み
              </button>
            </>
          ) : status === "expired" ? (
            <a href="/login">ログイン</a>
          ) : (
            <>
              <strong>読み込み中…</strong>
              <p>
                <b>Tip</b>　{tips[tip]}
              </p>
            </>
          )}
        </main>
      )}
      {data && (
        <div hidden={status !== "ready"}>
          <Study
            key={data.account.id}
            data={data}
            active={status === "ready"}
            busy={busy}
            setBusy={setGradeBusy}
            updateHistory={updateHistory}
            expire={expire}
          />
        </div>
      )}
    </>
  );
}

type StudyProps = {
  data: Catalog;
  active: boolean;
  busy: boolean;
  setBusy: (value: boolean) => void;
  updateHistory: (id: string, history: History) => void;
  expire: () => void;
};

function Study({
  data: { subjects, account, progress },
  active,
  busy,
  setBusy,
  updateHistory,
  expire,
}: StudyProps) {
  const guideSeenKey = `taskly.learn.guide.seen.${account.id}`;
  const [guideOpen, setGuideOpen] = useState(() => {
    if (Object.keys(progress).length > 0) return false;
    try {
      return localStorage.getItem(guideSeenKey) !== "1";
    } catch {
      return true;
    }
  });
  const guideButton = useRef<HTMLButtonElement>(null);
  const [tab, select] = useState<Tab>("study");
  const [subjectId, switchSubject] = useState(subjects[0].id);
  const subject = subjects.find((s) => s.id === subjectId) ?? subjects[0];
  const [all, setAll] = useState(false);
  const [run, setRun] = useState<Run>();
  const [result, setResult] = useState<WritingResult>();
  const [error, setError] = useState("");
  const request = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => request.current?.abort(), []);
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
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const { history, ...value } = await check(account.id, q.id, answer, controller.signal);
      if (controller.signal.aborted) return;
      setResult(value);
      updateHistory(q.id, history);
    } catch (e) {
      if (controller.signal.aborted) return;
      if (e instanceof SessionExpired) return expire();
      if (e instanceof Error) setError(e.message);
    } finally {
      if (!controller.signal.aborted) {
        request.current = undefined;
        setBusy(false);
      }
    }
  }
  function close() {
    request.current?.abort();
    request.current = undefined;
    setRun(undefined);
    setBusy(false);
    topOfPage();
  }
  if (run) {
    const { questions, index, title, missed } = run;
    const q = questions[index];
    if (q)
      return (
        <main className="frame">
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
  const now = today();
  const score = stats(progress, questions, now);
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
      <Header account={account} tab={tab} days={score.days} onSelect={select} />
      {active && guideOpen && <LearnGuide onDismiss={dismissGuide} />}
      <main className="frame home">
        {subjects.length > 1 && (
          <select
            aria-label="科目"
            value={subject.id}
            onChange={(e) => switchSubject(e.target.value)}
          >
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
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
                const label = i === 6 ? "今日" : dayLabel(now - 6 + i);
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
              学習記録はアカウントに保存されます。入力した英文は保存しません。
            </p>
          </section>
        )}
      </main>
    </>
  );
}
