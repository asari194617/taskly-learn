"use client";
import { CircleHelp, ListChecks } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { mastered, nextUnit, stats } from "../../../lib/learn";
import { studyUnits, unitPracticeHref, unitTitle } from "../../../lib/learn-routes";
import { CourseCarousel } from "../../../components/CourseCarousel";
import { LearnGuide } from "../../../components/LearnGuide";
import { UnitTile } from "../../../components/UnitTile";
import { playSoundEffect, prepareSoundEffects } from "../../../lib/sound-effects";
import { useLearn } from "./LearnSession";

export function StudyPage() {
  const { data, active, subject, setSubject, all, setAll, guideDismissed, dismissGuide } =
    useLearn();
  const { account, progress } = data;
  const router = useRouter();
  const guideButton = useRef<HTMLButtonElement>(null);
  const guideSeenKey = `taskly.learn.guide.seen.${account.id}`;
  const [guideOpen, setGuideOpen] = useState(() => {
    if (guideDismissed || Object.keys(progress).length > 0) return false;
    try {
      return localStorage.getItem(guideSeenKey) !== "1";
    } catch {
      return true;
    }
  });

  function closeGuide() {
    setGuideOpen(false);
    dismissGuide();
    guideButton.current?.focus({ preventScroll: true });
    try {
      localStorage.setItem(guideSeenKey, "1");
    } catch {
      // The learner can continue even when this browser cannot remember the dismissal.
    }
  }

  function startUnit(id: string, remaining = false) {
    prepareSoundEffects();
    void playSoundEffect("start");
    router.push(unitPracticeHref(id, all, remaining));
  }

  const questions = subject.units.flatMap((unit) => unit.questions);
  const units = studyUnits(subject, all);
  const courses = data.subjects.map((item) => {
    const itemUnits = studyUnits(item, all);
    const current = nextUnit(progress, itemUnits);
    const next = itemUnits[current];
    return {
      id: item.id,
      subject: item.title,
      theme: item.theme,
      icon: item.icon,
      artwork: item.artwork,
      unit: next && unitTitle(current, next.title),
      started:
        stats(
          progress,
          item.units.flatMap((unit) => unit.questions),
        ).attempts > 0,
      onStart: next && (() => startUnit(next.id, true)),
    };
  });

  return (
    <div className="learn-enter">
      {active && guideOpen && <LearnGuide onDismiss={closeGuide} />}
      <CourseCarousel courses={courses} subjectId={subject.id} onSelect={setSubject} />
      <button
        ref={guideButton}
        className="guide-link"
        type="button"
        aria-haspopup="dialog"
        onClick={() => setGuideOpen(true)}
      >
        <CircleHelp size={18} aria-hidden="true" />
        使い方ガイド
      </button>
      <div className="heading">
        <h2>
          <ListChecks aria-hidden="true" />
          単元一覧
        </h2>
        <div className="modes">
          <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>
            必修 <span>{questions.filter((q) => q.required).length}問</span>
          </button>
          <button type="button" aria-pressed={all} onClick={() => setAll(true)}>
            全問 <span>{questions.length}問</span>
          </button>
        </div>
      </div>
      <div className="tiles">
        {units.map((unit, i) => (
          <UnitTile
            key={unit.id}
            number={i + 1}
            title={unit.title}
            completed={unit.questions.filter((q) => mastered(progress, q)).length}
            total={unit.questions.length}
            onClick={() => startUnit(unit.id)}
          />
        ))}
      </div>
      {units.length === 0 && <p>必修問題はありません。「全問」に切り替えてください。</p>}
    </div>
  );
}
