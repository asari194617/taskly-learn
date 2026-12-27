import type { Metadata } from "next";
import { ResultPage } from "../../_components/ResultPage";

export const metadata: Metadata = { title: "学習結果 | Taskly Learn" };

export default function Page() {
  return <ResultPage />;
}
