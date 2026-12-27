import type { ReactNode } from "react";
import { LearnOverview } from "../_components/LearnOverview";

export default function Layout({ children }: { children: ReactNode }) {
  return <LearnOverview>{children}</LearnOverview>;
}
