"use client";

import { useEffect, useRef, useState } from "react";
import { diagramHeight, diagramRenderer, diagramWidth } from "../lib/diagram-renderer";
import { lessonDiagramId } from "../lib/lesson-diagrams";

type LessonDiagramProps = {
  src: string;
  alt?: string;
  className: string;
};

export function LessonDiagram({ src, alt, className }: LessonDiagramProps) {
  const id = lessonDiagramId(src);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState<string>();
  const fallback = id === undefined || failed === src;

  useEffect(() => {
    const element = canvas.current;
    if (!element || id === undefined) return;
    const context = element.getContext("2d");
    if (!context) {
      setFailed(src);
      return;
    }

    const preference = window.matchMedia("(prefers-color-scheme: dark)");
    let stopped = false;
    let observer: ResizeObserver | undefined;
    let redraw: (() => void) | undefined;

    void diagramRenderer()
      .then((draw) => {
        if (stopped) return;
        redraw = () => {
          if (stopped || !element.clientWidth || !element.clientHeight) return;
          const scale = window.devicePixelRatio;
          const width = Math.round(element.clientWidth * scale);
          const height = Math.round(element.clientHeight * scale);
          const theme = preference.matches ? "dark" : "light";
          if (
            width === element.width &&
            height === element.height &&
            theme === element.dataset.theme &&
            element.dataset.rendered === "true"
          ) {
            return;
          }

          if (element.width !== width) element.width = width;
          if (element.height !== height) element.height = height;
          try {
            if (draw(context, id, theme)) {
              element.dataset.theme = theme;
              element.dataset.rendered = "true";
              return;
            }
          } catch {
            // Keep the exercise usable with its text description.
          }
          setFailed(src);
        };
        observer = new ResizeObserver(redraw);
        observer.observe(element);
        preference.addEventListener("change", redraw);
        redraw();
      })
      .catch(() => {
        if (!stopped) setFailed(src);
      });

    return () => {
      stopped = true;
      observer?.disconnect();
      if (redraw) preference.removeEventListener("change", redraw);
    };
  }, [id, src]);

  if (fallback) return alt ? <p className={className}>{alt}</p> : null;

  return (
    <canvas
      key={src}
      ref={canvas}
      className={className}
      width={diagramWidth}
      height={diagramHeight}
      role={alt ? "img" : undefined}
      aria-label={alt}
      aria-hidden={alt ? undefined : true}
    />
  );
}
