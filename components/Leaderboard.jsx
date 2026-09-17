"use client";

/**
 * Leaderboard
 * -----------
 * Shows all teammates' scores and stays LIVE via Supabase Realtime.
 *
 * Zero polling: we open a WebSocket channel with supabase.channel(...).
 * When anyone INSERTs or UPDATEs a row in player_scores, Postgres notifies
 * Realtime, which pushes the change to every subscribed browser instantly.
 */

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { sortLeaderboard, TILE } from "@/lib/wordleLogic";

/** Tiny colored squares previewing a player's last_board_state. */
function MiniBoard({ boardState }) {
  const guesses = boardState?.guesses ?? [];
  if (!guesses.length) {
    return <span className="text-xs text-ink/40">No guesses yet</span>;
  }

  const colorClass = {
    [TILE.CORRECT]: "bg-tile-correct",
    [TILE.PRESENT]: "bg-tile-present",
    [TILE.ABSENT]: "bg-tile-absent",
  };

  return (
    <div className="flex flex-col gap-0.5" aria-hidden="true">
      {guesses.map((g, ri) => (
        <div key={ri} className="flex gap-0.5">
          {(g.colors || []).map((c, ci) => (
            <span
              key={ci}
              className={`inline-block h-2 w-2 rounded-[1px] ${colorClass[c] || "bg-ink/20"}`}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function formatTime(ms) {
  if (ms == null) return "—";
  const totalSec = Math.round(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export default function Leaderboard({ highlightId }) {
  const [rows, setRows] = useState([]);
  const [status, setStatus] = useState("connecting"); // connecting | live | error
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    let channel;

    async function bootstrap() {
      // 1) Initial fetch so the board isn't empty while waiting for the first event
      const { data, error } = await supabase
        .from("player_scores")
        .select("*");

      if (error) {
        console.error(error);
        setStatus("error");
        setErrorMsg(error.message);
        return;
      }

      setRows(sortLeaderboard(data || []));
      setStatus("live");

      // 2) Subscribe to Realtime WebSocket changes (no polling!)
      //    Channel name can be any string; keep it unique per feature.
      channel = supabase
        .channel("leaderboard-realtime")
        .on(
          "postgres_changes",
          {
            // Listen for ANY change on public.player_scores
            event: "*", // INSERT | UPDATE | DELETE
            schema: "public",
            table: "player_scores",
          },
          (payload) => {
            // payload.new = the new row for INSERT/UPDATE
            // payload.old = previous row for UPDATE/DELETE
            setRows((prev) => {
              const next = [...prev];

              if (payload.eventType === "INSERT") {
                next.push(payload.new);
              } else if (payload.eventType === "UPDATE") {
                const idx = next.findIndex((r) => r.id === payload.new.id);
                if (idx >= 0) next[idx] = payload.new;
                else next.push(payload.new);
              } else if (payload.eventType === "DELETE") {
                return sortLeaderboard(next.filter((r) => r.id !== payload.old.id));
              }

              return sortLeaderboard(next);
            });
          }
        )
        .subscribe((subStatus) => {
          // Useful for debugging in DevTools → Network → WS
          if (subStatus === "SUBSCRIBED") setStatus("live");
          if (subStatus === "CHANNEL_ERROR") {
            setStatus("error");
            setErrorMsg("Realtime channel error — check that Realtime is enabled for player_scores.");
          }
        });
    }

    bootstrap();

    // Cleanup: leave the channel when this component unmounts
    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  return (
    <aside className="flex w-full flex-col gap-3 lg:max-w-sm">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-xl tracking-tight text-ink">Live leaderboard</h2>
        <span
          className={`text-xs font-medium uppercase tracking-wide ${
            status === "live"
              ? "text-tile-correct"
              : status === "error"
                ? "text-red-600"
                : "text-ink/50"
          }`}
        >
          {status === "live" ? "● Live" : status === "error" ? "● Error" : "● Connecting"}
        </span>
      </div>

      {errorMsg ? (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{errorMsg}</p>
      ) : null}

      <ol className="flex max-h-[28rem] flex-col gap-2 overflow-y-auto pr-1">
        {rows.length === 0 && status === "live" ? (
          <li className="text-sm text-ink/50">No players yet — be the first!</li>
        ) : null}

        {rows.map((row, index) => {
          const isYou = highlightId && row.id === highlightId;
          return (
            <li
              key={row.id}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 ${
                isYou ? "bg-accent/15 ring-1 ring-accent/40" : "bg-white/70"
              }`}
            >
              <span className="w-6 shrink-0 text-sm font-bold text-ink/50">
                {index + 1}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate font-semibold text-ink">
                    {row.player_name}
                    {isYou ? (
                      <span className="ml-1 text-xs font-medium text-accent">(you)</span>
                    ) : null}
                  </p>
                  {row.solved ? (
                    <span className="shrink-0 rounded bg-tile-correct/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-tile-correct">
                      Solved
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-ink/55">
                  {row.attempts_used}/6 attempts · {formatTime(row.completion_time_ms)}
                </p>
              </div>

              <MiniBoard boardState={row.last_board_state} />
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
