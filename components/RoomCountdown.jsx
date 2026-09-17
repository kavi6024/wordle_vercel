"use client";

/**
 * RoomCountdown — synced from room.started_at + duration_seconds (no polling DB).
 * Tick is local; the source of truth for start is Realtime room UPDATE.
 */

import { useEffect, useState } from "react";
import { secondsRemaining } from "@/lib/wordleLogic";

export default function RoomCountdown({ startedAt, durationSeconds, onExpire }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => {
      const next = secondsRemaining(startedAt, durationSeconds, Date.now());
      setNow(Date.now());
      if (next <= 0) {
        clearInterval(id);
        onExpire?.();
      }
    }, 250);
    return () => clearInterval(id);
  }, [startedAt, durationSeconds, onExpire]);

  const left = secondsRemaining(startedAt, durationSeconds, now);

  const m = Math.floor(left / 60);
  const s = left % 60;
  const urgent = left <= 30;

  return (
    <div
      className={`font-mono text-lg font-bold tabular-nums ${
        urgent ? "text-red-600" : "text-ink"
      }`}
      aria-live="polite"
    >
      {m}:{String(s).padStart(2, "0")}
    </div>
  );
}
