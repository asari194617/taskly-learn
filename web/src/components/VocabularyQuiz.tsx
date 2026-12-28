"use client";

import { ArrowRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { VocabularyTerm } from "../lib/learn";
import { PracticeProgress } from "./PracticeProgress";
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
  exerciseTotal,
  onAnswer,
  onClose,
  onStart,
}: {
  unit: string;
  terms: VocabularyTerm[];
  exerciseTotal: number;
  onAnswer?: (correct: boolean) => void;
  onClose: () => void;
  onStart: () => void;
}) {
  const [questions, setQuestions] = useState(() => buildQuestions(terms));
  const [answers, setAnswers] = useState<string[]>([]);
  const termHeading = useRef<HTMLHeadingElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const index = answers.length;
  const question = questions[index];
  const correctThisRound = answers.filter(
    (answer, index) => answer === questions[index].meaning,
  ).length;
  const correct = terms.length - questions.length + correctThisRound;

  useEffect(() => {
    (question ? termHeading : reviewHeading).current?.focus();
  }, [question]);

  const missed = question
    ? []
    : questions.filter(({ meaning }, index) => answers[index] !== meaning);

  function answer(choice: string) {
    const correct = choice === question?.meaning;
    onAnswer?.(correct);
    if (index === questions.length - 1 && correctThisRound === index && correct) {
      onStart();
      return;
    }
    setAnswers((current) => (current.length === index ? [...current, choice] : current));
  }

  function review() {
    setQuestions(missed.map((question) => ({ ...question, choices: shuffled(question.choices) })));
    setAnswers([]);
  }

  return (
    <div className="writing vocabulary-quiz">
      <PracticeProgress correct={0} total={exerciseTotal} onClose={onClose} />
      <p className="writing-unit">{unit}</p>
      <h1>単語を確認</h1>
      <p className="vocabulary-progress">
        {terms.length}語中 {correct}語正解
      </p>
      {question ? (
        <section key={question.term} className="vocabulary-question" aria-label="単語ミニ問題">
          <h2 ref={termHeading} tabIndex={-1} lang="en">
            {question.term}
          </h2>
          <fieldset className="vocabulary-choices">
            <legend>日本語の意味を選んでください</legend>
            {question.choices.map((choice) => (
              <button key={choice} type="button" onClick={() => answer(choice)}>
                {choice}
              </button>
            ))}
          </fieldset>
        </section>
      ) : (
        <section className="vocabulary-summary">
          <h2 ref={reviewHeading} tabIndex={-1}>
            間違えた単語の訳
          </h2>
          <p>
            {questions.length}問中 {correctThisRound}問正解
          </p>
          <dl className="vocabulary-list">
            {missed.map(({ term, meaning }) => (
              <div key={term}>
                <dt lang="en">{term}</dt>
                <dd>{meaning}</dd>
              </div>
            ))}
          </dl>
          <button type="button" className="writing-submit" onClick={review}>
            間違えた単語を復習する
            <ArrowRight aria-hidden />
          </button>
        </section>
      )}
    </div>
  );
}
