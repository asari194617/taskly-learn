import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, fn, within } from "storybook/test";
import { VocabularyQuiz } from "./VocabularyQuiz";

const meta = {
  title: "Learn/VocabularyQuiz",
  component: VocabularyQuiz,
  args: {
    unit: "Unit 11　期末対策｜技術英文の読解・和訳",
    total: 5,
    terms: [
      { term: "chamber", meaning: "槽、装置内の空間" },
      { term: "switch off", meaning: "電源が切れる、停止する" },
      { term: "below", meaning: "〜未満に、〜を下回って" },
    ],
    onStart: fn(),
    onClose: fn(),
  },
} satisfies Meta<typeof VocabularyQuiz>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MissedWords: Story = {
  play: async ({ canvas, userEvent, args }) => {
    const vocabulary = within(canvas.getByRole("group", { name: "日本語の意味を選んでください" }));
    const progress = canvas.getByRole("progressbar", { name: "演習の進捗" });
    await expect(progress).toHaveAttribute("value", "0");
    await expect(progress).toHaveAttribute("max", "5");
    await expect(canvas.getByRole("heading", { name: "chamber" })).toHaveFocus();
    await expect(vocabulary.getAllByRole("button")).toHaveLength(3);
    await expect(canvas.queryByRole("button", { name: /問題へ進む/ })).not.toBeInTheDocument();

    const wrong = vocabulary.getByRole("button", { name: "電源が切れる、停止する" });
    await userEvent.click(wrong);
    await expect(canvas.getByRole("heading", { name: "switch off" })).toHaveFocus();
    await expect(progress).toHaveAttribute("value", "0");
    await userEvent.click(canvas.getByRole("button", { name: "電源が切れる、停止する" }));
    await userEvent.click(canvas.getByRole("button", { name: "〜未満に、〜を下回って" }));

    await expect(canvas.getByRole("heading", { name: "間違えた単語の訳" })).toHaveFocus();
    await expect(progress).toHaveAttribute("value", "2");
    await expect(canvas.getByText("3問中 2問正解")).toBeVisible();
    await expect(canvas.getByText("chamber")).toHaveAttribute("lang", "en");
    await expect(canvas.getByText("槽、装置内の空間")).toBeVisible();
    await expect(canvas.queryByText("switch off")).not.toBeInTheDocument();
    await expect(args.onStart).not.toHaveBeenCalled();
    const review = () => canvas.getByRole("button", { name: "間違えた単語を復習する" });
    await userEvent.click(review());
    await expect(canvas.getByRole("heading", { name: "chamber" })).toHaveFocus();
    await expect(progress).toHaveAttribute("max", "5");
    await expect(progress).toHaveAttribute("value", "2");
    await userEvent.click(canvas.getByRole("button", { name: "電源が切れる、停止する" }));
    await expect(canvas.queryByRole("button", { name: "問題へ進む" })).not.toBeInTheDocument();
    await expect(args.onStart).not.toHaveBeenCalled();
    await userEvent.click(review());
    await userEvent.click(canvas.getByRole("button", { name: "槽、装置内の空間" }));
    await expect(canvas.getByRole("heading", { name: "単語の確認が完了しました" })).toHaveFocus();
    await expect(progress).toHaveAttribute("value", "3");
    await userEvent.click(canvas.getByRole("button", { name: "問題へ進む" }));
    await expect(args.onStart).toHaveBeenCalledOnce();
  },
};

export const AllCorrect: Story = {
  args: {
    terms: [
      { term: "chamber", meaning: "槽、装置内の空間" },
      { term: "tank", meaning: "槽、装置内の空間" },
    ],
  },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getAllByRole("button", { name: "槽、装置内の空間" })).toHaveLength(1);
    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: "槽、装置内の空間" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByRole("heading", { name: "tank" })).toHaveFocus();
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByRole("heading", { name: "単語の確認が完了しました" })).toHaveFocus();
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await expect(args.onStart).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "演習を閉じる" }));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};
