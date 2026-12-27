import type { Metadata } from "next";
import { RecordsPage } from "../../_components/RecordsPage";

export const metadata: Metadata = { title: "学習記録 | Taskly Learn" };

export default function Page() {
  return <RecordsPage />;
}
