import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { useState } from "react";
import { expect, fn, waitFor } from "storybook/test";
import { Writing, type WritingResult } from "./Writing";

const meta = {
  title: "Learn/Writing",
  component: Writing,
  args: {
    unit: "Unit 1　基本構文",
    progress: { correct: 0, total: 4 },
    prompt: "このグラフは時間と温度の関係を示している。",
    hint: "「〜の関係」は the relationship between A and B を使います。",
    busy: false,
    onClose: fn(),
    onCheck: fn(),
    onNext: fn(),
    nextLabel: "次へ",
  },
} satisfies Meta<typeof Writing>;

export default meta;
type Story = StoryObj<typeof meta>;

const correct = {
  correct: true,
  method: "exact",
  model: "This graph shows the relationship between time and temperature.",
};

export const Question: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole("progressbar", { name: "演習の進捗" })).toHaveAttribute(
      "value",
      "0",
    );
    const phrase = canvas.getByText("the relationship between A and B");
    await expect(phrase).not.toBeVisible();
    await userEvent.click(canvas.getByText("ヒント"));
    await expect(phrase).toBeVisible();
    await expect(phrase).toHaveAttribute("lang", "en");
    await expect(phrase.parentElement).toHaveTextContent(args.hint);
    const submit = canvas.getByRole("button", { name: "答え合わせ" });
    await expect(submit).toBeDisabled();
    const input = canvas.getByRole("textbox", { name: "あなたの解答" });
    const unfocusedBorder = getComputedStyle(input).borderColor;
    await userEvent.tab();
    await expect(input).toHaveFocus();
    const focusedStyle = getComputedStyle(input);
    await expect(focusedStyle.outlineColor).toBe("rgba(0, 0, 0, 0)");
    await expect(focusedStyle.borderColor).not.toBe(unfocusedBorder);
    await userEvent.type(input, "  {Enter}　");
    await expect(submit).toBeDisabled();
    await userEvent.type(input, correct.model);
    await userEvent.click(submit);
    await expect(args.onCheck).toHaveBeenCalledWith(correct.model);
    await userEvent.click(canvas.getByRole("button", { name: "演習を閉じる" }));
    await expect(args.onClose).toHaveBeenCalledOnce();
  },
};

export const CharacterLimit: Story = {
  args: { hint: "" },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.queryByText("ヒント")).not.toBeInTheDocument();
    const input = canvas.getByRole("textbox");
    await userEvent.click(input);
    const answer = "𠮷".repeat(500);
    await userEvent.paste(answer);
    await userEvent.keyboard("b");
    await expect(input).toHaveValue(`${answer}b`);
    await expect(input).toHaveAttribute("aria-invalid", "true");
    await expect(canvas.getByRole("alert")).toHaveTextContent("500文字以内に短くしてください");
    await expect(canvas.getByRole("button", { name: "答え合わせ" })).toBeDisabled();
    await userEvent.keyboard("{Backspace}");
    await expect(canvas.queryByRole("alert")).not.toBeInTheDocument();
    await expect(input).not.toHaveAttribute("aria-invalid");
    await expect(input).toHaveValue(answer);
    await expect(canvas.getByText("500 / 500 文字")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "答え合わせ" }));
    await expect(args.onCheck).toHaveBeenCalledWith(answer);
  },
};

export const Checking: Story = {
  args: { busy: true },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole("textbox")).toHaveAttribute("readonly");
    const button = canvas.getByRole("button", { name: "採点中…" });
    await expect(button).toBeDisabled();
    await userEvent.click(button);
    await expect(args.onCheck).not.toHaveBeenCalled();
  },
};

export const Correct: Story = {
  args: {
    progress: { correct: 1, total: 4 },
    result: { ...correct, method: "alternative" },
    submittedAnswer: "This graph relates temperature to time.",
    vocabulary: [{ term: "relationship", meaning: "関係" }],
  },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByText("正解！")).toBeVisible();
    await expect(canvas.getByText(correct.model)).toBeVisible();
    await expect(canvas.queryByText("別解")).not.toBeInTheDocument();
    await expect(canvas.queryByText("解説")).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "次へ" }));
    await expect(args.onNext).toHaveBeenCalledOnce();
  },
};

