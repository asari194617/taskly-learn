"use client";

import {
  ArrowRight,
  ChevronDown,
  CircleAlert,
  CircleCheckBig,
  CircleX,
  Lightbulb,
  LoaderCircle,
  RotateCcw,
  X,
} from "lucide-react";
import Image, { type ImageProps } from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import type { ExerciseFormat, VocabularyTerm } from "../lib/learn";
import { Mascot } from "./Mascot";
import { VocabularyText } from "./VocabularyText";
import "./Writing.css";

export type WritingResult = {
  correct: boolean;
  method: string;
  model: string;
  explanation?: string;
};

export type ExerciseFigure = { src: ImageProps["src"]; alt: string };

type WritingProps = {
  unit: string;
  index: number;
  total: number;
  prompt: string;
  hint: string;
  format?: ExerciseFormat | "choice";
  passage?: string;
  figure?: ExerciseFigure;
  options?: string[];
  vocabulary?: VocabularyTerm[];
  focusHeading?: boolean;
  busy: boolean;
  error?: string;
  result?: WritingResult;
  onClose: () => void;
  onCheck: (answer: string) => void;
  onNext: () => void;
};

const limit = 500;

const headings: Record<NonNullable<WritingProps["format"]>, string> = {
  writing: "英語で書いてみよう",
  grammar: "構文・文法",
  rewrite: "日本語を英語に書き換え",
  composition: "短い技術英文を作成",
  reading: "技術英文の読解",
  translation: "技術英文の和訳",
  choice: "選択問題",
};

function Feedback({
  result,
  language,
  vocabulary,
  showExplanation,
}: {
  result: WritingResult;
  language: string;
  vocabulary: VocabularyTerm[];
  showExplanation: boolean;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);

  return (
    <section className="writing-feedback" data-correct={result.correct}>
      <h2 ref={title} tabIndex={-1}>
        {result.correct ? <CircleCheckBig aria-hidden /> : <CircleX aria-hidden />}
        {result.correct ? "正解！" : "不正解"}
        {result.method === "ai" && <small>AI判定</small>}
      </h2>
      <dl>
        <dt>模範解答</dt>
        <dd className="writing-example" lang={language}>
          {language === "en" ? (
            <VocabularyText text={result.model} terms={vocabulary} />
          ) : (
            result.model
          )}
        </dd>
        {showExplanation && result.explanation && (
          <>
            <dt>解説</dt>
            <dd>{result.explanation}</dd>
          </>
        )}
      </dl>
    </section>
  );
}

