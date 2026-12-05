"use client";

import { useEffect, useState } from "react";
import { checkHealth, type HealthResponse } from "@/lib/api";

export function useHealthStatus(mockMode: boolean): HealthResponse {
  const [liveHealth, setLiveHealth] = useState<HealthResponse>({
    status: "ok",
    radar_active: true,
  });

  useEffect(() => {
    if (mockMode) return;
    let cancelled = false;

    const refresh = async () => {
      const res = await checkHealth();
      if (!cancelled) {
        setLiveHealth(res);
      }
    };

    void refresh();
    const interval = setInterval(() => {
      void refresh();
    }, 15000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [mockMode]);

  if (mockMode) {
    return { status: "ok", radar_active: true };
  }
  return liveHealth;
}
