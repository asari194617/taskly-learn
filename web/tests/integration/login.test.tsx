import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import LoginPage from "../../src/app/login/page";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("Taskly login", () => {
  it("provides a local login link in the static HTML", () => {
    const html = renderToString(<LoginPage />);
    expect(html).toContain('href="/auth/start"');
    expect(html).not.toContain("returnTo");
  });

  it.each([
    ["", "/auth/start"],
    ["?returnTo=admin", "/auth/start?returnTo=admin"],
    ["?returnTo=https://example.invalid&error=unknown", "/auth/start"],
    ["?returnTo=//example.invalid", "/auth/start"],
    ["?returnTo=admin%26next%3D1", "/auth/start"],
  ])("allows only the configured return destination for %s", (query, href) => {
    window.history.replaceState(null, "", `/login${query}`);
    render(<LoginPage />);
    const login = screen.getByRole("link", { name: "Taskly でログイン" });
    expect(login).toHaveAttribute("href", href);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("example.invalid");
  });

  it("keeps the admin destination on retry and updates after history navigation", () => {
    window.history.replaceState(null, "", "/login?returnTo=admin&error=auth");
    render(<LoginPage />);
    expect(screen.getByRole("alert")).toHaveTextContent("ログインできませんでした");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/auth/start?returnTo=admin");
    act(() => {
      window.history.replaceState(null, "", "/login?error=forbidden");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(screen.getByRole("alert")).toHaveTextContent("管理画面を表示できません");
    expect(screen.getByRole("link", { name: "学習画面に戻る" })).toHaveAttribute("href", "/");
    const form = screen.getByRole("button", { name: "アカウントを変更" }).closest("form");
    expect(form).toHaveAttribute("method", "post");
    expect(form).toHaveAttribute("action", "/auth/logout");
    expect(screen.queryByRole("link", { name: "Taskly でログイン" })).not.toBeInTheDocument();
  });
});
