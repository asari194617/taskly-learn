import type { ReactNode } from "react";
import { LearnSession } from "./_components/LearnSession";

export default function Layout({ children }: { children: ReactNode }) {
  return <LearnSession>{children}</LearnSession>;
}
