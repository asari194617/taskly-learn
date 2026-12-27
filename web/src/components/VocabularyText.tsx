"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { VocabularyTerm } from "../lib/learn";
import "./Vocabulary.css";

export function VocabularyText({ text, terms }: { text: string; terms: VocabularyTerm[] }) {
  const id = useId();
  const tooltip = useRef<HTMLSpanElement>(null);
  const [active, setActive] = useState<{
    button: HTMLButtonElement;
    meaning: string;
    id: string;
  }>();

  useEffect(() => {
    if (!active || !tooltip.current) return;
    const bubble = tooltip.current;
    const viewport = window.visualViewport;
    const place = () => {
      const anchor = active.button.getBoundingClientRect();
      const { width, height } = bubble.getBoundingClientRect();
      const left = viewport?.offsetLeft ?? 0;
      const top = viewport?.offsetTop ?? 0;
      const right = left + (viewport?.width ?? window.innerWidth);
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const x = Math.max(
        left + 8,
        Math.min(anchor.left + (anchor.width - width) / 2, right - width - 8),
      );
      const y = anchor.bottom + height + 12 <= bottom ? anchor.bottom + 6 : anchor.top - height - 6;
      bubble.style.left = `${x}px`;
      bubble.style.top = `${Math.max(top + 6, y)}px`;
      bubble.style.visibility = anchor.bottom > top && anchor.top < bottom ? "visible" : "hidden";
    };
    const dismissOutside = (event: PointerEvent) => {
      if (event.target !== active.button && event.target !== bubble) setActive(undefined);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActive(undefined);
    };

    place();
    bubble.dataset.positioned = "";
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissOnEscape);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissOnEscape);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [active]);

  const meanings = new Map(
    terms.flatMap(({ term, meaning, forms = [] }) =>
      [term, ...forms].map((word) => [word.toLowerCase(), meaning] as const),
    ),
  );
  if (!meanings.size) return text;

  const alternatives = [...meanings.keys()]
    .sort((first, second) => second.length - first.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const matches = text.matchAll(new RegExp(`\\b(?:${alternatives.join("|")})\\b`, "gi"));

  let start = 0;
  const parts = Array.from(matches, ({ 0: word, index }) => {
    const before = text.slice(start, index);
    start = index + word.length;
    const meaning = meanings.get(word.toLowerCase());
    const description = `${id}-${index}`;
    const show = (button: HTMLButtonElement) =>
      setActive({ button, meaning: meaning ?? "", id: description });
    return (
      <span key={index}>
        {before}
        <button
          className="vocabulary-term"
          type="button"
          lang="en"
          aria-describedby={description}
          onFocus={(event) => show(event.currentTarget)}
          onClick={(event) => show(event.currentTarget)}
          onBlur={() => setActive(undefined)}
        >
          {word}
        </button>
        <span hidden id={description} lang="ja">
          {meaning}
        </span>
      </span>
    );
  });

  return (
    <>
      {parts}
      {text.slice(start)}
      {active &&
        createPortal(
          <span ref={tooltip} className="vocabulary-tooltip" lang="ja" aria-hidden="true">
            {active.meaning}
          </span>,
          document.body,
          active.id,
        )}
    </>
  );
}
