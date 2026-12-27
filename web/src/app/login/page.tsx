"use client";
import { useSyncExternalStore } from "react";
import { Login } from "../../components/Login";

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

export default function LoginPage() {
  const search = useSyncExternalStore(
    subscribe,
    () => window.location.search,
    () => "",
  );
  const params = new URLSearchParams(search);
  const error = params.get("error");
  return (
    <Login
      admin={params.get("returnTo") === "admin"}
      error={error === "auth" || error === "forbidden" ? error : undefined}
    />
  );
}