export const Incorrect: Story = {
  args: {
    progress: { correct: 1, total: 4 },
    prompt: "予備のポンプは故障しているようだ。",
    submittedAnswer: "It looks like the spare pomp out of order.",
    vocabulary: [{ term: "out of order", meaning: "故障している" }],
    result: {
      correct: false,
      method: "ai",
      model: "It looks like the spare pump is out of order.",
    },
  },
  play: async ({ canvas, canvasElement, userEvent, args }) => {
    await expect(canvas.getByText("不正解")).toBeVisible();
    await expect(canvas.getByText("AI判定")).toBeVisible();
    await expect(canvas.getByText("pump")).toBeVisible();
    await expect(canvasElement.querySelector(".writing-example")).toHaveTextContent(
      args.result?.model ?? "",
    );
    await expect(canvas.getAllByRole("mark").map((mark) => mark.textContent)).toEqual([
      "pump",
      "is",
    ]);
    await expect(canvas.getByText("pump")).toHaveStyle({ textDecorationStyle: "dotted" });
    await expect(canvas.queryByRole("button", { name: "out of order" })).not.toBeInTheDocument();
    await expect(canvas.queryByText("解説")).not.toBeInTheDocument();
    await expect(canvas.queryByText("別解")).not.toBeInTheDocument();
    await expect(canvas.queryByText("正解するまで解き直します。")).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "次へ" }));
    await expect(args.onNext).toHaveBeenCalledOnce();
  },
};

export const Retry: Story = {
  render: function RetryWriting(args) {
    const [error, setError] = useState<string>();
    const [result, setResult] = useState<WritingResult>();
    return (
      <Writing
        {...args}
        error={error}
        result={result}
        onCheck={(value) => {
          args.onCheck(value);
          if (error) setResult(correct);
          else setError("採点できませんでした。もう一度送信してください。");
        }}
      />
    );
  },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByRole("textbox"), correct.model);
    await userEvent.click(canvas.getByRole("button", { name: "答え合わせ" }));
    await expect(canvas.getByRole("alert")).toBeVisible();
    await expect(canvas.getByRole("textbox")).toHaveValue(correct.model);
    await userEvent.click(canvas.getByRole("button", { name: "もう一度送信" }));
    await expect(args.onCheck).toHaveBeenCalledTimes(2);
    await expect(canvas.getByText("正解！")).toBeVisible();
    await expect(canvas.queryByRole("alert")).not.toBeInTheDocument();
  },
};

export const GrammarChoice: Story = {
  args: {
    format: "grammar",
    unit: "Unit 8　期末対策｜構文・文法",
    prompt: "主節の動詞を選んでください。",
    passage: "The motor that drives the conveyor consumes little power.",
    options: ["drives", "consumes", "conveyor", "power"],
  },
  play: async ({ canvas, userEvent, args }) => {
    const submit = canvas.getByRole("button", { name: "答え合わせ" });
    await expect(submit).toBeDisabled();
    await userEvent.click(canvas.getByRole("radio", { name: "drives" }));
    await userEvent.keyboard("{ArrowDown}");
    await expect(canvas.getByRole("radio", { name: "consumes" })).toBeChecked();
    await userEvent.click(submit);
    await expect(args.onCheck).toHaveBeenCalledWith("consumes");
  },
};

export const MixedLanguage: Story = {
  args: {
    format: "grammar",
    prompt: "attached to the frame が修飾する語を選んでください。",
    hint: "「〜のようだ」には It looks like ... が使えます。",
    vocabulary: [{ term: "frame", meaning: "枠、フレーム" }],
    options: ["frame", "cable", "supports", "bracket"],
  },
  play: async ({ canvas, userEvent }) => {
    const frame = canvas.getByRole("button", { name: "frame" });
    const phrase = canvas.getByText("attached to the").closest("[lang]");
    await expect(phrase).toHaveAttribute("lang", "en");
    await expect(phrase).toContainElement(frame);
    await expect(phrase).not.toHaveTextContent("が修飾する語");
    await expect(frame).toHaveAccessibleDescription("枠、フレーム");
    await userEvent.click(canvas.getByText("ヒント"));
    await expect(canvas.getByText("It looks like ...")).toHaveAttribute("lang", "en");
  },
};

