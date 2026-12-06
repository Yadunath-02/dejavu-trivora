import { Suspense } from "react";
import TeamRoute from "./TeamRoute";

export default function TeamPage() {
  return (
    <Suspense fallback={<main className="flex flex-1 items-center justify-center text-sm text-muted">Loading team…</main>}>
      <TeamRoute />
    </Suspense>
  );
}
