"use client";
import Link from "next/link";
import { VocabularyQuiz } from "../../../components/VocabularyQuiz";
import { Writing } from "../../../components/Writing";
import { controlEngineeringId, controlFigures } from "../../../lib/control-figures";
import { learnPaths } from "../../../lib/learn-routes";
import { usePractice } from "./PracticeSession";

export function PracticePage() {
  const {
    title,
    subjectId,
    questions,
    index,
    attempt,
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
        <VocabularyQuiz unit={title} terms={preparation} onClose={close} onStart={begin} />
      </main>
    );
  }

  return (
    <main className="frame learn-enter">
      <Writing
        key={`${attempt}:${question.id}`}
        unit={title}
        index={index}
        total={questions.length}
        prompt={question.prompt}
        hint={question.hint}
        format={
          subjectId === controlEngineeringId && question.format === "reading"
            ? "choice"
            : question.format
        }
        passage={question.passage}
        figure={controlFigures.get(question.id)}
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
