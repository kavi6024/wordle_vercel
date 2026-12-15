"use client";

import { useEffect, useState } from "react";
import { supabase, subscribeToTable } from "@/lib/supabase";
import { BINGO_WIN_LINES, countCompletedLines, shuffleBingoCard } from "@/lib/bingoScoring";

function BingoCard({ card, calledNumbers, size, compact = false }) {
  const called = new Set(calledNumbers || []);
  return (
    <div
      className={`grid gap-1 ${compact ? "max-w-[13rem]" : "max-w-xs"}`}
      style={{ gridTemplateColumns: `repeat(${size}, minmax(0, 1fr))` }}
    >
      {(card || []).map((number) => (
        <span
          key={number}
          className={`flex aspect-square items-center justify-center rounded text-xs font-bold ${
            called.has(number) ? "bg-accent text-white" : "bg-ink/10 text-ink/70"
          }`}
        >
          {number}
        </span>
      ))}
    </div>
  );
}

export default function BingoAdminDashboard({ room, roomCode, canControl }) {
  const [players, setPlayers] = useState([]);
  const [liveStatus, setLiveStatus] = useState("connecting");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!room?.id) return;
    let channel;
    async function load() {
      const { data, error } = await supabase
        .from("player_game_states")
        .select("id, display_name, player_identifier, bingo_card, completed_lines, total_score, is_finished, is_spectator")
        .eq("room_id", room.id);
      if (error) {
        setLiveStatus("error");
        return;
      }
      setPlayers(data || []);
      setLiveStatus("live");
      channel = subscribeToTable({
        channelName: `bingo-admin-pgs-${room.id}`,
        table: "player_game_states",
        filter: `room_id=eq.${room.id}`,
        onChange: (payload) => {
          setPlayers((current) => {
            if (payload.eventType === "DELETE") return current.filter((player) => player.id !== payload.old.id);
            const next = [...current];
            const index = next.findIndex((player) => player.id === payload.new.id);
            if (index >= 0) next[index] = payload.new;
            else next.push(payload.new);
            return next;
          });
        },
      });
    }
    load();
    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [room?.id]);

  async function skipTurn() {
    if (!canControl || !room?.turn_order?.length) return;
    setBusy(true);
    const nextIndex = (room.current_turn_index + 1) % room.turn_order.length;
    const { error } = await supabase
      .from("rooms")
      .update({
        current_turn_index: nextIndex,
        turn_expires_at: new Date(Date.now() + 20000).toISOString(),
      })
      .eq("id", room.id);
    setBusy(false);
    setMessage(error ? error.message : "Turn skipped.");
  }

  async function reshuffleAndRestart() {
    if (!canControl) return;
    setBusy(true);
    const participants = players.filter((player) => !player.is_spectator);
    const participantIds = new Set(participants.map((player) => player.player_identifier));
    const startingOrder = room.turn_order?.length
      ? room.turn_order.filter((playerId) => participantIds.has(playerId))
      : participants.map((player) => player.player_identifier);
    const turnOrder = [...startingOrder].sort(
      () => Math.random() - 0.5
    );
    const results = await Promise.all(
      participants.map((player) =>
        supabase
          .from("player_game_states")
          .update({
            bingo_card: shuffleBingoCard(room.bingo_size),
            completed_lines: 0,
            total_score: 0,
            is_finished: false,
          })
          .eq("id", player.id)
      )
    );
    const stateError = results.find(({ error }) => error)?.error;
    if (stateError) {
      setBusy(false);
      setMessage(stateError.message);
      return;
    }
    const { error } = await supabase
      .from("rooms")
      .update({
        status: "active",
        started_at: new Date().toISOString(),
        turn_order: turnOrder,
        current_turn_index: 0,
        called_numbers: [],
        turn_expires_at: turnOrder.length ? new Date(Date.now() + 20000).toISOString() : null,
      })
      .eq("id", room.id);
    setBusy(false);
    setMessage(error ? error.message : "Cards reshuffled and game restarted.");
  }

  const currentPlayerId = room.turn_order?.[room.current_turn_index];
  const activeCount = players.filter((player) => !player.is_spectator && !player.is_finished).length;
  const playerCount = players.filter((player) => !player.is_spectator).length;
  const spectatorCount = players.length - playerCount;

  return (
    <section className="flex w-full flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl text-ink">Bingo control room</h2>
          <p className="text-sm text-ink/55">
            Room <span className="font-mono font-semibold text-ink">{roomCode}</span> · {playerCount} players · {activeCount} active · {spectatorCount} spectators
          </p>
        </div>
        <span className={`text-xs font-semibold uppercase tracking-wide ${liveStatus === "live" ? "text-tile-correct" : "text-ink/45"}`}>
          {liveStatus === "live" ? "● Live" : liveStatus === "error" ? "● Error" : "● Connecting"}
        </span>
      </div>

      {canControl && room.status === "active" ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={skipTurn} className="rounded-lg border border-ink/20 bg-white px-4 py-2 font-semibold text-ink hover:border-accent disabled:opacity-60">
            Skip turn
          </button>
          <button type="button" disabled={busy} onClick={reshuffleAndRestart} className="rounded-lg bg-accent px-4 py-2 font-semibold text-white hover:bg-accent/90 disabled:opacity-60">
            Reshuffle & restart
          </button>
        </div>
      ) : null}
      {message ? <p className="text-sm text-ink/65" role="status">{message}</p> : null}
      <p className="rounded-lg bg-white/70 px-4 py-3 text-sm text-ink/65">
        Current turn: <strong className="text-ink">{players.find((player) => player.player_identifier === currentPlayerId)?.display_name || "Waiting for players"}</strong>
        {room.turn_expires_at ? ` · expires ${new Date(room.turn_expires_at).toLocaleTimeString()}` : ""}
      </p>

      <ol className="grid gap-4 md:grid-cols-2">
        {players.map((player) => {
          if (player.is_spectator) {
            return (
              <li key={player.id} className="rounded-xl border border-ink/10 bg-white/80 p-4">
                <p className="font-semibold text-ink">{player.display_name} · Spectating</p>
              </li>
            );
          }
          const isCurrent = player.player_identifier === currentPlayerId;
          const lines = player.completed_lines ?? countCompletedLines(player.bingo_card, room.called_numbers, room.bingo_size);
          return (
            <li key={player.id} className={`rounded-xl border p-4 ${isCurrent ? "border-accent bg-accent/10" : "border-ink/10 bg-white/80"}`}>
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-ink">{player.display_name} {isCurrent ? "· Current" : ""}</p>
                  <p className="text-xs text-ink/55">{lines}/{BINGO_WIN_LINES} lines · {player.is_finished ? "Winner" : "In play"}</p>
                </div>
                <span className="font-mono text-sm font-bold text-ink/60">{player.total_score || 0} pts</span>
              </div>
              <BingoCard card={player.bingo_card} calledNumbers={room.called_numbers} size={room.bingo_size} compact />
            </li>
          );
        })}
      </ol>
    </section>
  );
}
