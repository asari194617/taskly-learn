import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../components/base.css";
import "./app.css";
export const metadata: Metadata = {
  title: "Taskly Learn",
  robots: { index: false, follow: false },
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
