import type { WritingResult } from "../components/Writing";
import type { Catalog } from "./api";
import type { History, Progress } from "./learn";

export type SavedAnswer = {
  id: string;
  questionId: string;
  answer: string;
  answeredAt: string;
  failure?: string;
};

export type SavedGrade = WritingResult & { history: History };
export type LocalLearn = {
  catalog?: Catalog;
  answers: SavedAnswer[];
  grades?: { id: string; value: SavedGrade }[];
};
const database = "taskly-learn";
const table = "learners";
export const offlineOwner = "taskly.learn.offline.owner";
export const offlineChanged = "taskly.learn.offline.changed";
const leaseDuration = 24 * 60 * 60 * 1000;

let connection: Promise<IDBDatabase> | undefined;

function open() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(table);
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        connection = undefined;
      };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  }).catch((error) => {
    connection = undefined;
    throw error;
  });
  return connection;
}

export async function localLearn(
  account: string,
  update?: (state: LocalLearn) => LocalLearn,
): Promise<LocalLearn> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(table, update ? "readwrite" : "readonly");
    const store = tx.objectStore(table);
    const read = store.get(account);
    let state: LocalLearn;
    read.onsuccess = () => {
      state = read.result ?? { answers: [] };
      if (update) {
        state = update(state);
        if (!state.catalog && !state.answers.length) store.delete(account);
        else store.put(state, account);
      }
    };
    tx.oncomplete = () => resolve(state);
    tx.onabort = () => reject(tx.error);
  });
}

export function notifyOfflineChange(account: string) {
  try {
    localStorage.setItem(offlineChanged, `${account}:${crypto.randomUUID()}`);
  } catch {
    // Storage events are an optimization. Focus and sync also reread IndexedDB.
  }
}

export function allowOffline(account: string) {
  try {
    const current = localStorage.getItem(offlineOwner);
    const owner = current?.startsWith(`${account}:`)
      ? current
      : `${account}:${crypto.randomUUID()}`;
    localStorage.setItem(offlineOwner, owner);
    sessionStorage.setItem(offlineOwner, JSON.stringify([owner, Date.now() + leaseDuration]));
    return true;
  } catch {
    // The live session can still use Learn when browser storage is disabled.
    return false;
  }
}

export function offlineAccount() {
  try {
    const [owner, expiresAt] = JSON.parse(sessionStorage.getItem(offlineOwner) ?? "[]");
    if (owner && owner === localStorage.getItem(offlineOwner) && expiresAt > Date.now())
      return owner.split(":")[0] as string;
  } catch {
    // Unavailable or invalid storage cannot authorize offline access.
  }
}

export function lockOffline(account?: string) {
  try {
    sessionStorage.removeItem(offlineOwner);
    if (account && localStorage.getItem(offlineOwner)?.startsWith(`${account}:`))
      localStorage.removeItem(offlineOwner);
  } catch {
    // A storage policy may prevent offline access altogether.
  }
}

export async function clearOfflineForLogout(account?: string, stop?: () => void) {
  if (!navigator.onLine) {
    window.alert("ログアウトするには、インターネットに接続してください。");
    return false;
  }
  let owner = account;
  try {
    owner ??= localStorage.getItem(offlineOwner)?.split(":")[0];
  } catch {
    // With no browser storage there is no offline session to clear.
  }
  const local = owner ? await localLearn(owner).catch(() => undefined) : undefined;
  if (
    local?.answers.length &&
    !window.confirm("端末に残っている解答が削除されます。ログアウトしますか？")
  )
    return false;
  stop?.();
  lockOffline(owner);
  if (owner) await localLearn(owner, () => ({ answers: [] })).catch(() => undefined);
  return true;
}

function attempts(history?: History) {
  return history ? Object.values(history.daily).reduce((sum, count) => sum + count, 0) : 0;
}

export function mergeProgress(current: Progress, incoming: Progress) {
  const progress = { ...current };
  for (const [id, history] of Object.entries(incoming)) {
    const existing = Object.hasOwn(current, id) ? current[id] : undefined;
    // Both counts grow monotonically. A catalog read in another tab may be older
    // than the latest grade already written to the browser.
    if (attempts(history) >= attempts(existing))
      Object.defineProperty(progress, id, {
        value: history,
        enumerable: true,
        configurable: true,
        writable: true,
      });
  }
  return progress;
}

let fontWarmupStarted = false;

async function warmVisitedFonts() {
  await document.fonts.ready;
  const { active } = await navigator.serviceWorker.ready;
  const paths = performance.getEntriesByType("resource").flatMap(({ name }) => {
    const url = new URL(name);
    return url.origin === location.origin && !url.search && url.pathname.endsWith(".woff2")
      ? [url.pathname]
      : [];
  });
  if (paths.length) active?.postMessage({ type: "warm-fonts", paths });
}

export async function prepareOfflinePages() {
  if (!("serviceWorker" in navigator)) return;
  await navigator.serviceWorker.register("/learn-offline-sw.js");
  if (document.fonts && !fontWarmupStarted) {
    fontWarmupStarted = true;
    void warmVisitedFonts().catch(() => {
      fontWarmupStarted = false;
    });
  }
}

export function mergeCatalog(fresh: Catalog, before: LocalLearn | undefined, current: LocalLearn) {
  // The catalog is authoritative. Preserve only grades that arrived while its
  // request was in flight, so a server-side reset can also refresh the cache.
  const baseline = before?.catalog?.progress ?? {};
  const concurrent = Object.fromEntries(
    Object.entries(current.catalog?.progress ?? {}).filter(
      ([id, history]) =>
        attempts(history) > attempts(Object.hasOwn(baseline, id) ? baseline[id] : undefined),
    ),
  );
  return {
    ...fresh,
    progress: before ? mergeProgress(fresh.progress, concurrent) : fresh.progress,
  };
}
