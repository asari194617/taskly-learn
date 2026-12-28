"use client";
import Link from "next/link";
import { Mascot } from "../../../components/Mascot";
import { learnPaths } from "../../../lib/learn-routes";
import { usePractice } from "./PracticeSession";

export function ResultPage() {
  const { completedTotal, completedWithDeferred } = usePractice();
  return (
    <main className="center learn-enter">
      <Mascot mood="happy" />
      <h1>学習結果</h1>
      {completedWithDeferred ? (
        <p>
          接続でき次第、保留中の解答を採点します。結果は学習記録で、間違えた問題は復習で確認できます。
        </p>
      ) : completedTotal ? (
        <strong>全{completedTotal}問正解</strong>
      ) : (
        <p>表示できる学習結果がありません。解答数や正答率は学習記録で確認できます。</p>
      )}
      <Link
        href={completedTotal && !completedWithDeferred ? learnPaths.study : learnPaths.records}
        replace
        className="action"
      >
        {completedTotal && !completedWithDeferred ? "学習に戻る" : "学習記録を見る"}
      </Link>
    </main>
  );
}
