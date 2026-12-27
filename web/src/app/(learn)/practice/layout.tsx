import { type ReactNode, Suspense } from "react";
import { PracticeSession } from "../_components/PracticeSession";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <PracticeSession>{children}</PracticeSession>
    </Suspense>
  );
}
