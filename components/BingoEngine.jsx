"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { BINGO_WIN_LINES, countCompletedLines } from "@/lib/bingoScoring";

const EMPTY_CALLS = [];

function formatSeconds(value) {
  return `${Math.max(0, Math.ceil(value))}s`;
}

export default function BingoEngine({ room, stateRow, playerId, onRoomChange }) {
  const [now, setNow] = useState(() => Date.now());
  const [message, setMessage] = useState("");
  const card = stateRow?.bingo_card || [];
  const calledNumbers = room?.called_numbers || EMPTY_CALLS;
  const called = new Set(calledNumbers);
  const isTurn =
    !stateRow?.is_spectator && room?.turn_order?.[room.current_turn_index] === playerId;
  const secondsLeft = room?.turn_expires_at
    ? (new Date(room.turn_expires_at).getTime() - now) / 1000
    : 0;
  const size = room?.bingo_size || 5;
  const completedLines = stateRow?.completed_lines ?? countCompletedLines(card, calledNumbers, size);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!room?.id || room.status !== "active" || !room.turn_expires_at) return;
    let cancelled = false;
    const delay = Math.max(0, new Date(room.turn_expires_at).getTime() - Date.now());
    const timer = window.setTimeout(async () => {
      const { data, error } = await supabase.rpc("bingo_advance_turn", { p_room_id: room.id });
      if (!cancelled && data && !error) onRoomChange(data);
    }, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [room?.id, room?.status, room?.turn_expires_at, onRoomChange]);

  async function callNumber(number) {
    if (!isTurn || called.has(number) || room.status !== "active") return;
    setMessage("");
    const { data, error } = await supabase.rpc("bingo_call_number", {
      p_room_id: room.id,
      p_player_identifier: playerId,
      p_number: number,
    });
    if (error) {
      setMessage(error.message || "That number could not be called.");
      return;
    }
    onRoomChange(data);
  }

  return (
    <div className="w-full max-w-xl">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-accent">{size}×{size} Bingo</p>
          <h2 className="mt-1 font-display text-3xl text-ink">{completedLines} / {BINGO_WIN_LINES} lines</h2>
        </div>
        <div className={`text-right ${isTurn ? "text-accent" : "text-ink/55"}`}>
          <p className="text-xs font-semibold uppercase tracking-wide">
            {room.status === "finished" ? "Finished" : isTurn ? "Your turn" : "Waiting for the caller"}
          </p>
          {room.status === "active" ? <p className="font-mono text-xl font-bold">{formatSeconds(secondsLeft)}</p> : null}
        </div>
      </div>

      <div
        className="grid aspect-square gap-2 rounded-2xl border border-ink/10 bg-white/70 p-3 shadow-sm"
        style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
      >
        {card.map((number) => {
          const marked = called.has(number);
          return (
            <button
              key={number}
              type="button"
              disabled={!isTurn || marked || room.status !== "active"}
              onClick={() => callNumber(number)}
              className={`flex aspect-square items-center justify-center rounded-lg border text-xl font-bold transition ${
                marked
                  ? "border-accent bg-accent text-white"
                  : isTurn
                    ? "border-ink/15 bg-white text-ink hover:border-accent hover:bg-accent/10"
                    : "border-ink/10 bg-white/70 text-ink/50"
              } disabled:cursor-default`}
              aria-label={`Number ${number}${marked ? ", called" : ""}`}
            >
              {number}
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-ink/60">
        <span>Called: {calledNumbers.length ? calledNumbers.join(", ") : "none"}</span>
        {message ? <span className="font-medium text-red-600" role="alert">{message}</span> : null}
      </div>
    </div>
  );
}
