import { X } from "lucide-react";

export function PracticeProgress({
  correct,
  total,
  onClose,
}: {
  correct: number;
  total: number;
  onClose: () => void;
}) {
  return (
    <div className="writing-progress">
      <button type="button" onClick={onClose} aria-label="演習を閉じる">
        <X aria-hidden />
      </button>
      <progress
        aria-label="演習の進捗"
        aria-valuetext={`${total}問中${correct}問正解`}
        value={correct}
        max={total}
      />
      <span>
        正解 {correct} / {total}
      </span>
    </div>
  );
}
