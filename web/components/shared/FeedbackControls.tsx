"use client";

import React, { useState } from "react";
import { ThumbsUp, Clock, AlertCircle, Check } from "lucide-react";
import { submitFeedback, type FeedbackRating } from "@/lib/api";

interface FeedbackControlsProps {
  targetId: string;
  targetType: "answer" | "radar_match" | "card";
  mockMode: boolean;
  sessionId?: string;
  onAdapted?: (message: string) => void;
}

const FEEDBACK_OPTIONS: Array<{
  rating: FeedbackRating;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  activeClass: string;
}> = [
  {
    rating: "helpful",
    label: "Helpful",
    icon: ThumbsUp,
    activeClass:
      "border-[var(--state-verified)]/45 bg-[var(--state-verified)]/12 text-[var(--state-verified)]",
  },
  {
    rating: "outdated",
    label: "Outdated",
    icon: Clock,
    activeClass:
      "border-[var(--state-caution)]/45 bg-[var(--state-caution)]/12 text-[var(--state-caution)]",
  },
  {
    rating: "wrong",
    label: "Wrong",
    icon: AlertCircle,
    activeClass:
      "border-[var(--state-conflict)]/45 bg-[var(--state-conflict)]/12 text-[var(--state-conflict)]",
  },
];

export default function FeedbackControls({
  targetId,
  targetType,
  mockMode,
  sessionId,
  onAdapted,
}: FeedbackControlsProps) {
  const [selected, setSelected] = useState<FeedbackRating | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleFeedback = async (rating: FeedbackRating) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await submitFeedback(
        {
          target_id: targetId,
          target_type: targetType,
          rating,
          session_id: sessionId,
        },
        mockMode
      );
      setSelected(rating);
      onAdapted?.(res.message || "Memory adapted");
    } catch (err) {
      onAdapted?.(
        err instanceof Error
          ? `Feedback failed: ${err.message}`
          : "Feedback submission failed"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-[11px] font-medium text-[var(--dv-text-muted)]">
        Feedback:
      </span>
      {FEEDBACK_OPTIONS.map(({ rating, label, icon: Icon, activeClass }) => {
        const isSelected = selected === rating;
        return (
          <button
            key={rating}
            type="button"
            disabled={submitting}
            onClick={() => handleFeedback(rating)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
              isSelected
                ? activeClass
                : "border-[var(--dv-border-subtle)] bg-[var(--dv-bg)] text-[var(--dv-text-secondary)] hover:border-[var(--dv-border)] hover:bg-[var(--dv-elevated)] hover:text-[var(--dv-text)]"
            } disabled:opacity-60`}
          >
            {isSelected ? (
              <Check className="h-3 w-3" />
            ) : (
              <Icon className="h-3 w-3" />
            )}
            {label}
          </button>
        );
      })}
    </div>
  );
}
