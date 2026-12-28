import { BookOpenText, PencilLine, RotateCcw } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { Mascot } from "./Mascot";
import "./LearnGuide.css";

const steps = [
  {
    Icon: BookOpenText,
    title: "単元を選ぶ",
    description: "まずは「必修」から。追加問題は「全問」に切り替えて練習できます。",
  },
  {
    Icon: PencilLine,
    title: "解答して答え合わせ",
    description:
      "選択式・英作文・和訳を練習できます。迷ったらヒントを開き、採点後に模範解答を確認しましょう。",
  },
  {
    Icon: RotateCcw,
    title: "間違えた問題を復習",
    description: "間違えた問題は正解するまで解き直します。中断した問題は「復習」から再開できます。",
  },
];

export function LearnGuide({ onDismiss }: { onDismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  useEffect(() => {
    dialog.current?.showModal();
    heading.current?.focus({ preventScroll: true });
  }, []);

  function dismiss() {
    dialog.current?.close();
    onDismiss();
  }

  return (
    <dialog
      ref={dialog}
      className="learn-guide"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <div className="learn-guide-intro">
        <div>
          <h2 ref={heading} id={titleId} tabIndex={-1}>
            Taskly Learn の使い方
          </h2>
          <p>科目と単元を選んで、演習を始めましょう。</p>
        </div>
        <Mascot mood="happy" />
      </div>
      <ol className="learn-guide-steps">
        {steps.map(({ Icon, title, description }) => (
          <li key={title}>
            <Icon aria-hidden="true" size={22} strokeWidth={2.4} />
            <div>
              <h3>{title}</h3>
              <p>{description}</p>
            </div>
          </li>
        ))}
      </ol>
      <div className="learn-guide-footer">
        <button className="action" type="button" onClick={dismiss}>
          学習ページへ
        </button>
      </div>
    </dialog>
  );
}
