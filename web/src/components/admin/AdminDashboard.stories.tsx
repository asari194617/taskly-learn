import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";
import { AdminDashboard, type Report } from "./AdminDashboard";

const report: Report = {
  revision: "sample",
  providers: { cohere: true, deepinfra: true, openai: false },
  grading: { exact: 1240, alternative: 128, reject: 54, ai: 84, pending: 1 },
  subjects: [
    {
      id: "se",
      title: "科学技術英語",
      units: [
        "基本構文",
        "動詞の構文と受動態",
        "助動詞",
        "不定詞",
        "分詞による修飾",
        "動名詞と不定詞",
        "関係代名詞",
      ].map((title, i) => ({ id: String(i), title, total: i === 1 ? 9 : 10, required: 4 })),
    },
  ],
};
const meta = {
  title: "Admin/運用状況",
  component: AdminDashboard,
  parameters: { layout: "fullscreen" },
  args: { state: { status: "ready", report }, onRefresh: fn() },
} satisfies Meta<typeof AdminDashboard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {
  play: async ({ canvas, args, userEvent }) => {
    await expect(canvas.getByRole("table", { name: "科学技術英語" })).toBeVisible();
    await expect(canvas.getByText("28問")).toBeVisible();
    await expect(canvas.getByText("69問")).toBeVisible();
    await expect(canvas.getByText("1,240件")).toBeVisible();
    const logout = canvas.getByRole("button", { name: "ログアウト" }).closest("form");
    await expect(logout).toHaveAttribute("action", "/auth/logout");
    await expect(logout).toHaveAttribute("method", "post");
    const button = canvas.getByRole("button", { name: "更新" });
    button.focus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onRefresh).toHaveBeenCalledTimes(1);
  },
};
export const Loading: Story = {
  args: { state: { status: "loading" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "更新" })).toBeDisabled();
  },
};
export const NoSubjects: Story = {
  args: { state: { status: "ready", report: { ...report, revision: "", subjects: [] } } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("登録された科目はありません。")).toBeVisible();
  },
};
export const NoUnits: Story = {
  args: {
    state: {
      status: "ready",
      report: { ...report, subjects: [{ id: "math", title: "数学", units: [] }] },
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("登録された単元はありません。")).toBeVisible();
  },
};
export const Forbidden: Story = {
  args: { state: { status: "failed", code: 403 } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("権限");
    await expect(canvas.getByRole("link", { name: "ログイン画面に戻る" })).toHaveAttribute(
      "href",
      "/login?returnTo=admin",
    );
    await expect(canvas.queryByRole("table")).not.toBeInTheDocument();
  },
};
export const Unavailable: Story = { args: { state: { status: "failed", code: 404 } } };
export const Busy: Story = { args: { state: { status: "failed", code: 429 } } };
export const Offline: Story = { args: { state: { status: "failed", code: 0 } } };
