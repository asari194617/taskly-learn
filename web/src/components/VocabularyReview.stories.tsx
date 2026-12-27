import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn } from "storybook/test";
import { VocabularyReview } from "./VocabularyReview";

const meta = {
  title: "Learn/VocabularyReview",
  component: VocabularyReview,
  args: {
    unit: "Unit 11　期末対策｜技術英文の読解・和訳",
    terms: [
      { term: "chamber", meaning: "槽、装置内の空間" },
      { term: "switch off", meaning: "電源が切れる、停止する" },
      { term: "below", meaning: "〜未満に、〜を下回って" },
    ],
    onStart: fn(),
    onClose: fn(),
  },
} satisfies Meta<typeof VocabularyReview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Preview: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole("heading", { name: "単語を確認" })).toHaveFocus();
    await expect(canvas.getByText("chamber")).toHaveAttribute("lang", "en");
    await expect(canvas.getByText("槽、装置内の空間")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "問題へ進む" }));
    await expect(args.onStart).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "演習を閉じる" }));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};
