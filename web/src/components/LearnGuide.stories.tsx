import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, within } from "storybook/test";
import { LearnGuide } from "./LearnGuide";

const meta = {
  title: "Learn/LearnGuide",
  component: LearnGuide,
  args: { onDismiss: fn() },
} satisfies Meta<typeof LearnGuide>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FirstVisit: Story = {};

export const KeyboardDismissal: Story = {
  play: async ({ args, canvas, userEvent }) => {
    const guide = await canvas.findByRole("dialog", { name: "Taskly Learn の使い方" });
    const content = within(guide);
    await expect(content.getByRole("heading", { level: 2 })).toHaveFocus();
    await userEvent.tab();
    await expect(content.getByRole("button", { name: "学習ページへ" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(guide).not.toBeVisible();
    await expect(args.onDismiss).toHaveBeenCalledTimes(1);
  },
};
