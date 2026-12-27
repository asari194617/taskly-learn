import { ChevronRight, CircleCheck } from "lucide-react";
import type { CSSProperties } from "react";
import "./UnitTile.css";

function Atom() {
  return (
    <>
      <g stroke="#2488d7" strokeWidth="3.5">
        <ellipse cx="32" cy="32" rx="27" ry="10" />
        <ellipse cx="32" cy="32" rx="27" ry="10" transform="rotate(60 32 32)" />
        <ellipse cx="32" cy="32" rx="27" ry="10" transform="rotate(-60 32 32)" />
      </g>
      <circle cx="32" cy="32" r="7.5" fill="#ffac2d" stroke="#e48013" />
      <path d="M28 31q.5-3 4-3" stroke="#ffeb8c" />
      <circle cx="17" cy="13" r="4.5" fill="#5ad8ff" stroke="#1574c6" />
      <circle cx="57" cy="36" r="4" fill="#5ad8ff" stroke="#1574c6" />
      <circle cx="23" cy="55" r="4" fill="#5ad8ff" stroke="#1574c6" />
    </>
  );
}

function Flask() {
  return (
    <>
      <path d="M24 14v9L9 48q-4 9 6 9h34q10 0 6-9L40 23v-9Z" stroke="#178d82" fill="#fff" />
      <path d="M20 36c9-8 17 5 25-1l9 15q2 5-5 5H15q-7 0-4-6Z" fill="#20cba3" />
      <path d="M11 49q4 3 18 2 16 0 19-7l6 7q1 4-5 4H15q-7 0-4-6Z" fill="#08ac91" />
      <path d="M19 46l4-7" stroke="#c5fff5" strokeWidth="4" />
      <path d="M39 23h-6m9 6h-5" stroke="#178d82" />
      <rect x="20" y="9" width="24" height="7" rx="3.5" fill="#97efe3" stroke="#178d82" />
      <circle cx="36" cy="43" r="3.5" fill="#9ef9cb" />
      <circle cx="49" cy="18" r="3.5" fill="#63e2c3" stroke="#189e87" strokeWidth="2" />
      <circle cx="12" cy="25" r="2.5" fill="#18c6a6" />
    </>
  );
}

function Planet() {
  return (
    <g transform="rotate(-25 32 32)">
      <ellipse cx="32" cy="32" rx="30" ry="8" stroke="#c86c27" fill="#ffc951" />
      <circle cx="32" cy="32" r="20" fill="#b797ff" stroke="#734acc" />
      <path d="M47 23q2 23-24 24a17.8 17.8 0 0 0 24-24Z" fill="#9365e9" />
      <path d="M21 22q4-5 12-5M20 27h5" stroke="#e3d5ff" strokeWidth="4" />
      <path
        d="M3 30c3 9 55 9 58 0v3c-3 13-55 13-58 0Z"
        fill="#ffcb48"
        stroke="#c86c27"
        strokeWidth="2.5"
      />
      <path d="M11 36q5 2 17 2" stroke="#fff5b0" strokeWidth="2" />
      <path d="M51 8v8m-4-4h8M9 44v5m-2.5-2.5h5" stroke="#9f6fe9" />
    </g>
  );
}

function Microscope() {
  return (
    <>
      <path d="M34 22c17-1 23 26-1 28" stroke="#ae6418" strokeWidth="11" />
      <path d="M34 22c17-1 23 26-1 28" stroke="#ffbb45" strokeWidth="5" />
      <g transform="rotate(32 28 22)" stroke="#865029">
        <rect x="24" y="5" width="8" height="34" rx="2" fill="#d8f4f9" />
        <rect x="20" y="12" width="16" height="20" rx="4" fill="#ffbe47" />
        <path d="M22 5h12" strokeWidth="5" />
        <path d="M25 17v9" stroke="#ffef97" />
      </g>
      <circle cx="36" cy="24" r="5" fill="white" stroke="#a95b1e" />
      <path d="M13 42h19" stroke="#865029" strokeWidth="4" />
      <path d="M17 56v-5q0-3 5-3h23q5 0 5 3v5Z" fill="#ffc35e" stroke="#a95b1e" />
    </>
  );
}

