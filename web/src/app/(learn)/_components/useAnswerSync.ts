import { useEffect, useRef, useState } from "react";
import { check, RequestFailed, SessionExpired } from "../../../lib/api";
import type { Progress } from "../../../lib/learn";
import {
  type LocalLearn,
  localLearn,
  mergeProgress,
  notifyOfflineChange,
  offlineChanged,
  type SavedAnswer,
} from "../../../lib/offline-learn";

const saveFailed = "端末に解答を保存できませんでした。接続してからもう一度お試しください。";

export function useAnswerSync(
  account: string,
  active: boolean,
  initialLocal: LocalLearn | undefined,
  updateProgress: (progress: Progress) => void,
  expire: () => void,
) {
  const [local, setLocal] = useState<LocalLearn>();
  const [deferred, setDeferred] = useState(false);
  const [connectionFailed, setConnectionFailed] = useState(false);
  const trigger = useRef<(reason?: "manual" | "online") => void>(() => {});
  const backoff = useRef({ attempts: 0, until: 0, throttledUntil: 0 });

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    let running = false;
    let requested = false;
    const retry = backoff.current;

    async function drain() {
      while (!signal.aborted) {
        const state = await localLearn(account);
        if (signal.aborted) return;
        setLocal(state);
        if (state.catalog) updateProgress(state.catalog.progress);
        const answer = state.answers.find((item) => !item.failure);
        if (!answer || !navigator.onLine) return;
        if (retry.until > Date.now()) {
          setDeferred(true);
          timer = setTimeout(wake, retry.until - Date.now());
          return;
        }
        try {
          const grade = await check(
            account,
            answer.questionId,
            answer.answer,
            signal,
            answer.id,
            answer.answeredAt,
          );
          if (signal.aborted) return;
          await localLearn(account, (current) => {
            if (!current.answers.some((item) => item.id === answer.id)) return current;
            return {
              answers: current.answers.filter((item) => item.id !== answer.id),
              grades: [...(current.grades ?? []).slice(-63), { id: answer.id, value: grade }],
              catalog: current.catalog && {
                ...current.catalog,
                progress: mergeProgress(current.catalog.progress, {
                  [answer.questionId]: grade.history,
                }),
              },
            };
          });
          if (signal.aborted) return;
          updateProgress({ [answer.questionId]: grade.history });
          notifyOfflineChange(account);
          retry.attempts = 0;
          retry.until = 0;
          retry.throttledUntil = 0;
          setDeferred(false);
          setConnectionFailed(false);
        } catch (error) {
          if (signal.aborted) return;
          if (error instanceof SessionExpired) return expire();
          if (error instanceof RequestFailed && !error.retryable) {
            await localLearn(account, (current) => ({
              ...current,
              answers: current.answers.map((item) =>
                item.id === answer.id ? { ...item, failure: error.message } : item,
              ),
            }));
            notifyOfflineChange(account);
            continue;
          }
          // A malformed response may also follow a committed grade. Replay the
          // original ID, and keep the answer queued until a valid receipt arrives.
          const delay = Math.min(60_000, 1500 * 2 ** Math.min(retry.attempts++, 6));
          const retryAfter = error instanceof RequestFailed ? error.retryAfter : 0;
          retry.throttledUntil = Date.now() + retryAfter;
          retry.until = Date.now() + Math.max(retryAfter, delay * (1 + Math.random()));
          setDeferred(true);
          setConnectionFailed(
            error instanceof RequestFailed && (error.network || error.status >= 500),
          );
          timer = setTimeout(wake, retry.until - Date.now());
          return;
        }
      }
    }

    function wake(reason?: "manual" | "online") {
      if (signal.aborted) return;
      if (reason) retry.until = retry.throttledUntil;
      if (running) {
        requested = true;
        return;
      }
      clearTimeout(timer);
      running = true;
      // Cross-tab serialization keeps attempts in order. If a request outlives
      // its tab, the server's receipt also protects against a duplicate commit.
      const sync = navigator.locks
        ? navigator.locks.request(`taskly-learn-sync:${account}`, { signal }, drain)
        : drain();
      void sync
        .catch(() => {
          if (!signal.aborted) setDeferred(true);
        })
        .finally(() => {
          running = false;
          if (requested) {
            requested = false;
            wake();
          }
        });
    }
    trigger.current = wake;
    const reconnect = () => wake("online");
    const foreground = () => {
      if (!document.hidden) wake();
    };
    const storage = (event: StorageEvent) => {
      if (event.key === offlineChanged && event.newValue?.startsWith(`${account}:`)) wake();
    };
    window.addEventListener("online", reconnect);
    window.addEventListener("focus", foreground);
    window.addEventListener("storage", storage);
    document.addEventListener("visibilitychange", foreground);
    wake();
    return () => {
      controller.abort();
      clearTimeout(timer);
      trigger.current = () => {};
      window.removeEventListener("online", reconnect);
      window.removeEventListener("focus", foreground);
      window.removeEventListener("storage", storage);
      document.removeEventListener("visibilitychange", foreground);
    };
  }, [account, active, expire, updateProgress]);

  async function save(answer: SavedAnswer): Promise<SavedAnswer | undefined> {
    let saved: SavedAnswer | undefined;
    try {
      const next = await localLearn(account, (current) => {
        const existing = current.answers.find(
          (item) => item.questionId === answer.questionId && !item.failure,
        );
        saved = existing ?? answer;
        if (existing) return current;
        return {
          ...current,
          answers: [
            ...current.answers.filter((item) => item.questionId !== answer.questionId),
            answer,
          ],
        };
      });
      setLocal(next);
      notifyOfflineChange(account);
      trigger.current();
      return saved;
    } catch {
      if (!navigator.onLine) throw new Error(saveFailed);
      // Browsers that disable IndexedDB can still grade directly when online.
      return undefined;
    }
  }

  return {
    answers: (local ?? initialLocal)?.answers ?? [],
    grades: (local ?? initialLocal)?.grades ?? [],
    deferred,
    connectionFailed,
    retry: () => trigger.current("manual"),
    save,
  };
}
