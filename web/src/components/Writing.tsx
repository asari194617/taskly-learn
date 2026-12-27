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
import { useEffect, useId, useRef, useState } from "react";
import type { ExerciseFormat } from "../lib/learn";
import { Mascot } from "./Mascot";
import "./Writing.css";

export type WritingResult = {
  correct: boolean;
  method: string;
  model: string;
  alternatives: string[];
  explanation: string;
};

type WritingProps = {
  unit: string;
  index: number;
  total: number;
  prompt: string;
  hint: string;
  format?: ExerciseFormat;
  passage?: string;
  options?: string[];
  busy: boolean;
  error?: string;
  result?: WritingResult;
  onClose: () => void;
  onCheck: (answer: string) => void;
  onNext: () => void;
};

const limit = 500;

const headings: Record<ExerciseFormat, string> = {
  writing: "英語で書いてみよう",
  grammar: "構文・文法",
  rewrite: "日本語を英語に書き換え",
  composition: "短い技術英文を作成",
  reading: "技術英文の読解",
  translation: "技術英文の和訳",
};

function Feedback({
  result,
  language,
  choice,
}: {
  result: WritingResult;
  language: string;
  choice: boolean;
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
          {result.model}
        </dd>
        {result.correct && result.alternatives.length > 0 && (
          <>
            <dt>別解</dt>
            {result.alternatives.map((alternative) => (
              <dd className="writing-example" lang={language} key={alternative}>
                {alternative}
              </dd>
            ))}
          </>
        )}
        {(result.correct || choice) && (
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
  options,
  busy,
  error,
  result,
  onClose,
  onCheck,
  onNext,
}: WritingProps) {
  const [answer, setAnswer] = useState("");
  const id = useId();
  const choice = options !== undefined;
  const language = format === "translation" || format === "reading" ? "ja" : "en";
  const description = passage ? `${id}-question ${id}-passage` : `${id}-question`;
  const canSubmit =
    !busy &&
    (choice ? options.includes(answer) : answer.trim().length > 0 && answer.length <= limit);
  const mood = result ? (result.correct ? "happy" : "think") : "study";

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
      <h1>{headings[format]}</h1>
      <div className="writing-question">
        <Mascot mood={mood} className="writing-mascot" />
        <p id={`${id}-question`}>{prompt}</p>
      </div>
      {passage && (
        <p className="writing-passage" id={`${id}-passage`} lang="en">
          {passage}
        </p>
      )}

      {result ? (
        <>
          {answer && (
            <div className="writing-attempt">
              あなたの解答
              <p lang={language}>{answer}</p>
            </div>
          )}
          <Feedback result={result} language={language} choice={choice} />
          <button type="button" className="writing-submit" onClick={onNext}>
            {index + 1 === total ? "結果を見る" : "次へ"}
            <ArrowRight aria-hidden />
          </button>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (canSubmit) onCheck(answer.trim());
          }}
        >
          {hint && (
            <details>
              <summary>
                <Lightbulb size={19} aria-hidden />
                ヒント
                <ChevronDown size={18} aria-hidden />
              </summary>
              <p>{hint}</p>
            </details>
          )}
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
          <button className="writing-submit" type="submit" disabled={!canSubmit} aria-live="polite">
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
      )}
    </div>
  );
}