export const VocabularyExplanation: Story = {
  args: {
    format: "choice",
    unit: "Unit 3　助動詞",
    prompt: "「prohibit」の日本語の意味を選んでください。",
    passage: "安全規則の表現",
    vocabulary: [{ term: "prohibit", meaning: "禁止する" }],
    options: ["禁止する", "許可する"],
    submittedAnswer: "禁止する",
    result: {
      correct: true,
      method: "exact",
      model: "禁止する",
      explanation: "be prohibited は「禁止されている」という受け身の表現です。",
    },
  },
  play: async ({ canvas, args }) => {
    const phrase = canvas.getByText("be prohibited");
    await expect(phrase).toHaveAttribute("lang", "en");
    await expect(phrase.parentElement).toHaveTextContent(args.result?.explanation ?? "");
    await expect(phrase.parentElement).not.toHaveAttribute("lang", "en");
  },
};

export const Translation: Story = {
  args: {
    format: "translation",
    unit: "Unit 11　期末対策｜技術英文の読解・和訳",
    prompt: "英文を日本語に訳してください。",
    passage: "The circuit board is protected by a plastic cover.",
    hint: "is protected by は「〜で保護されている」を表します。",
  },
  play: async ({ canvas, userEvent, args }) => {
    const answer = "基板はプラスチック製のカバーで保護されている。";
    const field = canvas.getByRole("textbox", { name: "あなたの解答" });
    await expect(field).toHaveAttribute("placeholder", "ここに和訳を入力");
    await expect(canvas.getByText(args.passage ?? "")).toHaveAttribute("lang", "en");
    await userEvent.click(field);
    await userEvent.paste(answer);
    await userEvent.click(canvas.getByRole("button", { name: "答え合わせ" }));
    await expect(args.onCheck).toHaveBeenCalledWith(answer);
  },
};

export const GlossedPassage: Story = {
  args: {
    format: "reading",
    prompt: "英文の内容に合うものを選んでください。",
    passage: "The fan switches off when the chamber cools.",
    options: ["ファンが停止する。", "ファンが始動する。"],
    vocabulary: [
      { term: "switch", meaning: "切り替える" },
      { term: "switch off", meaning: "停止する", forms: ["switches off"] },
      { term: "chamber", meaning: "槽、装置内の空間" },
    ],
  },
  play: async ({ canvas, userEvent, canvasElement }) => {
    const word = canvas.getByRole("button", { name: "switches off" });
    const tooltip = () => canvasElement.ownerDocument.querySelector(".vocabulary-tooltip");
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animationName = reduceMotion ? "none" : "vocabulary-tooltip-enter";

    await userEvent.click(word);
    await expect(word).toHaveAccessibleDescription("停止する");
    const firstTooltip = tooltip();
    await expect(firstTooltip).toHaveTextContent("停止する");
    await expect(firstTooltip).toHaveStyle({ animationName });

    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: "chamber" })).toHaveFocus();
    const nextTooltip = tooltip();
    await expect(nextTooltip).not.toBe(firstTooltip);
    await expect(nextTooltip).toHaveTextContent("槽、装置内の空間");
    await expect(nextTooltip).toHaveStyle({ animationName });

    await userEvent.keyboard("{Escape}");
    await expect(tooltip()).not.toBeInTheDocument();
  },
};

