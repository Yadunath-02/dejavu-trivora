"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/lib/client";

export default function Home() {
  const { session, loading } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!loading) router.replace(session ? "/teams" : "/login");
  }, [loading, session, router]);
  return <main className="flex flex-1 items-center justify-center text-muted text-sm">Loading DejaVu…</main>;
}
