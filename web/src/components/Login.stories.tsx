import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";
import { Login } from "./Login";

const meta = {
  title: "Learn/Login",
  component: Login,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof Login>;
export default meta;
type Story = StoryObj<typeof meta>;

export const SignedOut: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Taskly Learn" })).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Taskly でログイン" })).toHaveAttribute(
      "href",
      "/auth/start",
    );
  },
};
export const Retry: Story = {
  args: { admin: true, error: "auth" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("ログインできませんでした");
    await expect(canvas.getByRole("link", { name: "Taskly でログイン" })).toHaveAttribute(
      "href",
      "/auth/start?returnTo=admin",
    );
  },
};
export const Forbidden: Story = {
  args: { admin: true, error: "forbidden" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("管理画面を表示できません");
    await expect(canvas.getByRole("link", { name: "学習画面に戻る" })).toHaveAttribute("href", "/");
    const form = canvas.getByRole("button", { name: "アカウントを変更" }).closest("form");
    await expect(form).toHaveAttribute("action", "/auth/logout");
    await expect(form).toHaveAttribute("method", "post");
  },
};
