import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminPage from "../../src/app/admin/page";

const unit = { id: "writing-1", title: "基本構文", total: 12, required: 4 };
const subject = { id: "writing", title: "科学技術英語", units: [unit] };
const report = {
  revision: "0123456789abcdef0123456789abcdef01234567",
  providers: { cohere: true, deepinfra: false, openai: true },
  grading: { exact: 97, alternative: 29, reject: 8, ai: 13, pending: 0 },
  subjects: [subject],
};
const api = vi.fn<typeof fetch>();
const refresh = () => screen.getByRole("button", { name: "更新" });

beforeEach(() => {
  api.mockReset();
  vi.stubGlobal("fetch", api);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("administration", () => {
  it("loads aggregates using the existing session and offers POST logout", async () => {
    api.mockResolvedValueOnce(Response.json(report));
    render(<AdminPage />);
    const table = await screen.findByRole("table", { name: subject.title });
    expect(screen.getByRole("heading", { level: 1, name: "管理画面" })).toBeVisible();
    for (const name of ["教材の登録状況", "判定の内訳", "AIの設定状況"]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeVisible();
    }
    const row = within(table).getByRole("row", { name: /基本構文/ });
    expect(within(row).getByRole("cell", { name: "12問" })).toBeVisible();
    expect(within(row).getByRole("cell", { name: "4問" })).toBeVisible();
    expect(screen.getByText(report.revision)).toBeVisible();
    for (const [label, value] of [
      ["模範解答と一致", "97件"],
      ["別解と一致", "29件"],
      ["AIを使わず不正解", "8件"],
      ["AIで判定", "13件"],
      ["判定保留", "0件"],
      ["Cohere", "設定済み"],
      ["OpenAI", "設定済み"],
      ["DeepInfra", "未設定"],
    ]) {
      expect(screen.getByText(label).nextElementSibling).toHaveTextContent(value);
    }
    expect(screen.getByRole("link", { name: "Taskly Learn" })).toHaveAttribute("href", "/");
    const logout = screen.getByRole("button", { name: "ログアウト" }).closest("form");
    expect(logout).toHaveAttribute("action", "/auth/logout");
    expect(logout).toHaveAttribute("method", "post");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(api).toHaveBeenCalledTimes(1);
    const [url, options] = api.mock.calls[0];
    expect(url).toBe("/api/admin");
    expect(options?.method ?? "GET").toBe("GET");
    expect(options?.cache).toBe("no-store");
    expect(options?.redirect).toBe("error");
    expect(options?.credentials ?? "same-origin").toBe("same-origin");
    expect(new Headers(options?.headers).has("Authorization")).toBe(false);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
  });

  it("discards stale content after the session expires and can refresh after access returns", async () => {
    const user = userEvent.setup();
    api
      .mockResolvedValueOnce(Response.json(report))
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(
        Response.json({ ...report, subjects: [{ ...subject, title: "技術英語演習" }] }),
      );
    render(<AdminPage />);
    expect(await screen.findByRole("table", { name: subject.title })).toBeVisible();
    await user.click(refresh());
    expect(await screen.findByRole("alert")).toHaveTextContent("権限がありません");
    expect(screen.getByRole("link", { name: "ログイン画面に戻る" })).toHaveAttribute(
      "href",
      "/login?returnTo=admin",
    );
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    await user.click(refresh());
    expect(await screen.findByRole("table", { name: "技術英語演習" })).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(api).toHaveBeenCalledTimes(3);
  });

  it.each([
    [401, "この画面を表示する権限がありません。"],
    [403, "この画面を表示する権限がありません。"],
    [404, "管理機能を利用できません。"],
    [429, "アクセスが集中しています。"],
    [500, "データを取得できませんでした。"],
  ] as const)("does not expose error response bodies on status %i", async (status, message) => {
    api.mockResolvedValueOnce(Response.json({ ...report, error: "backend detail" }, { status }));
    render(<AdminPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("backend detail");
    expect(refresh()).toBeEnabled();
  });

  it("handles a network error and a malformed response on retry", async () => {
    const user = userEvent.setup();
    api
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(new Response("<html>"));
    render(<AdminPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("データを取得できませんでした");
    await user.click(refresh());
    expect(await screen.findByRole("alert")).toHaveTextContent("データを取得できませんでした");
    expect(api).toHaveBeenCalledTimes(2);
  });

  it.each([
    null,
    { ...report, revision: null },
    { ...report, grading: { ...report.grading, exact: -1 } },
    { ...report, grading: { ...report.grading, ai: 1.5 } },
    { ...report, providers: { ...report.providers, cohere: "false" } },
    { ...report, subjects: {} },
    { ...report, subjects: [{ ...subject, units: null }] },
    { ...report, subjects: [{ ...subject, units: [{ ...unit, required: unit.total + 1 }] }] },
  ])("rejects invalid aggregates %#", async (invalid) => {
    api.mockResolvedValueOnce(Response.json(invalid));
    render(<AdminPage />);
    expect(await screen.findByRole("alert")).toBeVisible();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("accepts a unit where every registered question is required", async () => {
    const complete = { ...unit, required: unit.total };
    api.mockResolvedValueOnce(
      Response.json({ ...report, subjects: [{ ...subject, units: [complete] }] }),
    );
    render(<AdminPage />);
    const table = await screen.findByRole("table", { name: subject.title });
    expect(within(table).getByRole("row", { name: /基本構文/ })).toBeVisible();
  });

  it("shows empty states and zero totals without requiring a revision", async () => {
    const user = userEvent.setup();
    api
      .mockResolvedValueOnce(Response.json({ ...report, revision: "", subjects: [] }))
      .mockResolvedValueOnce(Response.json({ ...report, subjects: [{ ...subject, units: [] }] }));
    render(<AdminPage />);
    expect(await screen.findByText("登録された科目はありません。")).toBeVisible();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    await user.click(refresh());
    expect(await screen.findByText("登録された単元はありません。")).toBeVisible();
    const total = screen.getByRole("row", { name: /合計/ });
    expect(within(total).getAllByRole("cell", { name: "0問" })).toHaveLength(2);
  });

  it("aborts at 15 seconds and ignores late report data", async () => {
    vi.useFakeTimers();
    const pending = Promise.withResolvers<Response>();
    api.mockReturnValueOnce(pending.promise);
    render(<AdminPage />);
    act(() => {
      vi.advanceTimersByTime(14_999);
    });
    expect(screen.getByRole("status")).toBeVisible();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(api.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(refresh()).toBeEnabled();
    await act(async () => {
      pending.resolve(Response.json(report));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("データを取得できませんでした");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("aborts an in-flight report on unmount", async () => {
    const pending = Promise.withResolvers<Response>();
    api.mockReturnValueOnce(pending.promise);
    const { unmount } = render(<AdminPage />);
    expect(refresh()).toBeDisabled();
    unmount();
    expect(api.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await act(async () => {
      pending.resolve(Response.json(report));
    });
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});

it("never restores a cached report after sign-out", async () => {
  api
    .mockResolvedValueOnce(Response.json(report))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  render(<AdminPage />);
  expect(await screen.findByRole("table")).toBeVisible();
  act(() => {
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  await act(async () => {
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  });
  expect(screen.getByRole("alert")).toHaveTextContent("権限がありません");
});

it("loads fresh counts after returning from a hidden tab", async () => {
  api
    .mockResolvedValueOnce(Response.json(report))
    .mockResolvedValueOnce(Response.json({ ...report, subjects: [] }));
  render(<AdminPage />);
  expect(await screen.findByRole("table")).toBeVisible();
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  hidden.mockReturnValue(false);
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  hidden.mockRestore();
  expect(screen.getByText("登録された科目はありません。")).toBeVisible();
});