export function Writing({
  unit,
  index,
  total,
  prompt,
  hint,
  format = "writing",
  passage,
  figure,
  options,
  vocabulary = [],
  focusHeading = false,
  busy,
  error,
  result,
  onClose,
  onCheck,
  onNext,
}: WritingProps) {
  const [answer, setAnswer] = useState("");
  const exercise = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const choice = options !== undefined;
  const editable = !choice && !result;
  const language =
    format === "translation" || format === "reading" || format === "choice" ? "ja" : "en";
  const description = passage ? `${id}-question ${id}-passage` : `${id}-question`;
  const canSubmit =
    !busy &&
    (choice ? options.includes(answer) : answer.trim().length > 0 && answer.length <= limit);
  const mood = result ? (result.correct ? "happy" : "think") : "study";

  useEffect(() => {
    if (focusHeading) heading.current?.focus({ preventScroll: true });
  }, [focusHeading]);

  useEffect(() => {
    if (!editable) return;
    const viewport = window.visualViewport;
    const container = exercise.current;
    const field = input.current;
    if (!viewport || !container || !field) return;

    const reset = () => {
      if (container.dataset.keyboard === undefined) return;
      delete container.dataset.keyboard;
      container.style.removeProperty("--writing-flow-height");
      container.style.removeProperty("--writing-viewport-top");
      container.style.removeProperty("--writing-viewport-height");
    };

    const fit = () => {
      // Safari can shrink innerHeight along with the visual viewport when focusing a field.
      const layoutHeight = document.documentElement.clientHeight;
      if (viewport.scale !== 1 || layoutHeight - viewport.height < 100) {
        reset();
        return;
      }
      if (container.dataset.keyboard === undefined) {
        if (document.activeElement !== field) return;
        container.style.setProperty("--writing-flow-height", `${container.offsetHeight}px`);
        container.dataset.keyboard = "";
      }
      container.style.setProperty("--writing-viewport-top", `${viewport.offsetTop}px`);
      container.style.setProperty("--writing-viewport-height", `${viewport.height}px`);
    };

    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    field.addEventListener("focus", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
      field.removeEventListener("focus", fit);
      reset();
    };
  }, [editable]);

  const question = (
    <>
      <div className="writing-question">
        <Mascot mood={mood} className="writing-mascot" />
        <p id={`${id}-question`}>
          <VocabularyText text={prompt} terms={vocabulary} />
        </p>
      </div>
      {passage && (
        <p
          className="writing-passage"
          id={`${id}-passage`}
          lang={format === "choice" ? "ja" : "en"}
        >
          <VocabularyText text={passage} terms={vocabulary} />
        </p>
      )}
      {figure && (
        <Image className="writing-figure" unoptimized width={1080} height={510} {...figure} />
      )}
    </>
  );

  return (
    <div className="writing">
      <div className="writing-progress">
        <button type="button" onClick={onClose} aria-label="演習を閉じる">
          <X aria-hidden />
        </button>
        <progress aria-label="現在の問題" value={index + 1} max={total} />
        <span>
          {index + 1} / {total}
        </span>
      </div>
      <p className="writing-unit">{unit}</p>
      <h1 ref={heading} tabIndex={-1}>
        {headings[format]}
      </h1>

      {result ? (
        <>
          {question}
          {answer && (
            <div className="writing-attempt">
              あなたの解答
              <p lang={language}>{answer}</p>
            </div>
          )}
          <Feedback
            result={result}
            language={language}
            vocabulary={vocabulary}
            showExplanation={format === "choice"}
          />
          <button type="button" className="writing-submit" onClick={onNext}>
            {index + 1 === total ? "結果を見る" : "次へ"}
            <ArrowRight aria-hidden />
          </button>
        </>
      ) : (
        <div ref={exercise} className="writing-exercise">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (canSubmit) onCheck(answer.trim());
            }}
          >
            <div className="writing-context">
              {question}
              {hint && (
                <details>
                  <summary>
                    <Lightbulb size={19} aria-hidden />
                    ヒント
                    <ChevronDown size={18} aria-hidden />
                  </summary>
                  <p>
                    <VocabularyText text={hint} terms={vocabulary} />
                  </p>
                </details>
              )}
            </div>
            {choice ? (
              <fieldset className="writing-choices" aria-describedby={description} disabled={busy}>
                <legend>あなたの解答</legend>
                {options.map((option) => (
                  <label key={option}>
                    <input
                      type="radio"
                      name={id}
                      checked={answer === option}
                      onChange={() => setAnswer(option)}
                      value={option}
                    />
                    <span lang={language}>{option}</span>
                  </label>
                ))}
              </fieldset>
            ) : (
              <>
                <div className="writing-field">
                  <label htmlFor={id}>あなたの解答</label>
                  <span id={`${id}-count`}>
                    {answer.length} / {limit} 文字
                  </span>
                </div>
                <textarea
                  ref={input}
                  id={id}
                  aria-describedby={`${description} ${id}-count`}
                  placeholder={language === "ja" ? "ここに和訳を入力" : "ここに英文を入力"}
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={answer}
                  onChange={(event) => setAnswer(event.target.value)}
                  maxLength={limit}
                  rows={4}
                  readOnly={busy}
                />
              </>
            )}
            {error && !busy && (
              <p role="alert">
                <CircleAlert size={20} aria-hidden />
                {error}
              </p>
            )}
            <button
              className="writing-submit"
              type="submit"
              disabled={!canSubmit}
              aria-live="polite"
            >
              {busy ? (
                <>
                  <LoaderCircle className="writing-loader" aria-hidden />
                  採点中…
                </>
              ) : error ? (
                <>
                  <RotateCcw size={20} aria-hidden />
                  もう一度送信
                </>
              ) : (
                "答え合わせ"
              )}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
