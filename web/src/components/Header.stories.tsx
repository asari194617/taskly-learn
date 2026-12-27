import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor } from "storybook/test";
import { Header } from "./Header";

const meta = {
  title: "Learn/Header",
  component: Header,
  parameters: { layout: "fullscreen" },
  args: { tab: "study", days: 0, onSelect: fn() },
} satisfies Meta<typeof Header>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Study: Story = {
  play: async ({ canvas, args, userEvent }) => {
    await expect(canvas.getByRole("button", { current: "page" })).toHaveTextContent("学習");
    await expect(canvas.getByTitle("連続学習日数")).toHaveTextContent("0日");
    await userEvent.click(canvas.getByRole("button", { name: "復習" }));
    await expect(args.onSelect).toHaveBeenCalledWith("review");
  },
};

export const Review: Story = {
  args: { tab: "review", days: 3 },
  play: async ({ canvas, args, userEvent }) => {
    await expect(canvas.getByRole("button", { current: "page" })).toHaveTextContent("復習");
    canvas.getByRole("button", { name: "学習記録" }).focus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onSelect).toHaveBeenCalledWith("stats");
    await userEvent.click(canvas.getByRole("button", { name: "Taskly Learn" }));
    await expect(args.onSelect).toHaveBeenLastCalledWith("study");
  },
};

export const Compact: Story = {
  args: { tab: "stats", days: 1000 },
  decorators: [
    (Story) => (
      <div style={{ width: 320 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas, args, userEvent }) => {
    const header = canvas.getByRole("banner");
    await expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth);
    await expect(canvas.getByRole("button", { current: "page" })).toHaveTextContent("学習記録");
    await userEvent.click(canvas.getByRole("button", { name: "学習" }));
    await expect(args.onSelect).toHaveBeenCalledWith("study");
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
    canvas.getByRole("button", { name: "復習" }).focus();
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
