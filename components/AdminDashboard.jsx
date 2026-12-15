"use client";

/**
 * AdminDashboard
 * --------------
 * Live telemetry for a room: score, level, and every player's colored guess grids.
 * Uses Realtime with `.on(...).subscribe()` (handlers BEFORE subscribe).
 */

import { useEffect, useMemo, useState } from "react";
import { supabase, subscribeToTable } from "@/lib/supabase";
import { sortPlayersByScore } from "@/lib/scoring";
import { TILE, wordLengthForLevel } from "@/lib/wordleLogic";
import { isValidGuess, normalizeWord } from "@/lib/words";

function colorClass(c) {
  if (c === TILE.CORRECT) return "bg-tile-correct";
  if (c === TILE.PRESENT) return "bg-tile-present";
  if (c === TILE.ABSENT) return "bg-tile-absent";
  return "bg-ink/15";
}

/** Render all level boards stored in guesses_json for one player. */
function PlayerBoards({ guessesJson }) {
  const levels = guessesJson?.levels || {};
  const levelKeys = Object.keys(levels).sort((a, b) => Number(a) - Number(b));

  if (!levelKeys.length) {
    return <p className="text-xs text-ink/45">Waiting for first guess…</p>;
  }

  return (
    <div className="flex flex-wrap gap-4">
      {levelKeys.map((lvl) => {
        const entry = levels[lvl];
        const guesses = entry?.guesses || [];
        const len = guesses[0]?.word?.length || wordLengthForLevel(Number(lvl));
        return (
          <div key={lvl} className="min-w-[7rem]">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-ink/50">
              L{lvl} {entry?.solved ? "✓" : ""}
            </p>
            <div className="flex flex-col gap-0.5">
              {guesses.map((g, ri) => (
                <div
                  key={ri}
                  className="grid gap-0.5"
                  style={{ gridTemplateColumns: `repeat(${len}, minmax(0, 1fr))` }}
                >
                  {(g.colors || []).map((c, ci) => (
                    <span
                      key={ci}
                      title={(g.word || "")[ci]}
                      className={`inline-flex h-4 w-4 items-center justify-center rounded-[2px] text-[8px] font-bold uppercase text-white ${colorClass(c)}`}
                    >
                      {(g.word || "")[ci] || ""}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * @param {{ roomId: string, roomCode: string, canEditWords?: boolean }} props
 */
export default function AdminDashboard({ roomId, roomCode, canEditWords = false }) {
  const [players, setPlayers] = useState([]);
  const [targetWords, setTargetWords] = useState({});
  const [liveStatus, setLiveStatus] = useState("connecting");
  const [wordSaveStatus, setWordSaveStatus] = useState("");
  const [wordSaveError, setWordSaveError] = useState("");

  useEffect(() => {
    if (!roomId) return;
    let channel;

    async function load() {
      const { data, error } = await supabase
        .from("player_game_states")
        .select("*")
        .eq("room_id", roomId);

      if (error) {
        console.error(error);
        setLiveStatus("error");
        return;
      }

      setPlayers(sortPlayersByScore(data || []));

      const { data: roomWords, error: wordsError } = await supabase
        .from("room_words")
        .select("level, target_word")
        .eq("room_id", roomId)
        .order("level", { ascending: true });

      if (wordsError) {
        console.error(wordsError);
        setLiveStatus("error");
        return;
      }

      setTargetWords(
        Object.fromEntries(
          (roomWords || []).map((word) => [word.level, normalizeWord(word.target_word)])
        )
      );
      setLiveStatus("live");

      // CORRECT Realtime pattern: .on(...) THEN .subscribe()
      channel = subscribeToTable({
        channelName: `admin-pgs-${roomId}`,
        table: "player_game_states",
        filter: `room_id=eq.${roomId}`,
        onChange: (payload) => {
          setPlayers((prev) => {
            let next = [...prev];
            if (payload.eventType === "INSERT") {
              next.push(payload.new);
            } else if (payload.eventType === "UPDATE") {
              const i = next.findIndex((r) => r.id === payload.new.id);
              if (i >= 0) next[i] = payload.new;
              else next.push(payload.new);
            } else if (payload.eventType === "DELETE") {
              next = next.filter((r) => r.id !== payload.old.id);
            }
            return sortPlayersByScore(next);
          });
        },
      });
    }

    load();
    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [roomId]);

  async function saveTargetWords(event) {
    event.preventDefault();
    setWordSaveStatus("");
    setWordSaveError("");

    if (!canEditWords) {
      setWordSaveError("Target words can only be changed before the game starts.");
      return;
    }

    const updates = [1, 2, 3].map((level) => ({
      level,
      word: normalizeWord(targetWords[level]),
      length: wordLengthForLevel(level),
    }));
    const invalid = updates.find(
      ({ word, length }) => !isValidGuess(word, length)
    );

    if (invalid) {
      setWordSaveError(
        `Level ${invalid.level} must be a valid ${invalid.length}-letter word.`
      );
      return;
    }

    const results = await Promise.all(
      updates.map(({ level, word }) =>
        supabase
          .from("room_words")
          .update({ target_word: word })
          .eq("room_id", roomId)
          .eq("level", level)
      )
    );
    const failed = results.find(({ error }) => error);
    if (failed?.error) {
      setWordSaveError(failed.error.message || "Could not save target words.");
      return;
    }

    setTargetWords(Object.fromEntries(updates.map(({ level, word }) => [level, word])));
    setWordSaveStatus("Target words saved.");
  }

  const summary = useMemo(() => {
    const participants = players.filter((p) => !p.is_spectator);
    const active = participants.filter((p) => !p.is_finished).length;
    const finished = participants.filter((p) => p.is_finished).length;
    const spectators = players.length - participants.length;
    return { active, finished, total: participants.length, spectators };
  }, [players]);

  return (
    <section className="flex w-full flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl text-ink">Live telemetry</h2>
          <p className="text-sm text-ink/55">
            Room <span className="font-mono font-semibold text-ink">{roomCode}</span> ·{" "}
            {summary.total} players · {summary.active} active · {summary.finished} finished · {summary.spectators} spectators
          </p>
        </div>
        <span
          className={`text-xs font-semibold uppercase tracking-wide ${
            liveStatus === "live" ? "text-tile-correct" : "text-ink/45"
          }`}
        >
          {liveStatus === "live" ? "● Live" : liveStatus === "error" ? "● Error" : "● Connecting"}
        </span>
      </div>

      <form
        onSubmit={saveTargetWords}
        className="rounded-xl border border-accent/20 bg-white/80 p-4"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="font-display text-lg text-ink">Target words</h3>
            <p className="text-sm text-ink/55">
              {canEditWords
                ? "Change the shared words before starting the game."
                : "Target words are locked after the game starts."}
            </p>
          </div>
          {canEditWords ? (
            <button
              type="submit"
              className="rounded-lg bg-accent px-4 py-2 font-semibold text-white hover:bg-accent/90"
            >
              Save target words
            </button>
          ) : null}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3" aria-label="Room target words">
          {[5, 6, 7].map((length, index) => (
            <label key={length} className="flex flex-col gap-1">
              <span className="text-[10px] font-bold uppercase tracking-wide text-ink/50">
                Level {index + 1} · {length} letters
              </span>
              <input
                value={targetWords[index + 1] || ""}
                onChange={(event) =>
                  setTargetWords((current) => ({
                    ...current,
                    [index + 1]: event.target.value.toLowerCase().replace(/[^a-z]/g, "").slice(0, length),
                  }))
                }
                maxLength={length}
                readOnly={!canEditWords}
                className="rounded-lg border border-ink/15 bg-white px-3 py-2 font-mono text-lg font-bold uppercase tracking-[0.2em] text-ink outline-none ring-accent focus:ring-2 read-only:bg-ink/5"
                aria-label={`Level ${index + 1} target word`}
              />
            </label>
          ))}
        </div>
        {wordSaveError ? (
          <p className="mt-3 text-sm font-medium text-red-600" role="alert">
            {wordSaveError}
          </p>
        ) : null}
        {wordSaveStatus ? (
          <p className="mt-3 text-sm font-medium text-tile-correct" role="status">
            {wordSaveStatus}
          </p>
        ) : null}
      </form>

      <ol className="flex flex-col gap-3">
        {players.length === 0 ? (
          <li className="rounded-lg bg-white/70 px-4 py-6 text-sm text-ink/50">
            No players have joined yet. Share code <strong>{roomCode}</strong>.
          </li>
        ) : null}

        {players.map((p, index) => (
          <li
            key={p.id}
            className="rounded-xl border border-ink/10 bg-white/80 px-4 py-3 shadow-sm"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="text-sm font-bold text-ink/40">#{index + 1}</span>
                <div>
                  <p className="font-semibold text-ink">
                    {p.display_name}
                    {p.is_spectator ? (
                      <span className="ml-2 rounded bg-ink/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-ink/60">
                        Spectating
                      </span>
                    ) : null}
                    {p.is_finished ? (
                      <span className="ml-2 rounded bg-ink/10 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-ink/60">
                        Finished
                      </span>
                    ) : null}
                  </p>
                  <p className="text-xs text-ink/55">
                    Level {p.current_level} · Score {p.total_score}
                  </p>
                </div>
              </div>
            </div>
            <PlayerBoards guessesJson={p.guesses_json} />
          </li>
        ))}
      </ol>
    </section>
  );
}
