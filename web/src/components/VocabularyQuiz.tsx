"use client";

import { ArrowRight, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { VocabularyTerm } from "../lib/learn";
import "./Vocabulary.css";
import "./Writing.css";

function shuffled<T>(items: T[]): T[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function buildQuestions(terms: VocabularyTerm[]) {
  const meanings = [...new Set(terms.map(({ meaning }) => meaning))];
  return terms.map(({ term, meaning }) => {
    const distractors = shuffled(meanings.filter((candidate) => candidate !== meaning)).slice(0, 2);
    return { term, meaning, choices: shuffled([meaning, ...distractors]) };
  });
}

export function VocabularyQuiz({
  unit,
  terms,
  onClose,
  onStart,
}: {
  unit: string;
  terms: VocabularyTerm[];
  onClose: () => void;
  onStart: () => void;
}) {
  const [questions, setQuestions] = useState(() => buildQuestions(terms));
  const [answers, setAnswers] = useState<string[]>([]);
  const termHeading = useRef<HTMLHeadingElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const index = answers.length;
  const question = questions[index];

  useEffect(() => {
    (question ? termHeading : reviewHeading).current?.focus();
  }, [question]);

  const missed = question
    ? []
    : questions.filter(({ meaning }, index) => answers[index] !== meaning);

  function review() {
    setQuestions(missed.map((question) => ({ ...question, choices: shuffled(question.choices) })));
    setAnswers([]);
  }

  return (
    <div className="writing vocabulary-quiz">
      <div className="writing-progress">
        <button type="button" onClick={onClose} aria-label="演習を閉じる">
          <X aria-hidden />
        </button>
        {question && (
          <>
            <progress aria-label="現在の単語" value={index + 1} max={questions.length} />
            <span>
              {index + 1} / {questions.length}
            </span>
          </>
        )}
      </div>
      <p className="writing-unit">{unit}</p>
      <h1>単語を確認</h1>
      {question ? (
        <section key={question.term} className="vocabulary-question" aria-label="単語ミニ問題">
          <h2 ref={termHeading} tabIndex={-1} lang="en">
            {question.term}
          </h2>
          <fieldset className="vocabulary-choices">
            <legend>日本語の意味を選んでください</legend>
            {question.choices.map((choice) => (
              <button
                key={choice}
                type="button"
                onClick={() =>
                  setAnswers((current) =>
                    current.length === index ? [...current, choice] : current,
                  )
                }
              >
                {choice}
              </button>
            ))}
          </fieldset>
        </section>
      ) : (
        <section className="vocabulary-summary">
          <h2 ref={reviewHeading} tabIndex={-1}>
            {missed.length > 0 ? "間違えた単語の訳" : `全${terms.length}問正解`}
          </h2>
          {missed.length > 0 && (
            <>
              <p>
                {questions.length}問中 {questions.length - missed.length}問正解
              </p>
              <dl className="vocabulary-list">
                {missed.map(({ term, meaning }) => (
                  <div key={term}>
                    <dt lang="en">{term}</dt>
                    <dd>{meaning}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          <button
            type="button"
            className="writing-submit"
            onClick={missed.length > 0 ? review : onStart}
          >
            {missed.length > 0 ? "間違えた単語を復習する" : "問題へ進む"}
            <ArrowRight aria-hidden />
          </button>
        </section>
      )}
    </div>
  );
}
