import type { Metadata } from "next";
import { PracticePage } from "../_components/PracticePage";

export const metadata: Metadata = { title: "演習 | Taskly Learn" };

export default function Page() {
  return <PracticePage />;
}
