"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

function formatSeconds(value) {
  const seconds = Math.max(0, Math.ceil(value));
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${String(remainder).padStart(2, "0")}`;
}

export default function CodenamesEngine({ room, stateRow, playerId, onRoomChange }) {
  const [now, setNow] = useState(() => Date.now());
  const [clue, setClue] = useState("");
  const [clueNumber, setClueNumber] = useState(1);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const board = room?.codenames_board || [];
  const team = stateRow?.codenames_team;
  const isSpectator = Boolean(stateRow?.is_spectator);
  const role = isSpectator ? "operative" : stateRow?.codenames_role || "operative";
  const isActiveTeam = !isSpectator && team === room?.codenames_turn_team;
  const canGiveClue =
    role === "spymaster" &&
    isActiveTeam &&
    room?.status === "active" &&
    room?.codenames_phase === "clue";
  const canGuess =
    role === "operative" &&
    isActiveTeam &&
    room?.status === "active" &&
    room?.codenames_phase === "guess";
  const canPass =
    canGuess &&
    room.codenames_guesses_remaining < room.codenames_clue_number + 1;

  const secondsLeft = room?.turn_expires_at
    ? (new Date(room.turn_expires_at).getTime() - now) / 1000
    : null;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (
      !room?.id ||
      room.status !== "active" ||
      !room.timer_enabled ||
      !room.turn_expires_at
    ) {
      return;
    }
    let cancelled = false;
    const delay = Math.max(0, new Date(room.turn_expires_at).getTime() - Date.now());
    const timer = window.setTimeout(async () => {
      const { data, error } = await supabase.rpc("codenames_advance_turn", {
        p_room_id: room.id,
      });
      if (!cancelled && data && !error) onRoomChange(data);
    }, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [room?.id, room?.status, room?.timer_enabled, room?.turn_expires_at, onRoomChange]);

  async function giveClue(event) {
    event.preventDefault();
    if (!canGiveClue) return;
    setBusy(true);
    setMessage("");
    const { data, error } = await supabase.rpc("codenames_set_clue", {
      p_room_id: room.id,
      p_player_identifier: playerId,
      p_clue: clue,
      p_number: Number(clueNumber),
    });
    setBusy(false);
    if (error) setMessage(error.message || "Could not give clue.");
    else {
      setClue("");
      onRoomChange(data);
    }
  }

  async function guessCard(index) {
    if (!canGuess) return;
    setBusy(true);
    setMessage("");
    const { data, error } = await supabase.rpc("codenames_guess", {
      p_room_id: room.id,
      p_player_identifier: playerId,
      p_card_index: index,
    });
    setBusy(false);
    if (error) setMessage(error.message || "Could not reveal card.");
    else onRoomChange(data);
  }

  async function passTurn() {
    if (!canPass) return;
    setBusy(true);
    setMessage("");
    const { data, error } = await supabase.rpc("codenames_pass_turn", {
      p_room_id: room.id,
      p_player_identifier: playerId,
    });
    setBusy(false);
    if (error) setMessage(error.message || "Could not pass.");
    else onRoomChange(data);
  }

  const redRemaining = board.filter((card) => card.type === "red" && !card.revealed).length;
  const blueRemaining = board.filter((card) => card.type === "blue" && !card.revealed).length;
  const isFinished = room.status === "finished";

  return (
    <div className="w-full max-w-4xl">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-accent">
            Codenames · {isSpectator ? "Spectating · operative view" : team ? `${team} team · ${role}` : "Not assigned"}
          </p>
          <h2 className="mt-1 font-display text-2xl text-ink">
            {isFinished
              ? `${room.codenames_winner || "No"} team wins`
              : `${room.codenames_turn_team} team turn`}
          </h2>
        </div>
        {room.timer_enabled && secondsLeft !== null && !isFinished ? (
          <div className="rounded-lg bg-white/80 px-3 py-2 text-right">
            <p className="text-[10px] font-bold uppercase tracking-wide text-ink/45">Turn timer</p>
            <p className="font-mono text-lg font-bold text-ink">{formatSeconds(secondsLeft)}</p>
          </div>
        ) : null}
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink/10 bg-white/80 p-3">
        <div>
          <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-ink/45">Cards left</p>
          <div className="flex gap-4 text-sm font-semibold">
            <span className="text-red-700">Red {redRemaining}</span>
            <span className="text-blue-700">Blue {blueRemaining}</span>
          </div>
        </div>
        {!isFinished ? (
          <div className="text-right text-sm text-ink/65">
            {room.codenames_phase === "clue" ? (
              <span>Waiting for a clue</span>
            ) : (
              <>
                <strong className="text-ink">{room.codenames_clue || "—"}</strong>
                {" · "}
                {room.codenames_guesses_remaining} guesses left
              </>
            )}
          </div>
        ) : null}
      </div>

      {canGiveClue ? (
        <form onSubmit={giveClue} className="mb-4 flex flex-wrap items-end gap-2 rounded-xl bg-accent/10 p-3">
          <label className="flex-1 text-xs font-bold uppercase tracking-wide text-ink/60">
            One-word clue
            <input
              value={clue}
              onChange={(event) => setClue(event.target.value)}
              maxLength={24}
              className="mt-1 block w-full rounded-lg border border-ink/15 bg-white px-3 py-2 text-base normal-case text-ink outline-none ring-accent focus:ring-2"
            />
          </label>
          <label className="text-xs font-bold uppercase tracking-wide text-ink/60">
            Number
            <select
              value={clueNumber}
              onChange={(event) => setClueNumber(event.target.value)}
              className="mt-1 block rounded-lg border border-ink/15 bg-white px-3 py-2 text-base text-ink"
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((number) => (
                <option key={number} value={number}>{number}</option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={busy} className="rounded-lg bg-accent px-4 py-2.5 font-semibold text-white disabled:opacity-60">
            Give clue
          </button>
        </form>
      ) : null}

      {canPass ? (
        <div className="mb-3 flex justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={passTurn}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent/90 disabled:opacity-60"
          >
            End guessing
          </button>
        </div>
      ) : null}

      {message ? <p className="mb-3 text-sm font-medium text-red-600" role="alert">{message}</p> : null}

      <div className="grid grid-cols-5 gap-2 sm:gap-3">
        {board.map((card, index) => {
          let colors = "border-ink/15 bg-[#dfd4ba] text-ink";
          if (card.revealed) {
            if (card.type === "red") colors = "border-red-900/20 bg-red-600 text-white";
            else if (card.type === "blue") colors = "border-blue-900/20 bg-blue-600 text-white";
            else if (card.type === "assassin") colors = "border-black bg-black text-white";
            else colors = "border-stone-500/20 bg-stone-400 text-white";
          } else if (role === "spymaster") {
            if (card.type === "red") colors = "border-red-300 bg-red-100 text-red-800";
            else if (card.type === "blue") colors = "border-blue-300 bg-blue-100 text-blue-800";
            else if (card.type === "assassin") colors = "border-black/30 bg-ink text-white";
            else colors = "border-stone-300 bg-stone-200 text-stone-700";
          }

          return (
            <button
              key={`${card.word}-${index}`}
              type="button"
              disabled={!canGuess || card.revealed || busy}
              onClick={() => guessCard(index)}
              className={`flex aspect-[1.28] min-h-14 items-center justify-center rounded-lg border px-1 text-center text-[clamp(0.55rem,1.8vw,0.95rem)] font-bold uppercase leading-tight shadow-sm transition ${
                colors
              } ${canGuess && !card.revealed ? "hover:-translate-y-0.5 hover:border-accent" : ""}`}
              aria-label={`${card.word}${card.revealed ? `, ${card.type}` : ""}`}
            >
              {card.word}
            </button>
          );
        })}
      </div>
    </div>
  );
}
