import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, waitFor } from "storybook/test";
import { Header } from "./Header";

const meta = {
  title: "Learn/Header",
  component: Header,
  parameters: { layout: "fullscreen", nextjs: { appDirectory: true } },
  args: { tab: "study", days: 0 },
} satisfies Meta<typeof Header>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Study: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("navigation")).toHaveStyle({ position: "static" });
    await expect(canvas.getByRole("link", { current: "page" })).toHaveTextContent("学習");
    await expect(canvas.getByTitle("連続学習日数")).toHaveTextContent("0日");
    await expect(canvas.getByRole("link", { name: "復習" })).toHaveAttribute("href", "/review");
  },
};

export const Review: Story = {
  args: { tab: "review", days: 3 },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { current: "page" })).toHaveTextContent("復習");
    await expect(canvas.getByRole("link", { name: "学習記録" })).toHaveAttribute(
      "href",
      "/records",
    );
    await expect(canvas.getByRole("link", { name: "Taskly Learn" })).toHaveAttribute("href", "/");
  },
};

export const Compact: Story = {
  args: { tab: "stats", days: 1000 },
  globals: { viewport: { value: "mobile1" } },
  play: async ({ canvas, userEvent }) => {
    const header = canvas.getByRole("banner");
    await expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
    await expect(canvas.getByRole("navigation")).toHaveStyle({ position: "fixed" });
    await expect(canvas.getByRole("link", { current: "page" })).toHaveTextContent("学習記録");
    canvas.getByRole("link", { name: "Taskly Learn" }).focus();
    await userEvent.tab();
    const study = canvas.getByRole("link", { name: "学習" });
    await expect(study).toHaveFocus();
    await expect(study).toHaveAttribute("href", "/");
  },
};

export const InvalidStreak: Story = {
  args: { days: -1 },
  play: async ({ canvas }) => {
    await expect(canvas.getByTitle("連続学習日数")).toHaveTextContent("0日");
  },
};
export const SignedIn: Story = {
  args: { account: { id: "demo", name: "佐藤 みどり", admin: true } },
  play: async ({ canvas, userEvent }) => {
    const trigger = canvas.getByRole("button", { name: /アカウントメニュー/ });
    await userEvent.click(trigger);
    await expect(canvas.getByRole("link", { name: "管理画面" })).toBeVisible();
    canvas.getByRole("link", { name: "復習" }).focus();
    await waitFor(() => expect(trigger).toHaveAttribute("aria-expanded", "false"));
  },
};

export const MobileAccount: Story = {
  ...Compact,
  args: {
    ...Compact.args,
    account: { id: "demo", name: "ユーザー名が長いケースの確認用", admin: false },
  },
};
