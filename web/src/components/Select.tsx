import { Check, ChevronDown } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import styles from "./Select.module.css";

export type SelectOption = { value: string; label: string };

export function Select({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly SelectOption[];
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef({ text: "", time: 0 });
  const [active, setActive] = useState<number | null>(null);
  const open = active !== null && active < options.length;
  const selected = options.findIndex((option) => option.value === value);
  const activeId = open ? `${id}-option-${active}` : undefined;

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setActive(null);
    }
    document.addEventListener("pointerdown", dismissOutside);
    return () => document.removeEventListener("pointerdown", dismissOutside);
  }, [open]);

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeId]);

  function choose(index: number) {
    const option = options[index];
    setActive(null);
    if (option && option.value !== value) onChange(option.value);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;

    const last = options.length - 1;
    const current = open ? active : Math.max(selected, 0);
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActive(open ? Math.min(last, Math.max(0, current + step)) : current);
        break;
      }
      case "Home":
      case "End":
        event.preventDefault();
        setActive(event.key === "Home" ? 0 : last);
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        if (open) choose(current);
        else setActive(current);
        break;
      case "Escape":
        if (open) {
          event.preventDefault();
          event.stopPropagation();
          setActive(null);
        }
        break;
      case "Tab":
        if (open) choose(current);
        break;
      default: {
        if (event.key.length !== 1) return;
        const key = event.key.toLocaleLowerCase();
        const prefix =
          open && event.timeStamp - search.current.time < 700 ? search.current.text + key : key;
        search.current = { text: prefix, time: event.timeStamp };

        // A new search starts after the active option and wraps around the list.
        const start = current + (prefix.length === 1 ? 1 : 0);
        for (let offset = 0; offset < options.length; offset++) {
          const index = (start + offset) % options.length;
          if (options[index].label.toLocaleLowerCase().startsWith(prefix)) {
            setActive(index);
            break;
          }
        }
      }
    }
  }

  return (
    <div ref={root} className={styles.select}>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        className={styles.trigger}
        aria-label={label}
        aria-controls={id}
        aria-expanded={open}
        aria-activedescendant={activeId}
        disabled={!options.length}
        onBlur={() => setActive(null)}
        onClick={() => {
          trigger.current?.focus();
          setActive(open ? null : Math.max(selected, 0));
        }}
        onKeyDown={onKeyDown}
      >
        <span>{options[selected]?.label ?? label}</span>
        <ChevronDown size={16} strokeWidth={2.5} aria-hidden="true" />
      </button>
      <div id={id} role="listbox" aria-label={label} className={styles.listbox} hidden={!open}>
        {options.map((option, index) => (
          <button
            type="button"
            tabIndex={-1}
            key={option.value}
            id={`${id}-option-${index}`}
            role="option"
            aria-selected={index === selected}
            className={styles.option}
            data-active={index === active || undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(index)}
          >
            <span>{option.label}</span>
            {index === selected && <Check size={16} strokeWidth={2.5} aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  );
}
