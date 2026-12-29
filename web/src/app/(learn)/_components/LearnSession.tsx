"use client";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Mascot } from "../../../components/Mascot";
import { SyncNotice } from "../../../components/SyncNotice";
import {
  type Catalog,
  catalog,
  type Overview,
  overview,
  RequestFailed,
  SessionExpired,
} from "../../../lib/api";
import type { OverviewSubject, Progress } from "../../../lib/learn";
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
type Snapshot =
  | { kind: "overview"; data: Overview }
  | { kind: "catalog"; data: Catalog; initialLocal?: LocalLearn };

type LearnState = {
  data: Overview;
  catalog?: Catalog;
  active: boolean;
  subject: OverviewSubject;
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
  const path = usePathname();
  const needsCatalog = path === learnPaths.practice || path.startsWith(`${learnPaths.practice}/`);
  const accountId = useRef<string | undefined>(undefined);
  const [snapshot, setSnapshot] = useState<Snapshot>();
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
    setSnapshot(undefined);
    setStatus("expired");
  }, []);

  useEffect(() => {
    if (status === "expired") location.replace("/login");
  }, [status]);

  useEffect(() => {
    // Mask the page before the browser can save it in the back/forward cache.
    const hide = () => {
      catalogRequest.current?.abort();
      flushSync(() => setStatus((current) => (current === "expired" ? current : "hidden")));
    };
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
      setSnapshot(undefined);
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

  const load = useEffectEvent(async (controller: AbortController, revision: number) => {
    const { signal } = controller;
    if (status === "loading")
      setTip((Math.floor(Math.random() * tips.length) + revision) % tips.length);
    setFailure("");
    const hasVisibleCatalog = status === "ready" && snapshot?.kind === "catalog";
    let presented = status === "ready";

    function presentCatalog(data: Catalog, stored?: LocalLearn) {
      if (accountId.current && accountId.current !== data.account.id) {
        router.replace(learnPaths.study);
      }
      accountId.current = data.account.id;
      setSnapshot((current) => ({
        kind: "catalog",
        data,
        initialLocal:
          current?.kind === "catalog" && current.data.account.id === data.account.id
            ? current.initialLocal
            : stored,
      }));
      setStatus("ready");
    }

    try {
      if (!navigator.onLine)
        throw new RequestFailed(
          "接続できません。オンラインで教材を読み込んでください。",
          0,
          0,
          true,
        );

      if (!accountId.current && !needsCatalog) {
        try {
          const compact = await overview(signal);
          if (signal.aborted) return;
          const oldOwner = offlineAccount();
          if (oldOwner && oldOwner !== compact.account.id) {
            // The overview can be preloaded. Recheck a changed account with the full request.
            lockOffline();
          } else {
            accountId.current = compact.account.id;
            setSnapshot({ kind: "overview", data: compact });
            setDisconnected(false);
            setStatus("ready");
            presented = true;
          }
        } catch (error) {
          // The full catalog also serves as a fallback during a rolling deployment.
          if (error instanceof SessionExpired) throw error;
          if (signal.aborted) return;
        }
      }

      const id = accountId.current ?? offlineAccount();
      const beforeRequest = id ? localLearn(id).catch(() => undefined) : undefined;
      const [fresh, before] = await Promise.all([catalog(signal), beforeRequest]);
      if (signal.aborted) return;
      const cached = await localLearn(fresh.account.id, (current) => ({
        ...current,
        catalog: mergeCatalog(fresh, id === fresh.account.id ? before : undefined, current),
      })).catch(() => undefined);
      if (signal.aborted) return;
      if (cached && allowOffline(fresh.account.id)) {
        void prepareOfflinePages().catch(() => undefined);
      }
      presentCatalog(cached?.catalog ?? fresh, cached);
      catalogRetries.current = 0;
      setDisconnected(false);
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof SessionExpired) return expire();
      if (error instanceof RequestFailed && error.retryable) {
        setDisconnected(true);
        if (hasVisibleCatalog) return;
        const id = offlineAccount();
        if (id && (!accountId.current || accountId.current === id)) {
          const stored = await localLearn(id).catch(() => undefined);
          if (signal.aborted) return;
          if (stored?.catalog && offlineAccount() === id) {
            presentCatalog(stored.catalog, stored);
            return;
          }
        }
      }
      if (hasVisibleCatalog) return;
      setFailure(error instanceof Error ? error.message : "教材を読み込めませんでした。");
      if (!presented) setStatus("failed");
    } finally {
      if (!signal.aborted) setRevision(null);
    }
  });

  const blocked = status === "hidden" || status === "expired";
  useEffect(() => {
    // Wait for a submitted grade to commit before refreshing the server's progress snapshot.
    if (revision === null || busy || blocked) return;
    const controller = new AbortController();
    catalogRequest.current = controller;
    void load(controller, revision);
    return () => {
      controller.abort();
      catalogRequest.current = undefined;
    };
  }, [blocked, busy, revision]);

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
    setSnapshot((current) =>
      current?.kind === "catalog"
        ? {
            ...current,
            data: { ...current.data, progress: mergeProgress(current.data.progress, progress) },
          }
        : current,
    );
  }, []);

  const stop = useCallback(() => {
    catalogRequest.current?.abort();
    flushSync(() => setStatus("hidden"));
  }, []);

  const full = snapshot?.kind === "catalog" ? snapshot : undefined;
  const visible = status === "ready" && (!needsCatalog || Boolean(full));
  return (
    <>
      {!visible && (
        <main className="center" aria-live="polite">
          <Mascot mood="think" />
          {status === "failed" || (status === "ready" && failure) ? (
            <>
              <p role="alert">{failure}</p>
              <button
                type="button"
                className="action"
                onClick={() => {
                  setStatus((current) => (current === "failed" ? "loading" : current));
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
      {snapshot && (
        <div hidden={!visible}>
          <LearnPreferences
            key={snapshot.data.account.id}
            data={snapshot.data}
            catalog={full?.data}
            initialLocal={full?.initialLocal}
            active={visible}
            setGradeBusy={setGradeBusy}
            updateProgress={updateProgress}
            disconnected={disconnected}
            stop={stop}
            expire={expire}
          >
            {(!needsCatalog || full) && children}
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
  "data" | "catalog" | "active" | "setGradeBusy" | "updateProgress" | "expire" | "disconnected"
>) {
  const account = state.data.account.id;
  const sync = useAnswerSync(
    account,
    state.active && Boolean(state.catalog),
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
      {state.catalog && (
        <SyncNotice
          disconnected={state.disconnected || sync.connectionFailed}
          pending={sync.deferred || state.disconnected ? pending : 0}
          failed={failed}
          retry={sync.retry}
        />
      )}
      {children}
    </LearnContext.Provider>
  );
}
