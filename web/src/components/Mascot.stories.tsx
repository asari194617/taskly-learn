import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect } from "storybook/test";
import { Mascot } from "./Mascot";

const meta = {
  title: "Illustrations/Mascot",
  component: Mascot,
  parameters: { layout: "centered" },
  play: async ({ canvasElement }) => {
    const mascot = canvasElement.querySelector("svg");
    await expect(mascot).toBeVisible();
    await expect(mascot).toHaveAttribute("aria-hidden", "true");
    await expect(mascot).toHaveAttribute("focusable", "false");
  },
  decorators: [
    (Story) => (
      <div style={{ width: "min(320px, 85vw)" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Mascot>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Study: Story = {};
export const Happy: Story = { args: { mood: "happy" } };
export const Think: Story = { args: { mood: "think" } };
