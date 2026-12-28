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
import { Mascot } from "../../../components/Mascot";
import { SyncNotice } from "../../../components/SyncNotice";
import { type Catalog, catalog, RequestFailed, SessionExpired } from "../../../lib/api";
import type { Progress, Subject } from "../../../lib/learn";
import { learnPaths } from "../../../lib/learn-routes";
import {
  allowOffline,
  clearOfflineForLogout,
  type LocalLearn,
  localLearn,
  lockOffline,
  mergeCatalog,
  mergeProgress,
  offlineAccount,
  offlineOwner,
  prepareOfflinePages,
} from "../../../lib/offline-learn";
import { useAnswerSync } from "./useAnswerSync";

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
  updateProgress: (progress: Progress) => void;
  disconnected: boolean;
  sync: ReturnType<typeof useAnswerSync>;
  logout: () => Promise<boolean>;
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
  const initialLocal = useRef<LocalLearn | undefined>(undefined);
  const [status, setStatus] = useState<"loading" | "ready" | "hidden" | "expired" | "failed">(
    "loading",
  );
  const [failure, setFailure] = useState("");
  const [disconnected, setDisconnected] = useState(false);
  const [tip, setTip] = useState(0);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState<number | null>(0);
  const catalogRetries = useRef(0);
  const catalogRequest = useRef<AbortController | undefined>(undefined);

  const refreshCatalog = useCallback(() => {
    catalogRequest.current?.abort();
    setRevision((previous) => (previous ?? 0) + 1);
  }, []);

  const expire = useCallback(() => {
    catalogRequest.current?.abort();
    lockOffline(accountId.current ?? offlineAccount());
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
    const online = () => refreshCatalog();
    const offline = () => setDisconnected(true);
    const storage = (event: StorageEvent) => {
      if (
        event.key !== offlineOwner ||
        !accountId.current ||
        offlineAccount() === accountId.current
      )
        return;
      if (!event.newValue) return expire();
      setData(undefined);
      setStatus("loading");
      refreshCatalog();
    };
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    window.addEventListener("storage", storage);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      window.removeEventListener("storage", storage);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [expire, refreshCatalog]);

  useEffect(() => {
    // Wait for a submitted grade to commit before refreshing the server's progress snapshot.
    if (revision === null || busy || status === "hidden" || status === "expired") return;
    const controller = new AbortController();
    catalogRequest.current = controller;
    if (status === "loading")
      setTip((Math.floor(Math.random() * tips.length) + revision) % tips.length);
    const load = async () => {
      try {
        if (!navigator.onLine)
          throw new RequestFailed(
            "接続できません。オンラインで教材を読み込んでください。",
            0,
            0,
            true,
          );
        const id = accountId.current ?? offlineAccount();
        const beforeRequest = id ? localLearn(id).catch(() => undefined) : undefined;
        const [fresh, before] = await Promise.all([catalog(controller.signal), beforeRequest]);
        if (controller.signal.aborted) return;
        const cached = await localLearn(fresh.account.id, (current) => ({
          ...current,
          catalog: mergeCatalog(fresh, id === fresh.account.id ? before : undefined, current),
        })).catch(() => undefined);
        const snapshot = cached?.catalog ?? fresh;
        if (controller.signal.aborted) return;
        if (accountId.current && accountId.current !== snapshot.account.id) {
          router.replace(learnPaths.study);
        }
        if (accountId.current !== snapshot.account.id) initialLocal.current = cached;
        accountId.current = snapshot.account.id;
        if (cached && allowOffline(snapshot.account.id)) {
          void prepareOfflinePages().catch(() => undefined);
        }
        setData(snapshot);
        catalogRetries.current = 0;
        setDisconnected(false);
        setStatus("ready");
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof SessionExpired) return expire();
        if (error instanceof RequestFailed && error.retryable) {
          setDisconnected(true);
          if (status === "ready") return;
          const id = offlineAccount();
          const stored = id ? await localLearn(id).catch(() => undefined) : undefined;
          if (controller.signal.aborted) return;
          if (id && stored?.catalog && offlineAccount() === id) {
            if (accountId.current !== id) initialLocal.current = stored;
            accountId.current = id;
            setData(stored.catalog);
            setStatus("ready");
            return;
          }
        }
        if (status === "ready") return;
        setFailure(error instanceof Error ? error.message : "教材を読み込めませんでした。");
        setStatus("failed");
      } finally {
        if (!controller.signal.aborted) setRevision(null);
      }
    };
    void load();
    return () => {
      controller.abort();
      catalogRequest.current = undefined;
    };
  }, [status, busy, revision, expire, router]);

  useEffect(() => {
    if (
      !disconnected ||
      !navigator.onLine ||
      revision !== null ||
      status === "hidden" ||
      status === "expired"
    )
      return;
    const delay = Math.min(60_000, 1500 * 2 ** Math.min(catalogRetries.current, 6));
    const timer = setTimeout(
      () => {
        catalogRetries.current++;
        refreshCatalog();
      },
      delay * (1 + Math.random()),
    );
    return () => clearTimeout(timer);
  }, [disconnected, refreshCatalog, revision, status]);

  const setGradeBusy = useCallback((value: boolean) => {
    if (value) catalogRequest.current?.abort();
    setBusy(value);
  }, []);

  const updateProgress = useCallback((progress: Progress) => {
    setData(
      (current) =>
        current && {
          ...current,
          progress: mergeProgress(current.progress, progress),
        },
    );
  }, []);

  const stop = useCallback(() => {
    catalogRequest.current?.abort();
    flushSync(() => setStatus("hidden"));
  }, []);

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
            initialLocal={initialLocal.current}
            active={status === "ready"}
            setGradeBusy={setGradeBusy}
            updateProgress={updateProgress}
            disconnected={disconnected}
            stop={stop}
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
  initialLocal,
  stop,
  ...state
}: {
  children: ReactNode;
  initialLocal?: LocalLearn;
  stop: () => void;
} & Pick<
  LearnState,
  "data" | "active" | "setGradeBusy" | "updateProgress" | "expire" | "disconnected"
>) {
  const account = state.data.account.id;
  const sync = useAnswerSync(
    account,
    state.active,
    initialLocal,
    state.updateProgress,
    state.expire,
  );
  const pending = sync.answers.filter((answer) => !answer.failure).length;
  const failed = sync.answers.length - pending;
  const logout = () => clearOfflineForLogout(account, stop);

  const subjects = state.data.subjects;
  const [subjectId, setSubject] = useState(subjects[0].id);
  const subject = subjects.find((item) => item.id === subjectId) ?? subjects[0];
  const [all, setAll] = useState(false);
  const [guideDismissed, setGuideDismissed] = useState(false);

  return (
    <LearnContext.Provider
      value={{
        ...state,
        sync,
        logout,
        subject,
        setSubject,
        all,
        setAll,
        guideDismissed,
        dismissGuide: () => setGuideDismissed(true),
      }}
    >
      <SyncNotice
        disconnected={state.disconnected || sync.connectionFailed}
        pending={sync.deferred || state.disconnected ? pending : 0}
        failed={failed}
        retry={sync.retry}
      />
      {children}
    </LearnContext.Provider>
  );
}
