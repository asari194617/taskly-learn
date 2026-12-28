import { BookOpenText, ChartNoAxesColumnIncreasing, RotateCcw } from "lucide-react";
import Link from "next/link";
import type { ComponentProps } from "react";
import type { Account } from "../lib/learn";
import { learnPaths } from "../lib/learn-routes";
import { AccountMenu } from "./AccountMenu";
import { BookMark } from "./BookMark";
import "./Header.css";

export type Tab = "study" | "review" | "stats";

const links = [
  { id: "study", href: learnPaths.study, label: "学習", Icon: BookOpenText },
  { id: "review", href: learnPaths.review, label: "復習", Icon: RotateCcw },
  { id: "stats", href: learnPaths.records, label: "学習記録", Icon: ChartNoAxesColumnIncreasing },
] as const;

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
  days: number;
  account?: Account;
  onLogout?: () => Promise<boolean>;
  soundEffects?: ComponentProps<typeof AccountMenu>["soundEffects"];
};

export function Header({ tab, days, account, onLogout, soundEffects }: HeaderProps) {
  return (
    <header className="learn-header">
      <div className="frame">
        <Link className="learn-brand" href={learnPaths.study}>
          <BookMark />
          <span>
            Taskly <span>Learn</span>
          </span>
        </Link>
        <nav aria-label="メインメニュー">
          {links.map(({ id, href, label, Icon }) => (
            <Link key={id} href={href} aria-current={tab === id ? "page" : undefined}>
              <Icon aria-hidden="true" size={21} strokeWidth={2.6} />
              {label}
            </Link>
          ))}
        </nav>
        <div className="learn-actions">
          <span className="learn-streak" title="連続学習日数">
            <Flame />
            <span className="learn-streak-label">連続学習日数</span>
            <span>
              <span className="learn-streak-count">{Math.max(0, days)}</span>
              <span className="learn-streak-unit">日</span>
            </span>
          </span>
          {account && (
            <AccountMenu account={account} onLogout={onLogout} soundEffects={soundEffects} />
          )}
        </div>
      </div>
    </header>
  );
}
