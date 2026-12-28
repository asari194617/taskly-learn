"use client";
import Link from "next/link";
import { VocabularyQuiz } from "../../../components/VocabularyQuiz";
import { Writing } from "../../../components/Writing";
import { learnPaths } from "../../../lib/learn-routes";
import { playSoundEffect, prepareSoundEffects } from "../../../lib/sound-effects";
import { usePractice } from "./PracticeSession";

export function PracticePage() {
  const {
    title,
    questions,
    index,
    attempt,
    progress,
    preparation,
    prepared,
    begin,
    busy,
    submittedAnswer,
    pending,
    retry,
    result,
    error,
    returnTo,
    close,
    submit,
    next,
    nextLabel,
  } = usePractice();
  const question = questions[index];
  if (!question) {
    return (
      <main className="center learn-enter">
        <h1>
          {returnTo === learnPaths.review ? "復習する問題はありません" : "単元を開けませんでした"}
        </h1>
        <Link href={returnTo} replace className="action">
          {returnTo === learnPaths.review ? "復習に戻る" : "学習に戻る"}
        </Link>
      </main>
    );
  }

  if (preparation?.length && !prepared && !attempt && index === 0) {
    return (
      <main className="frame learn-enter">
        <VocabularyQuiz
          unit={title}
          terms={preparation}
          exerciseTotal={progress.total}
          onAnswer={(correct) => {
            prepareSoundEffects();
            void playSoundEffect(correct ? "correct" : "incorrect");
          }}
          onClose={close}
          onStart={begin}
        />
      </main>
    );
  }

  return (
    <main className="frame learn-enter">
      <Writing
        key={`${attempt}:${question.id}`}
        unit={title}
        progress={progress}
        prompt={question.prompt}
        hint={question.hint}
        format={question.generalChoice ? "choice" : question.format}
        passage={question.passage}
        figure={question.figure}
        options={question.options}
        vocabulary={question.vocabulary}
        focusHeading={prepared || index > 0 || attempt > 0}
        busy={busy}
        submittedAnswer={submittedAnswer}
        pending={pending}
        onRetry={retry}
        result={result}
        error={error}
        onClose={close}
        onCheck={submit}
        onNext={next}
        nextLabel={nextLabel}
      />
      {!question.options && (
        <p className="privacy">
          別解の判定に AI を使う場合があります。個人情報は入力しないでください。
        </p>
      )}
    </main>
  );
}
