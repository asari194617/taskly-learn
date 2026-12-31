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
} from "lucide-react";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import {
  answerLength,
  answerLimit,
  type ExerciseFormat,
  type Question,
  type VocabularyTerm,
} from "../lib/learn";
import { modelAnswerDifferences } from "../lib/modelAnswer";
import { LessonDiagram } from "./LessonDiagram";
import { Mascot } from "./Mascot";
import { PracticeProgress } from "./PracticeProgress";
import { VocabularyText } from "./VocabularyText";
import "./Writing.css";

export type WritingResult = {
  correct: boolean;
  method: string;
  model: string;
  explanation?: string;
};

type WritingProps = {
  unit: string;
  progress: { correct: number; total: number };
  prompt: string;
  hint: string;
  format?: ExerciseFormat | "choice";
  passage?: string;
  figure?: Question["figure"];
  options?: string[];
  vocabulary?: VocabularyTerm[];
  focusHeading?: boolean;
  busy: boolean;
  error?: string;
  result?: WritingResult;
  submittedAnswer?: string;
  pending?: boolean;
  onRetry?: () => void;
  onClose: () => void;
  onCheck: (answer: string) => void;
  onNext: () => void;
  nextLabel: string;
};

// Native maxlength counts UTF-16 units. Trim only the excess before the caret
// so pasting in the middle of an answer keeps the existing text after it.
function limitInput(field: HTMLTextAreaElement) {
  const { value, selectionEnd } = field;
  // Each code point takes at most two UTF-16 units. Bound work on large pastes.
  const characters = Array.from(value.slice(0, answerLimit * 2 + 1));
  if (characters.length <= answerLimit) return value;
  const suffix = value.slice(selectionEnd);
  const available = answerLimit - answerLength(suffix);
  if (available < 0) return characters.slice(0, answerLimit).join("");
  const prefix = characters.slice(0, available).join("");
  field.setRangeText("", prefix.length, selectionEnd, "end");
  return field.value;
}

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
  comparisonAnswer,
  showExplanation,
}: {
  result: WritingResult;
  language: string;
  comparisonAnswer?: string;
  showExplanation: boolean;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  const { model } = result;
  const differences =
    !result.correct && comparisonAnswer ? modelAnswerDifferences(model, comparisonAnswer) : [];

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
          {differences.map(({ start, end }, index) => (
            <Fragment key={start}>
              {model.slice(differences[index - 1]?.end ?? 0, start)}
              <mark className="writing-correction">{model.slice(start, end)}</mark>
            </Fragment>
          ))}
          {model.slice(differences.at(-1)?.end ?? 0)}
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
  progress,
  prompt,
  hint,
  format = "writing",
  passage,
  figure,
  options,
  vocabulary = [],
  focusHeading = false,
  busy,
  submittedAnswer,
  pending = false,
  onRetry,
  error,
  result,
  onClose,
  onCheck,
  onNext,
  nextLabel,
}: WritingProps) {
  const [draft, setAnswer] = useState<string>();
  const answer =
    pending || result ? (submittedAnswer ?? draft ?? "") : (draft ?? submittedAnswer ?? "");
  const [composing, setComposing] = useState(false);
  const exercise = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const choice = options !== undefined;
  const editable = !choice && !result;
  const language =
    format === "translation" || format === "reading" || format === "choice" ? "ja" : "en";
  const description = passage ? `${id}-question ${id}-passage` : `${id}-question`;
  const length = answerLength(answer);
  const canSubmit =
    !busy &&
    !pending &&
    !composing &&
    (choice ? options.includes(answer) : answer.trim().length > 0 && length <= answerLimit);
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

  function instructionText(text: string) {
    // General science questions use Latin letters for quantities and units.
    if (format === "choice" && !vocabulary.length) return text;

    // The catalog stores plain text. Group each phrase before adding glossary buttons
    // so even words outside the glossary inherit the English pronunciation.
    const phrases = text.matchAll(/[A-Za-z]+(?:[ '’-][A-Za-z]+)*(?: \.\.\.)?/g);
    let start = 0;
    const parts = Array.from(phrases, ({ 0: phrase, index }) => {
      const before = text.slice(start, index);
      start = index + phrase.length;
      return (
        <Fragment key={index}>
          {before}
          <span lang="en">
            <VocabularyText text={phrase} terms={vocabulary} />
          </span>
        </Fragment>
      );
    });
    return (
      <>
        {parts}
        {text.slice(start)}
      </>
    );
  }

  const question = (
    <>
      <div className="writing-question">
        <Mascot mood={mood} className="writing-mascot" />
        <p id={`${id}-question`}>{instructionText(prompt)}</p>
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
      {figure && <LessonDiagram className="writing-figure" {...figure} />}
    </>
  );

  return (
    <div className="writing">
      <PracticeProgress {...progress} onClose={onClose} />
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
            comparisonAnswer={!choice && language === "en" ? answer : undefined}
            showExplanation={format === "choice"}
          />
          <button type="button" className="writing-submit" onClick={onNext}>
            {nextLabel}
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
                  <p>{instructionText(hint)}</p>
                </details>
              )}
            </div>
            {choice ? (
              <fieldset
                className="writing-choices"
                aria-describedby={description}
                disabled={busy || pending}
              >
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
                    {length} / {answerLimit} 文字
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
                  onKeyDown={(event) => {
                    if (
                      event.key !== "Enter" ||
                      !event.shiftKey ||
                      event.altKey ||
                      event.ctrlKey ||
                      event.metaKey
                    ) {
                      return;
                    }
                    // Safari can report the IME confirmation key with isComposing already false.
                    if (composing || event.nativeEvent.isComposing || event.keyCode === 229) return;

                    event.preventDefault();
                    if (canSubmit && !event.repeat) event.currentTarget.form?.requestSubmit();
                  }}
                  onCompositionStart={() => setComposing(true)}
                  onCompositionEnd={({ currentTarget }) => {
                    setComposing(false);
                    setAnswer(limitInput(currentTarget));
                  }}
                  onChange={({ currentTarget }) =>
                    setAnswer(composing ? currentTarget.value : limitInput(currentTarget))
                  }
                  rows={4}
                  readOnly={busy || pending}
                />
              </>
            )}
            {error && !busy && (
              <p role="alert">
                <CircleAlert size={20} aria-hidden />
                {error}
              </p>
            )}
            {pending && (
              <div className="writing-pending">
                <p role="status">解答を端末に保存しました。採点を待つ間も学習を続けられます。</p>
                {onRetry && (
                  <button className="writing-retry" type="button" onClick={onRetry}>
                    <RotateCcw size={18} aria-hidden />
                    同期を試す
                  </button>
                )}
              </div>
            )}
            <button
              className="writing-submit"
              type={pending ? "button" : "submit"}
              onClick={
                pending
                  ? (event) => {
                      event.preventDefault();
                      onNext();
                    }
                  : undefined
              }
              disabled={!pending && !canSubmit}
              aria-live="polite"
            >
              {busy ? (
                <>
                  <LoaderCircle className="writing-loader" aria-hidden />
                  採点中…
                </>
              ) : pending ? (
                <>
                  {nextLabel}
                  <ArrowRight aria-hidden />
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
