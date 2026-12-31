import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "管理画面 | Taskly Learn" };

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children;
}
