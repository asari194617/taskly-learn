import { PencilLine, Play } from "lucide-react";
import { Mascot } from "./Mascot";
import "./Course.css";

type CourseProps = {
  subject: string;
  unit: string;
  started: boolean;
  onStart: () => void;
};

function ScienceSketches() {
  return (
    <svg
      className="course-sketches"
      viewBox="0 0 460 250"
      fill="none"
      strokeWidth="3.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <g stroke="#63c8c1" transform="translate(48 59) rotate(-19)">
        <ellipse rx="32" ry="11" />
        <ellipse rx="32" ry="11" transform="rotate(60)" />
        <ellipse rx="32" ry="11" transform="rotate(120)" />
        <circle r="5" fill="#63c8c1" />
        <circle cx="25" cy="-7" r="3.5" fill="#dcf8f5" />
      </g>
      <g stroke="#62c6bd" transform="translate(387 44) rotate(19)">
        <path d="M-13 0h25M-8 1v15l-18 31q-4 8 5 8h42q9 0 5-8L8 16V1" />
        <path d="M-16 32q7-4 15 0t17 0M9 18H3M13 25H8" />
        <circle cx="-2" cy="-10" r="3" />
        <circle cx="6" cy="-23" r="4.5" />
        <path d="M-10 45h.5M2 40h.5" strokeWidth="5" />
      </g>
      <path d="m18 170 16-17 20 7 6 24-16 13-20-6-6-21Zm16-17-4-15m30 46 16 6" stroke="#88dad0" />
      <path d="M398 198h22m-11-11v22M101 214h-14m7-7v14" stroke="#65cfc7" strokeWidth="5" />
      <path
        d="M94 106q2 12 11 13-9 1-11 13-2-12-11-13 9-1 11-13ZM424 121q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9Z"
        stroke="#ffcc32"
        fill="#ffcc32"
        strokeWidth="2.5"
      />
    </svg>
  );
}

export function Course({ subject, unit, started, onStart }: CourseProps) {
  return (
    <section className="course">
      <div className="course-layout">
        <div className="course-headings">
          <span className="course-badge">
            <PencilLine size={17} strokeWidth={2.6} aria-hidden="true" />
            <span lang="en">Writing</span> 英作文
          </span>
          <h1>{subject}</h1>
          <h2>{unit}</h2>
        </div>
        <div className="course-art" aria-hidden="true">
          <ScienceSketches />
          <Mascot className="course-mascot" />
        </div>
        <button type="button" className="action" onClick={onStart}>
          <Play aria-hidden="true" size={19} fill="currentColor" />
          {started ? "つづきから" : "学習をはじめる"}
        </button>
      </div>
    </section>
  );
}
