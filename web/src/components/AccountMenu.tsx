import { ChevronDown, CircleUserRound, LogOut, Settings, Volume2, VolumeX } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { Account } from "../lib/learn";
import "./AccountMenu.css";

export function AccountMenu({
  account,
  onLogout,
  soundEffects,
}: {
  account: Account;
  onLogout?: () => Promise<boolean>;
  soundEffects?: { enabled: boolean; setEnabled: (enabled: boolean) => void };
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const name = account.name.trim() || "Taskly";

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: Event) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  return (
    <div ref={container} className="learn-account">
      <button
        type="button"
        className="learn-account-trigger"
        ref={trigger}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={panelId}
      >
        <CircleUserRound size={24} aria-hidden="true" />
        <bdi>{name}</bdi>
        <span className="learn-account-label">アカウントメニュー</span>
        <ChevronDown size={16} strokeWidth={3} aria-hidden="true" />
      </button>
      <div hidden={!open} id={panelId} className="learn-account-panel">
        <strong>
          <bdi>{name}</bdi>
        </strong>
        {account.admin && (
          <a href="/admin">
            <Settings size={19} aria-hidden="true" />
            管理画面
          </a>
        )}
        {soundEffects && (
          <button
            type="button"
            aria-pressed={soundEffects.enabled}
            onClick={() => soundEffects.setEnabled(!soundEffects.enabled)}
          >
            {soundEffects.enabled ? (
              <Volume2 size={19} aria-hidden="true" />
            ) : (
              <VolumeX size={19} aria-hidden="true" />
            )}
            効果音
            <span className="learn-account-sound-state" aria-hidden="true">
              {soundEffects.enabled ? "オン" : "オフ"}
            </span>
          </button>
        )}
        <form
          action="/auth/logout"
          method="post"
          onSubmit={
            onLogout &&
            ((event) => {
              event.preventDefault();
              const form = event.currentTarget;
              void onLogout().then((confirmed) => {
                if (confirmed) form.submit();
              });
            })
          }
        >
          <button type="submit">
            <LogOut size={19} aria-hidden="true" />
            ログアウト
          </button>
        </form>
      </div>
    </div>
  );
}
