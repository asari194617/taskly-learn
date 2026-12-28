import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";
import { useState } from "react";
import { AccountMenu } from "./AccountMenu";

const account = { name: "佐藤 みどり", id: "learner-1", admin: false };
const meta = {
  title: "Learn/AccountMenu",
  component: AccountMenu,
  args: { account },
  decorators: [
    (Story) => (
      <div
        style={{
          display: "flex",
          justifyContent: "flex-end",
          minHeight: 260,
          padding: 16,
          alignItems: "start",
        }}
      >
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AccountMenu>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Learner: Story = {
  play: async ({ canvas, userEvent }) => {
    const trigger = canvas.getByRole("button", { name: /アカウントメニュー/ });
    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.queryByRole("link")).not.toBeInTheDocument();
    const form = canvas.getByRole("button", { name: "ログアウト" }).closest("form");
    await expect(form).toHaveAttribute("action", "/auth/logout");
    await expect(form).toHaveAttribute("method", "post");
    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  },
};
export const SoundEffects: Story = {
  render: (args) => {
    const [enabled, setEnabled] = useState(true);
    return <AccountMenu {...args} soundEffects={{ enabled, setEnabled }} />;
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /アカウントメニュー/ }));
    const toggle = canvas.getByRole("button", { name: "効果音" });
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
  },
};
export const Administrator: Story = {
  args: { account: { ...account, admin: true } },
  play: async ({ canvas, userEvent }) => {
    const trigger = canvas.getByRole("button", { name: /佐藤 みどり/ });
    trigger.focus();
    await userEvent.keyboard("{Enter}{Tab}");
    const admin = canvas.getByRole("link", { name: "管理画面" });
    await expect(admin).toHaveAttribute("href", "/admin");
    await expect(admin).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect(trigger).toHaveFocus();
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  },
};
export const NoDisplayName: Story = {
  args: { account: { ...account, name: "  " } },
  play: async ({ canvas, userEvent, canvasElement }) => {
    const trigger = canvas.getByRole("button", { name: /Taskly/ });
    await userEvent.click(trigger);
    await userEvent.click(canvasElement);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
  },
};