function Magnet() {
  return (
    <g transform="rotate(32 32 32)">
      <path
        d="M11 15h13v20a8 8 0 0 0 16 0V15h13v20a21 21 0 0 1-42 0Z"
        fill="#ff708a"
        stroke="#cf395a"
      />
      <path d="M14 41q17 19 37-2a19 19 0 0 1-37 2Z" fill="#f34472" />
      <path d="M16 30v5q0 4 3 7" stroke="#ffc6cd" strokeWidth="4" />
      <path d="M11 24V14h13v10Zm29 0V14h13v10Z" fill="white" stroke="#ad445d" />
      <path d="M33 4l-4 7h6l-4 8" stroke="#e89014" />
    </g>
  );
}

function Gear() {
  return (
    <g transform="rotate(-12 32 32)">
      <path
        d="M27 4h10l1 7 5 2 6-4 7 7-4 6 2 5 6 1v9l-7 1-2 5 4 6-7 7-6-4-5 2-1 6h-9l-1-7-5-2-6 4-7-7 4-6-2-5-6-1v-9l7-1 2-5-4-6 7-7 6 4 5-2Z"
        fill="#57c1ed"
        stroke="#1b7da8"
      />
      <circle cx="32" cy="32" r="12" fill="#e3f8ff" stroke="#1b7da8" />
      <path d="M17 28q4-12 16-12" stroke="#bdf2ff" strokeWidth="4" />
      <path d="M47 36q-4 12-16 12" stroke="#309ad4" strokeWidth="4" />
    </g>
  );
}

function Rocket() {
  return (
    <g transform="rotate(35 32 32)">
      <path d="M26 46q0 8 6 14 6-6 6-14Z" fill="#ffc738" stroke="#df7b25" />
      <path d="M22 30q-12 6-7 20l9-7h16l9 7q5-14-7-20Z" fill="#ff8260" stroke="#cf5632" />
      <path d="M24 45Q14 19 32 4q18 15 8 41Z" fill="#fff" stroke="#4a62a3" />
      <path d="M24 16q3-6 8-11 5 5 8 11Z" fill="#ff7958" stroke="#cf5632" strokeWidth="2.5" />
      <path d="M39 19q2 11-4 24h4q4-12 0-24Z" fill="#c0d6ff" />
      <circle cx="32" cy="28" r="5.5" fill="#6cd4ff" stroke="#4a62a3" />
      <path d="M30 26h1" stroke="white" />
      <path d="M26 46h12" stroke="#4a62a3" strokeWidth="5" />
    </g>
  );
}

const themes = [
  { Art: Atom, background: "#e4f4ff", ink: "#1468b1", bar: "#259dee" },
  { Art: Flask, background: "#d7faf1", ink: "#087666", bar: "#14be9d" },
  { Art: Planet, background: "#f1eaff", ink: "#7144bd", bar: "#a87af5" },
  { Art: Microscope, background: "#fff2cf", ink: "#9a540d", bar: "#ffab30" },
  { Art: Magnet, background: "#ffe7ee", ink: "#ba3356", bar: "#fa617f" },
  { Art: Gear, background: "#ddf6ff", ink: "#0a6d96", bar: "#3db9e1" },
  { Art: Rocket, background: "#ffebe3", ink: "#b3441c", bar: "#fb8155" },
] as const;

type UnitTileProps = {
  number: number;
  title: string;
  completed: number;
  total: number;
  onClick: () => void;
};

export function UnitTile({ number, title, completed, total, onClick }: UnitTileProps) {
  const { Art, background, ink, bar } = themes[(number - 1) % themes.length] ?? themes[0];
  const count = Math.max(0, Math.min(completed, total));
  const done = total > 0 && count === total;
  return (
    <button
      className="unit-tile"
      type="button"
      onClick={onClick}
      disabled={total <= 0}
      style={{ "--tile-art": background, "--tile-ink": ink, "--tile-bar": bar } as CSSProperties}
    >
      <span className="unit-tile-art">
        <svg
          aria-hidden="true"
          viewBox="0 0 64 64"
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <Art />
        </svg>
      </span>
      <span className="unit-tile-text">
        <span className="unit-tile-number">Unit {number}</span>
        <span className="unit-tile-title">{title}</span>
        <span className="unit-tile-stats">
          <span className="unit-tile-track" aria-hidden="true">
            <span
              style={{
                width: total > 0 ? `${(count / total) * 100}%` : 0,
              }}
            />
          </span>
          {total > 0 ? `${count} / ${total}問` : "準備中"}
        </span>
      </span>
      {done ? (
        <CircleCheck aria-hidden="true" strokeWidth={3} color="var(--tile-accent)" />
      ) : (
        <ChevronRight aria-hidden="true" strokeWidth={3} color="#7e93a7" />
      )}
    </button>
  );
}
