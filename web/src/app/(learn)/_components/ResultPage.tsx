"use client";
import Link from "next/link";
import { learnPaths } from "../../../lib/learn-routes";
import { Mascot } from "../../../components/Mascot";
import { usePractice } from "./PracticeSession";

export function ResultPage() {
  const { completedTotal } = usePractice();
  return (
    <main className="center learn-enter">
      <Mascot mood="happy" />
      <h1>学習結果</h1>
      {completedTotal ? (
        <strong>全{completedTotal}問正解</strong>
      ) : (
        <p>表示できる学習結果がありません。解答数や正答率は学習記録で確認できます。</p>
      )}
      <Link
        href={completedTotal ? learnPaths.study : learnPaths.records}
        replace
        className="action"
      >
        {completedTotal ? "学習に戻る" : "学習記録を見る"}
      </Link>
    </main>
  );
}
