"use client";

import React from "react";

export type DejaVuLogoVariant = "icon" | "horizontal" | "compact" | "lockup";

interface DejaVuLogoProps {
  variant?: DejaVuLogoVariant;
  size?: number;
  className?: string;
}

export function DejaVuVector({
  size = 26,
  label = "DejaVu logo",
  decorative = false,
}: {
  size?: number;
  label?: string;
  decorative?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
      className="shrink-0 text-[var(--dv-accent)]"
    >
      <path
        d="M6 5H13.5C18.7467 5 23 9.02944 23 14C23 18.9706 18.7467 23 13.5 23H6V5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M10 9.5H13.25C16.1495 9.5 18.5 11.5147 18.5 14C18.5 16.4853 16.1495 18.5 13.25 18.5H10"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <circle cx="10" cy="14" r="2" fill="currentColor" />
    </svg>
  );
}

export default function DejaVuLogo({
  variant = "horizontal",
  size,
  className = "",
}: DejaVuLogoProps) {
  if (variant === "icon") {
    return (
      <span className={`inline-flex items-center justify-center ${className}`}>
        <DejaVuVector size={size ?? 24} label="DejaVu" />
      </span>
    );
  }

  if (variant === "lockup") {
    return (
      <div className={`flex flex-col items-center text-center ${className}`}>
        <DejaVuVector size={size ?? 34} decorative />
        <span className="mt-2 font-title text-lg font-semibold tracking-tight text-[var(--dv-text)]">
          DejaVu
        </span>
      </div>
    );
  }

  return (
    <div className={`inline-flex items-center gap-2 ${className}`}>
      <DejaVuVector size={size ?? 26} decorative />
      <span className="font-title text-[18px] font-semibold leading-none tracking-tight text-[var(--dv-text)]">
        DejaVu
      </span>
    </div>
  );
}
