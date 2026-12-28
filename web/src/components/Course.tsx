import { PencilLine, Play } from "lucide-react";
import Image from "next/image";
import type { SubjectAppearance } from "../lib/learn";
import { Mascot } from "./Mascot";
import { ScienceSketches } from "./ScienceSketches";
import "./Course.css";

type CourseProps = Pick<SubjectAppearance, "theme" | "artwork"> & {
  subject: string;
  unit?: string;
  started: boolean;
  onStart?: () => void;
};

export function Course({ subject, unit, started, theme, artwork, onStart }: CourseProps) {
  return (
    <section className="course" data-theme={theme} data-artwork={artwork ? true : undefined}>
      <div className="course-layout">
        <div className="course-headings">
          <span className="course-badge">
            <PencilLine size={17} strokeWidth={2.6} aria-hidden="true" />
            演習
          </span>
          <h1>{subject}</h1>
          {unit && <h2>{unit}</h2>}
        </div>
        <div className="course-art" aria-hidden="true">
          {artwork ? (
            <Image
              className="course-artwork"
              src={artwork}
              alt=""
              width={620}
              height={320}
              unoptimized
            />
          ) : (
            <ScienceSketches />
          )}
          <Mascot className="course-mascot" />
        </div>
        {onStart && (
          <button type="button" className="action" onClick={onStart}>
            <Play aria-hidden="true" size={19} fill="currentColor" />
            {started ? "つづきから" : "学習をはじめる"}
          </button>
        )}
      </div>
    </section>
  );
}
