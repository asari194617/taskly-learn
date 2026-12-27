"use client";
import { useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { catalog, type Catalog, SessionExpired } from "../../../lib/api";
import type { History, Subject } from "../../../lib/learn";
import { learnPaths } from "../../../lib/learn-routes";
import { Mascot } from "../../../components/Mascot";

const tips = [
  "単位の m と M は区別して書こう。",
  "文末のピリオドは省略しても採点できます。",
  "迷った問題は「ヒント」を開いてみよう。",
];
type LearnState = {
  data: Catalog;
  active: boolean;
  subject: Subject;
  setSubject: (id: string) => void;
  all: boolean;
  setAll: (all: boolean) => void;
  guideDismissed: boolean;
  dismissGuide: () => void;
  setGradeBusy: (busy: boolean) => void;
  updateHistory: (id: string, history: History) => void;
  expire: () => void;
};

const LearnContext = createContext<LearnState | null>(null);

export function useLearn() {
  const state = useContext(LearnContext);
  if (!state) throw new Error("LearnSession is required");
  return state;
}

export function LearnSession({ children }: { children: ReactNode }) {
  const router = useRouter();
  const accountId = useRef<string | undefined>(undefined);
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
        if (accountId.current && accountId.current !== snapshot.account.id) {
          router.replace(learnPaths.study);
        }
        accountId.current = snapshot.account.id;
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
  }, [status, busy, revision, expire, router]);

  const setGradeBusy = useCallback((value: boolean) => {
    if (value) catalogRequest.current?.abort();
    setBusy(value);
  }, []);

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
          <LearnPreferences
            key={data.account.id}
            data={data}
            active={status === "ready"}
            setGradeBusy={setGradeBusy}
            updateHistory={updateHistory}
            expire={expire}
          >
            {children}
          </LearnPreferences>
        </div>
      )}
    </>
  );
}

function LearnPreferences({
  children,
  ...state
}: {
  children: ReactNode;
} & Pick<LearnState, "data" | "active" | "setGradeBusy" | "updateHistory" | "expire">) {
  const subjects = state.data.subjects;
  const [subjectId, setSubject] = useState(subjects[0].id);
  const subject = subjects.find((item) => item.id === subjectId) ?? subjects[0];
  const [all, setAll] = useState(false);
  const [guideDismissed, setGuideDismissed] = useState(false);

  return (
    <LearnContext.Provider
      value={{
        ...state,
        subject,
        setSubject,
        all,
        setAll,
        guideDismissed,
        dismissGuide: () => setGuideDismissed(true),
      }}
    >
      {children}
    </LearnContext.Provider>
  );
}
