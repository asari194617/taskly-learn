"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import {
  AdminDashboard,
  type DashboardState,
  type Report,
} from "../../components/admin/AdminDashboard";

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function validReport(data: unknown): data is Report {
  if (!data || typeof data !== "object") return false;
  const { revision, grading, providers, subjects } = data as Partial<Report>;
  return (
    typeof revision === "string" &&
    typeof providers?.cohere === "boolean" &&
    typeof providers.deepinfra === "boolean" &&
    typeof providers.openai === "boolean" &&
    [grading?.exact, grading?.alternative, grading?.reject, grading?.ai, grading?.pending].every(
      count,
    ) &&
    Array.isArray(subjects) &&
    subjects.every(
      (subject) =>
        typeof subject?.id === "string" &&
        typeof subject.title === "string" &&
        Array.isArray(subject.units) &&
        subject.units.every(
          (unit) =>
            typeof unit?.id === "string" &&
            typeof unit.title === "string" &&
            count(unit.total) &&
            count(unit.required) &&
            unit.required <= unit.total,
        ),
    )
  );
}

async function loadReport(signal: AbortSignal): Promise<DashboardState> {
  try {
    const response = await fetch("/api/admin", {
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
      signal,
    });
    if (!response.ok) return { status: "failed", code: response.status };
    const report: unknown = await response.json();
    if (validReport(report)) return { status: "ready", report };
  } catch {
    // Never expose raw errors or upstream response bodies.
  }
  return { status: "failed", code: 0 };
}

export default function AdminPage() {
  const [state, setState] = useState<DashboardState | null>({ status: "loading" });

  useEffect(() => {
    // Do not restore an old report after logout, even from the back/forward cache.
    const hide = () => flushSync(() => setState(null));
    const refresh = () => {
      if (!document.hidden) setState({ status: "loading" });
    };
    const visibility = () => (document.hidden ? hide() : refresh());
    function revalidate(event: PageTransitionEvent) {
      if (event.persisted) refresh();
    }
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", revalidate);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", revalidate);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  useEffect(() => {
    if (state?.status !== "loading") return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
      setState({ status: "failed", code: 0 });
    }, 15000);
    loadReport(controller.signal).then((next) => {
      clearTimeout(timeout);
      if (!controller.signal.aborted) setState(next);
    });
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [state?.status]);

  function refresh() {
    setState({ status: "loading" });
  }

  return <AdminDashboard state={state ?? { status: "loading" }} onRefresh={refresh} />;
}
