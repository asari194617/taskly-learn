import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Catalog } from "../../src/lib/api";
import {
  allowOffline,
  clearOfflineForLogout,
  localLearn,
  lockOffline,
  mergeCatalog,
  mergeProgress,
  notifyOfflineChange,
  offlineAccount,
  offlineChanged,
  offlineOwner,
  prepareOfflinePages,
} from "../../src/lib/offline-learn";

const catalog: Catalog = {
  account: { id: "17", name: "学習者", admin: false },
  subjects: [],
  progress: {},
};
const answer = { id: "attempt", questionId: "q", answer: "Example", answeredAt: "2026-12-27" };

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("offline learning storage", () => {
  it("persists queued answers atomically and isolates accounts", async () => {
    await localLearn("17", () => ({ catalog, answers: [] }));
    await Promise.all([
      localLearn("17", (state) => ({ ...state, answers: [...state.answers, answer] })),
      localLearn("17", (state) => ({
        ...state,
        answers: [...state.answers, { ...answer, id: "other" }],
      })),
    ]);
    expect(await localLearn("17")).toEqual({
      catalog,
      answers: [answer, { ...answer, id: "other" }],
    });
    expect(await localLearn("18")).toEqual({ answers: [] });
    notifyOfflineChange("17");
    expect(localStorage.getItem(offlineChanged)).toMatch(/^17:/);
  });

  it("checks tab authorization, account changes, and the offline lease", () => {
    vi.useFakeTimers();
    allowOffline("17");
    const owner = localStorage.getItem(offlineOwner);
    allowOffline("17");
    expect(localStorage.getItem(offlineOwner)).toBe(owner);
    expect(offlineAccount()).toBe("17");
    vi.advanceTimersByTime(24 * 3600 * 1000);
    expect(offlineAccount()).toBeUndefined();
    allowOffline("17");
    localStorage.setItem(offlineOwner, "18:next");
    expect(offlineAccount()).toBeUndefined();
    lockOffline("17");
    expect(localStorage.getItem(offlineOwner)).toBe("18:next");
    expect(sessionStorage.getItem(offlineOwner)).toBeNull();
  });

  it("requires connectivity and consent before deleting unsynced answers on logout", async () => {
    allowOffline("19");
    await localLearn("19", () => ({ answers: [answer] }));
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const alert = vi.spyOn(window, "alert").mockImplementation(() => {});
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const stop = vi.fn();
    expect(await clearOfflineForLogout("19", stop)).toBe(false);
    expect(alert).toHaveBeenCalledOnce();
    online.mockReturnValue(true);
    expect(await clearOfflineForLogout("19", stop)).toBe(false);
    expect(confirm).toHaveBeenCalledOnce();
    expect(stop).not.toHaveBeenCalled();
    expect(offlineAccount()).toBe("19");
    confirm.mockReturnValue(true);
    expect(await clearOfflineForLogout(undefined, stop)).toBe(true);
    expect(stop).toHaveBeenCalledOnce();
    expect(await localLearn("19")).toEqual({ answers: [] });
    expect(localStorage.getItem(offlineOwner)).toBeNull();
  });

  it("uses freshly fetched progress while retaining a grade committed during the fetch", () => {
    const one = { last: true, correct: 1, daily: { 7: 1 } };
    const two = { last: false, correct: 1, daily: { 7: 2 } };
    expect(mergeProgress({ q: two }, { q: one })).toEqual({ q: two });
    expect(mergeProgress({ q: one }, { q: two })).toEqual({ q: two });
    const previous = { catalog: { ...catalog, progress: { q: one, reset: two } }, answers: [] };
    const current = { catalog: { ...catalog, progress: { q: two, reset: two } }, answers: [] };
    expect(mergeCatalog(catalog, previous, current).progress).toEqual({ q: two });
    expect(mergeCatalog(catalog, undefined, current).progress).toEqual({});
  });

  it("registers the app shell only when Service Workers are available", async () => {
    await expect(prepareOfflinePages()).resolves.toBeUndefined();
    const register = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "serviceWorker", {
      value: { register },
      configurable: true,
    });
    try {
      await prepareOfflinePages();
      expect(register).toHaveBeenCalledWith("/learn-offline-sw.js");
    } finally {
      Reflect.deleteProperty(navigator, "serviceWorker");
    }
  });

  it("shares only visited same-origin font URLs with the active worker once", async () => {
    const postMessage = vi.fn();
    const register = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "serviceWorker", {
      value: { register, ready: Promise.resolve({ active: { postMessage } }) },
      configurable: true,
    });
    Object.defineProperty(document, "fonts", {
      value: { ready: Promise.resolve() },
      configurable: true,
    });
    const timing = vi
      .spyOn(performance, "getEntriesByType")
      .mockReturnValue(
        [
          `${location.origin}/_next/static/media/visited.woff2`,
          `${location.origin}/_next/static/media/query.woff2?v=1`,
          `${location.origin}/_next/static/chunks/styles.css`,
          "https://fonts.example/other.woff2",
        ].map((name) => ({ name }) as PerformanceEntry),
      );
    try {
      await prepareOfflinePages();
      await prepareOfflinePages();
      await vi.waitFor(() =>
        expect(postMessage).toHaveBeenCalledExactlyOnceWith({
          type: "warm-fonts",
          paths: ["/_next/static/media/visited.woff2"],
        }),
      );
    } finally {
      timing.mockRestore();
      Reflect.deleteProperty(document, "fonts");
      Reflect.deleteProperty(navigator, "serviceWorker");
    }
  });
});