export const ControlEngineering: Story = {
  args: {
    format: "choice",
    unit: "Unit 2　伝達関数と1次系の応答",
    prompt: "時定数 T = 1 s の曲線はどれですか？",
    passage: "同じ定常ゲインをもつ3つの1次系の単位ステップ応答です。",
    figure: {
      src: "/lesson-media/step-first-order.webp",
      alt: "時刻1秒では曲線 A が約0.63、B が約0.28、C が約0.18。",
    },
    options: ["曲線 B", "曲線 A", "曲線 C", "どの曲線も該当する"],
    result: {
      correct: true,
      method: "exact",
      model: "曲線 A",
      explanation: "1次系は時定数 T で最終値の約63%に達します。",
    },
  },
  play: async ({ canvas, args }) => {
    await expect(canvas.getByRole("heading", { name: "選択問題" })).toBeVisible();
    await expect(canvas.getByText(args.prompt)).toBeVisible();
    await expect(canvas.getByRole("img", { name: args.figure?.alt })).toBeVisible();
    await expect(canvas.getByText(args.passage ?? "")).toHaveAttribute("lang", "ja");
    await expect(canvas.getByText(args.result?.explanation ?? "")).toBeVisible();
  },
};

export const PendingOffline: Story = {
  args: { pending: true, submittedAnswer: correct.model, onRetry: fn() },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("解答を端末に保存しました");
    await expect(canvas.getByRole("textbox")).toHaveValue(correct.model);
    await expect(canvas.getByRole("textbox")).toHaveAttribute("readonly");
    await userEvent.click(canvas.getByRole("button", { name: "同期を試す" }));
    await expect(args.onRetry).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole("button", { name: "次へ" }));
    await expect(args.onNext).toHaveBeenCalledOnce();
  },
};

export const ControlDiagram: Story = {
  args: {
    unit: "Unit 2　一次遅れ系のステップ応答",
    format: "choice",
    prompt: "時定数が最も小さい応答を選んでください。",
    figure: {
      src: "/lesson-media/step-first-order.webp",
      alt: "横軸は時間 t、縦軸は出力 y。応答曲線 A、B、C を比較する図。",
    },
    options: ["曲線 A", "曲線 B", "曲線 C"],
  },
  play: async ({ canvas, args, userEvent }) => {
    const picture = canvas.getByRole("img", { name: args.figure?.alt });
    await waitFor(() => expect(picture).toHaveAttribute("data-rendered", "true"));
    const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    await expect(picture).toHaveAttribute("data-theme", dark ? "dark" : "light");
    if (!(picture instanceof HTMLCanvasElement)) throw new Error("Expected the diagram canvas");
    const pixels = picture.getContext("2d")?.getImageData(2, 2, 1, 1).data;
    await expect(Array.from(pixels ?? [])).toEqual(dark ? [23, 44, 59, 255] : [243, 251, 250, 255]);

    await userEvent.click(canvas.getByRole("radio", { name: "曲線 A" }));
    await userEvent.click(canvas.getByRole("button", { name: "答え合わせ" }));
    await expect(args.onCheck).toHaveBeenCalledWith("曲線 A");
  },
};

export const DiagramDescription: Story = {
  args: {
    figure: { src: "unavailable", alt: "横軸は時間 t、縦軸は出力 y。" },
  },
  play: async ({ canvas, args }) => {
    await expect(canvas.getByText(args.figure?.alt ?? "")).toBeVisible();
  },
};

export const MagneticOrbit: Story = {
  args: {
    unit: "Unit 3　荷電粒子の運動とホール効果",
    format: "choice",
    prompt: "正電荷が点 P を通る瞬間、磁気力はどちらを向きますか？",
    passage: "× は紙面の奥に向かう磁場 B を表します。粒子は円の右端で上向きに進みます。",
    hint: "力は速度と直角で、軌道を曲げ続けます。",
    figure: {
      src: "/lesson-media/em-orbit.webp",
      alt: "紙面の奥向きの磁場。円軌道の右端 P で正電荷の速度は上向き。中心 O は P の左側。",
    },
    options: ["上向き", "左向き", "右向き", "下向き"],
  },
  play: async ({ canvas, args, userEvent }) => {
    const figure = canvas.getByRole("img", { name: args.figure?.alt });
    await waitFor(() => expect(figure).toHaveAttribute("data-rendered", "true"));
    const first = canvas.getByRole("radio", { name: "上向き" });
    first.focus();
    await userEvent.keyboard("{ArrowDown}");
    await userEvent.click(canvas.getByRole("button", { name: "答え合わせ" }));
    await expect(args.onCheck).toHaveBeenCalledWith("左向き");
  },
};
