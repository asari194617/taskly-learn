import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, waitFor } from "storybook/test";
import { Course } from "./Course";

const meta = {
  title: "Learn/Course",
  component: Course,
  args: {
    subject: "科学技術英語",
    unit: "Unit 1　基本構文",
    started: false,
    onStart: fn(),
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 960, marginInline: "auto" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Course>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Start: Story = {
  play: async ({ canvas, args, userEvent }) => {
    await expect(canvas.getByRole("heading", { level: 1, name: args.subject })).toBeVisible();
    await expect(
      canvas.getByRole("heading", { level: 2, name: /Unit 1\s+基本構文/ }),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "学習をはじめる" }));
    await expect(args.onStart).toHaveBeenCalledTimes(1);
  },
};

export const Resume: Story = {
  args: { started: true, unit: "Unit 2　動詞の構文と受動態" },
  play: async ({ canvas, args, userEvent }) => {
    const button = canvas.getByRole("button", { name: "つづきから" });
    button.focus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onStart).toHaveBeenCalledTimes(1);
  },
};

export const Narrow: Story = {
  args: { unit: "Unit 12　動詞の構文と受動態" },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 288 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ canvas }) => {
    const layout = canvas.getByRole("button").parentElement;
    await expect(layout?.scrollWidth).toBe(layout?.clientWidth);
    await expect(canvas.getByRole("button")).toBeEnabled();
  },
};

export const ControlEngineering: Story = {
  args: {
    subject: "制御工学IB",
    unit: "Unit 1　Pythonとグラフの基礎",
    theme: "blue",
    artwork: "/lesson-media/waveform.webp",
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByRole("heading", { level: 1, name: "制御工学IB" })).toBeVisible();
    const artwork = canvasElement.querySelector("canvas.course-artwork");
    await waitFor(() => expect(artwork).toHaveAttribute("data-rendered", "true"));
    await expect(artwork).toHaveAttribute("aria-hidden", "true");
  },
};

export const Electromagnetics: Story = {
  args: {
    subject: "電磁気学ⅡB",
    unit: "Unit 1　電流と抵抗",
    theme: "teal",
    artwork: "/lesson-media/em-field-lines.webp",
  },
  play: async ({ canvas, canvasElement }) => {
    await expect(canvas.getByRole("heading", { name: "電磁気学ⅡB" })).toBeVisible();
    const artwork = canvasElement.querySelector("canvas.course-artwork");
    await waitFor(() => expect(artwork).toHaveAttribute("data-rendered", "true"));
    await expect(artwork).toHaveAttribute("aria-hidden", "true");
  },
};
