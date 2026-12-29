import { Activity, BookOpenText, Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  type ComponentProps,
  type MouseEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
} from "react";
import type { SubjectAppearance } from "../lib/learn";
import { Course } from "./Course";
import "./CourseCarousel.css";

type CourseSlide = ComponentProps<typeof Course> & Pick<SubjectAppearance, "icon"> & { id: string };

type CourseCarouselProps = {
  courses: CourseSlide[];
  subjectId: string;
  onSelect: (id: string) => void;
};

function isBackdrop({ target, currentTarget, clientX, clientY }: MouseEvent<HTMLDialogElement>) {
  if (target !== currentTarget) return false;
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect();
  return clientX < left || clientX >= right || clientY < top || clientY >= bottom;
}

export function CourseCarousel({ courses, subjectId, onSelect }: CourseCarouselProps) {
  const track = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const pickerButton = useRef<HTMLButtonElement>(null);
  const selectedChoice = useRef<HTMLButtonElement>(null);
  const backdropPressed = useRef(false);
  const animate = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const titleId = useId();
  const trackId = useId();
  const selected = courses.findIndex(({ id }) => id === subjectId);

  useLayoutEffect(() => {
    clearTimeout(settleTimer.current);
    const viewport = track.current;
    const slide = viewport?.children[selected];
    if (!(slide instanceof HTMLElement) || !viewport?.clientWidth) return;
    const left = slide.offsetLeft + (slide.offsetWidth - viewport.clientWidth) / 2;
    const behavior =
      animate.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "smooth"
        : "instant";
    animate.current = false;
    viewport.scrollTo({ left, behavior });
  }, [selected]);

  useEffect(() => () => clearTimeout(settleTimer.current), []);

  function settle(viewport: HTMLDivElement) {
    const center = viewport.scrollLeft + viewport.clientWidth / 2;
    const index = Array.from(viewport.children).findIndex(
      (slide) => slide instanceof HTMLElement && slide.offsetLeft + slide.offsetWidth > center,
    );
    const course = courses[index];
    if (course && course.id !== subjectId) onSelect(course.id);
  }

  function select(course?: CourseSlide, smooth = true) {
    if (!course || course.id === subjectId) return;
    animate.current = smooth;
    onSelect(course.id);
  }

  function openPicker() {
    dialog.current?.showModal();
    selectedChoice.current?.scrollIntoView({ block: "nearest" });
  }

  if (courses.length === 1) return <Course {...courses[0]} />;

  return (
    <section className="course-carousel" aria-label="教科カルーセル">
      <div
        className="course-track"
        id={trackId}
        ref={track}
        tabIndex={-1}
        onScrollEnd={({ currentTarget }) => settle(currentTarget)}
        onScroll={({ currentTarget }) => {
          if ("onscrollend" in currentTarget) return;
          clearTimeout(settleTimer.current);
          settleTimer.current = setTimeout(() => settle(currentTarget), 160);
        }}
      >
        {courses.map(({ id, ...course }) => (
          <div
            className="course-slide"
            key={id}
            inert={id !== subjectId}
            aria-hidden={id !== subjectId}
          >
            <Course {...course} />
          </div>
        ))}
      </div>
      <button
        className="course-picker-button"
        ref={pickerButton}
        type="button"
        aria-haspopup="dialog"
        onClick={openPicker}
      >
        <BookOpenText size={17} aria-hidden="true" />
        教科
      </button>
      <button
        className="course-arrow course-arrow-prev"
        type="button"
        aria-label="前の教科"
        aria-controls={trackId}
        aria-disabled={selected === 0}
        onClick={() => select(courses[selected - 1])}
      >
        <ChevronLeft size={23} aria-hidden="true" />
      </button>
      <button
        className="course-arrow course-arrow-next"
        type="button"
        aria-label="次の教科"
        aria-controls={trackId}
        aria-disabled={selected === courses.length - 1}
        onClick={() => select(courses[selected + 1])}
      >
        <ChevronRight size={23} aria-hidden="true" />
      </button>
      <span className="course-announcement" aria-live="polite">
        {courses[selected]?.subject}
      </span>
      <dialog
        className="subject-picker"
        ref={dialog}
        closedby="any"
        aria-labelledby={titleId}
        onPointerDown={(event) => {
          // Older browsers need both ends of the press to be on the backdrop.
          if (!("closedBy" in HTMLDialogElement.prototype)) {
            backdropPressed.current = isBackdrop(event);
          }
        }}
        onPointerUp={(event) => {
          if (backdropPressed.current && isBackdrop(event)) event.currentTarget.close();
          backdropPressed.current = false;
        }}
        onClose={() => pickerButton.current?.focus({ preventScroll: true })}
      >
        <div className="subject-picker-heading">
          <h2 id={titleId}>教科を選ぶ</h2>
          <button type="button" aria-label="閉じる" onClick={() => dialog.current?.close()}>
            <X size={22} aria-hidden="true" />
          </button>
        </div>
        <ul className="subject-picker-list">
          {courses.map((course) => {
            const current = course.id === subjectId;
            const Icon = course.icon === "activity" ? Activity : BookOpenText;
            return (
              <li key={course.id}>
                <button
                  className="subject-choice"
                  type="button"
                  ref={current ? selectedChoice : undefined}
                  aria-pressed={current}
                  onClick={() => {
                    dialog.current?.close();
                    // Closing the picker can resnap the track when the page scrollbar returns.
                    select(course, false);
                  }}
                >
                  <Icon size={22} aria-hidden="true" />
                  {course.subject}
                  {current && <Check size={20} aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
      </dialog>
    </section>
  );
}
