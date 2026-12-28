import { PencilLine, Play } from "lucide-react";
import Image from "next/image";
import waveform from "../assets/control-engineering/waveform.webp";
import { Mascot } from "./Mascot";
import { ScienceSketches } from "./ScienceSketches";
import "./Course.css";

type CourseProps = {
  subject: string;
  unit?: string;
  started: boolean;
  controlEngineering?: boolean;
  onStart?: () => void;
};

export function Course({ subject, unit, started, controlEngineering, onStart }: CourseProps) {
  return (
    <section className="course" data-control={controlEngineering || undefined}>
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
          {controlEngineering ? (
            <Image
              className="course-waveform"
              src={waveform}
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
