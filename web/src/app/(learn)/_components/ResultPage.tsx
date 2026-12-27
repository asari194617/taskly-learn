"use client";
import { RotateCcw } from "lucide-react";
import Link from "next/link";
import { learnPaths } from "../../../lib/learn-routes";
import { Mascot } from "../../../components/Mascot";
import { usePractice } from "./PracticeSession";

export function ResultPage() {
  const { summary, retry } = usePractice();
  return (
    <main className="center learn-enter">
      <Mascot mood="happy" />
      <h1>学習結果</h1>
      {summary ? (
        <strong>
          {summary.total}問中 {summary.total - summary.missed.length}問正解
        </strong>
      ) : (
        <p>表示できる学習結果がありません。解答数や正答率は学習記録で確認できます。</p>
      )}
      {summary && summary.missed.length > 0 && (
        <button type="button" className="action" onClick={retry}>
          <RotateCcw size={19} aria-hidden="true" />
          間違えた問題を解き直す
        </button>
      )}
      <Link
        href={summary ? learnPaths.study : learnPaths.records}
        replace
        className={summary && summary.missed.length > 0 ? "back" : "action"}
      >
        {summary ? "学習に戻る" : "学習記録を見る"}
      </Link>
    </main>
  );
}
