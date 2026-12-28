"use client";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Header } from "../../../components/Header";
import { stats } from "../../../lib/learn";
import { learnPaths } from "../../../lib/learn-routes";
import { useLearn } from "./LearnSession";

export function LearnOverview({ children }: { children: ReactNode }) {
  const { data, subject, setSubject, logout, disconnected } = useLearn();
  const path = usePathname();
  const days = stats(
    data.progress,
    subject.units.flatMap((unit) => unit.questions),
  ).days;
  const tab =
    path === learnPaths.review ? "review" : path === learnPaths.records ? "stats" : "study";

  return (
    <>
      <Header
        account={{ ...data.account, admin: !disconnected && data.account.admin }}
        tab={tab}
        days={days}
        onLogout={logout}
      />
      <main className="frame home">
        {tab !== "study" && data.subjects.length > 1 && (
          <select
            aria-label="科目"
            value={subject.id}
            onChange={(event) => setSubject(event.target.value)}
          >
            {data.subjects.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        )}
        {children}
      </main>
    </>
  );
}
