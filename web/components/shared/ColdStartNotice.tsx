"use client";

import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

interface ColdStartNoticeProps {
  active: boolean;
  mockMode: boolean;
  className?: string;
}

function ColdStartTimer({ className = "" }: { className?: string }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setVisible(true);
    }, 3000);
    return () => clearTimeout(timer);
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-2 rounded-full border border-[var(--state-caution)]/35 bg-[var(--state-caution)]/10 px-3 py-1.5 text-xs text-[var(--state-caution)] ${className}`}
    >
      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
      <span>Waking up cloud server (first request can take ~30s)...</span>
    </div>
  );
}

export default function ColdStartNotice({
  active,
  mockMode,
  className,
}: ColdStartNoticeProps) {
  if (!active || mockMode) return null;
  return <ColdStartTimer className={className} />;
}
