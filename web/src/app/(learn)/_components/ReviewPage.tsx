"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { wrong } from "../../../lib/learn";
import { learnPaths, reviewPracticeHref } from "../../../lib/learn-routes";
import { Mascot } from "../../../components/Mascot";
import { useLearn } from "./LearnSession";

export function ReviewPage() {
  const { data, subject } = useLearn();
  const router = useRouter();
  const count = subject.units
    .flatMap((unit) => unit.questions)
    .filter((q) => wrong(data.progress, q)).length;
  return (
    <section className="center learn-enter">
      <Mascot mood={count ? "study" : "happy"} />
      <h1>復習</h1>
      {count ? (
        <>
          <strong>前回間違えた問題　{count}問</strong>
          <p>すべて正解するまで、間違えた問題を解き直します。</p>
          <button
            className="action"
            type="button"
            onClick={() => router.push(reviewPracticeHref(subject.id))}
          >
            復習をはじめる
          </button>
        </>
      ) : (
        <>
          <p>復習する問題はありません。</p>
          <Link href={learnPaths.study} className="action">
            学習に戻る
          </Link>
        </>
      )}
    </section>
  );
}
