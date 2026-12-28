"use client";
import { ListChecks, Target, Trophy } from "lucide-react";
import { dayLabel, stats, today } from "../../../lib/learn";
import { useLearn } from "./LearnSession";

export function RecordsPage() {
  const { data, subject } = useLearn();
  const questions = subject.units.flatMap((unit) => unit.questions);
  const now = today();
  const score = stats(data.progress, questions, now);
  const max = Math.max(1, ...score.week);

  return (
    <section className="records learn-enter">
      <h1>学習記録</h1>
      <div className="totals">
        <div>
          <Target aria-hidden="true" />
          解答数<strong>{score.attempts}問</strong>
        </div>
        <div>
          <Trophy aria-hidden="true" />
          正答率
          <strong>
            {score.attempts ? Math.round((score.correct / score.attempts) * 100) : 0}%
          </strong>
        </div>
        <div>
          <ListChecks aria-hidden="true" />
          習得した問題
          <strong>
            {score.mastered} / {questions.length}問
          </strong>
        </div>
      </div>
      <h2>最近7日間の解答数</h2>
      <div className="week">
        {score.week.map((n, i) => {
          const label = i === 6 ? "今日" : dayLabel(now - 6 + i);
          return (
            <div key={label}>
              <b>{n}問</b>
              <div style={{ height: 6 + (110 * n) / max }} />
              {label}
            </div>
          );
        })}
      </div>
      <p className="privacy">
        学習記録はアカウントに保存されます。採点待ちの解答はこの端末に一時保存されます。
      </p>
    </section>
  );
}
