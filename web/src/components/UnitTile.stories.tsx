import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";
import { UnitTile } from "./UnitTile";

const meta = {
  title: "Learn/UnitTile",
  component: UnitTile,
  args: { number: 1, title: "基本構文", completed: 0, total: 4, onClick: fn() },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 450, margin: "12px auto" }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof UnitTile>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unstarted: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const tile = canvas.getByRole("button", {
      name: /Unit 1 基本構文 0 \/ 4問/,
    });
    await userEvent.click(tile);
    await expect(args.onClick).toHaveBeenCalledTimes(1);
  },
};

export const InProgress: Story = {
  args: { number: 2, title: "動詞の構文と受動態", completed: 1 },
  play: async ({ canvas, userEvent, args }) => {
    const tile = canvas.getByRole("button", {
      name: /動詞の構文と受動態 1 \/ 4問/,
    });
    tile.focus();
    await userEvent.keyboard("{Enter}");
    await expect(args.onClick).toHaveBeenCalledTimes(1);
  },
};

export const Complete: Story = {
  args: { number: 3, title: "助動詞", completed: 4 },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /4 \/ 4問/ })).toBeEnabled();
  },
};

export const Empty: Story = {
  args: { number: 4, title: "不定詞", total: 0 },
  play: async ({ canvas, args, userEvent }) => {
    const tile = canvas.getByRole("button", { name: /準備中/ });
    await expect(tile).toBeDisabled();
    await userEvent.click(tile);
    await expect(args.onClick).not.toHaveBeenCalled();
  },
};

export const ExcessProgress: Story = {
  args: { number: 5, title: "分詞による修飾", completed: 7 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("4 / 4問")).toBeVisible();
  },
};

export const Gallery: Story = {
  render: (args) => (
    <div style={{ display: "grid", gap: 18 }}>
      {[
        "基本構文",
        "動詞の構文と受動態",
        "助動詞",
        "不定詞",
        "分詞による修飾",
        "動名詞と不定詞",
        "関係代名詞",
      ].map((title, i) => (
        <UnitTile
          {...args}
          key={title}
          title={title}
          number={i + 1}
          completed={Math.max(4 - i, 0)}
        />
      ))}
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("button")).toHaveLength(7);
  },
};
