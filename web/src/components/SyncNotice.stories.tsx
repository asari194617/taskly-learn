import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";
import { SyncNotice } from "./SyncNotice";

const meta = {
  title: "Learn/SyncNotice",
  component: SyncNotice,
  args: { disconnected: false, pending: 2, failed: 0, retry: fn() },
} satisfies Meta<typeof SyncNotice>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Offline: Story = {
  args: { disconnected: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("解答 2 件を端末に保存");
  },
};

export const Retry: Story = {
  args: { failed: 1 },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: "今すぐ同期" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(args.retry).toHaveBeenCalledOnce();
  },
};
