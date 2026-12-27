"use client";

import { ArrowRight, X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { VocabularyTerm } from "../lib/learn";
import "./Vocabulary.css";
import "./Writing.css";

export function VocabularyReview({
  unit,
  terms,
  onClose,
  onStart,
}: {
  unit: string;
  terms: VocabularyTerm[];
  onClose: () => void;
  onStart: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="writing vocabulary-review">
      <div className="writing-progress">
        <button type="button" onClick={onClose} aria-label="演習を閉じる">
          <X aria-hidden />
        </button>
      </div>
      <p className="writing-unit">{unit}</p>
      <h1 ref={heading} tabIndex={-1}>
        単語を確認
      </h1>
      <p className="vocabulary-instruction">
        問題でも、点線のある英語にフォーカスするかタップすると訳を確認できます。
      </p>
      <dl className="vocabulary-list">
        {terms.map(({ term, meaning }) => (
          <div key={term}>
            <dt lang="en">{term}</dt>
            <dd>{meaning}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className="writing-submit" onClick={onStart}>
        問題へ進む
        <ArrowRight aria-hidden />
      </button>
    </div>
  );
}
