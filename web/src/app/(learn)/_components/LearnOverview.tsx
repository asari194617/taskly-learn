"use client";
import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";
import { Header } from "../../../components/Header";
import { Select } from "../../../components/Select";
import { stats } from "../../../lib/learn";
import { learnPaths } from "../../../lib/learn-routes";
import { soundEffectsEnabled, storeSoundEffectsEnabled } from "../../../lib/sound-effects";
import { useLearn } from "./LearnSession";

export function LearnOverview({ children }: { children: ReactNode }) {
  const { data, subject, setSubject, logout, disconnected } = useLearn();
  const path = usePathname();
  const [soundEnabled, setSoundEnabled] = useState(soundEffectsEnabled);

  function setSound(enabled: boolean) {
    storeSoundEffectsEnabled(enabled);
    setSoundEnabled(enabled);
  }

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
        soundEffects={{ enabled: soundEnabled, setEnabled: setSound }}
      />
      <main className="frame home">
        {tab !== "study" && data.subjects.length > 1 && (
          <div className="overview-subject">
            <Select
              label="科目"
              options={data.subjects.map(({ id, title }) => ({ value: id, label: title }))}
              value={subject.id}
              onChange={setSubject}
            />
          </div>
        )}
        {children}
      </main>
    </>
  );
}
