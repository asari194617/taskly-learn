import { BookOpenText, ChartNoAxesColumnIncreasing, RotateCcw } from "lucide-react";
import "./Header.css";

export type Tab = "study" | "review" | "stats";

const links = [
  { id: "study", label: "学習", Icon: BookOpenText },
  { id: "review", label: "復習", Icon: RotateCcw },
  { id: "stats", label: "学習記録", Icon: ChartNoAxesColumnIncreasing },
] as const;

function BookMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" width="44" height="44" fill="none">
      <path
        d="M3 14q0-4 4-4h34q4 0 4 4v22q0 4-4 4-9 0-15 3a5 5 0 0 1-4 0q-6-3-15-3-4 0-4-4Z"
        fill="#047d77"
      />
      <path d="M24 39q-7-4-17-4-4 0-4-4V10q0-4 4-4 10 0 17 5Z" fill="#14c6a2" />
      <path d="M24 39q7-4 17-4 4 0 4-4V10q0-4-4-4-10 0-17 5Z" fill="#08ac93" />
      <path
        d="m14 21 7 7 13-13"
        stroke="white"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Flame() {
  return (
    <svg aria-hidden="true" viewBox="0 0 28 32" width="27" height="31">
      <path
        d="M12 2C11 9 2 12 2 20a12 11 0 0 0 24 0q0-7-5-11c0 3-.6 5-2 6 1-5-2-10-7-13Z"
        fill="#ff782b"
        stroke="#ec6519"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M14 15c0 3-6 5-6 9a6 6 0 0 0 12 0c0-4-3-7-6-9Z" fill="#ffd54e" />
      <path d="M14 23q-3 2-3 4a3 3 0 0 0 6 0q0-2-3-4Z" fill="#fff5ae" />
    </svg>
  );
}

type HeaderProps = {
  tab: Tab;
  onSelect: (tab: Tab) => void;
  days: number;
};

export function Header({ tab, onSelect, days }: HeaderProps) {
  return (
    <header className="learn-header">
      <div className="frame">
        <button className="learn-brand" type="button" onClick={() => onSelect("study")}>
          <BookMark />
          <span>
            Taskly <span>Learn</span>
          </span>
        </button>
        <nav aria-label="メインメニュー">
          {links.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? "page" : undefined}
              onClick={() => onSelect(id)}
            >
              <Icon aria-hidden="true" size={21} strokeWidth={2.6} />
              {label}
            </button>
          ))}
        </nav>
        <span className="learn-streak" title="連続学習日数">
          <Flame />
          <span className="learn-streak-label">連続学習日数</span>
          <span>
            {Math.max(0, days)}
            <span className="learn-streak-unit">日</span>
          </span>
        </span>
      </div>
    </header>
  );
}
