"use client";

import { useEffect, useState } from "react";
import { supabase, subscribeToTable } from "@/lib/supabase";

export default function CoupAdminDashboard({ room, roomCode }) {
  const [players, setPlayers] = useState([]);

  useEffect(() => {
    if (!room?.id) return;
    let channel;

    async function loadPlayers() {
      const { data, error } = await supabase
        .from("player_game_states")
        .select("id, display_name, is_spectator")
        .eq("room_id", room.id);
      if (error) {
        console.error(error);
        return;
      }
      setPlayers(data || []);
      channel = subscribeToTable({
        channelName: `coup-admin-players-${room.id}`,
        table: "player_game_states",
        filter: `room_id=eq.${room.id}`,
        onChange: (payload) => {
          setPlayers((current) => {
            if (payload.eventType === "DELETE") {
              return current.filter((player) => player.id !== payload.old.id);
            }
            const next = [...current];
            const index = next.findIndex((player) => player.id === payload.new.id);
            const updated = {
              id: payload.new.id,
              display_name: payload.new.display_name,
              is_spectator: payload.new.is_spectator,
            };
            if (index >= 0) next[index] = updated;
            else next.push(updated);
            return next;
          });
        },
      });
    }

    loadPlayers();
    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [room?.id]);

  const participants = players.filter((player) => !player.is_spectator);

  return (
    <section className="grid gap-6 lg:grid-cols-[1fr_0.8fr]">
      <div className="rounded-2xl border border-amber-900/10 bg-white/85 p-6 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-800">The court is in session</p>
        <h2 className="mt-2 font-display text-2xl text-ink">
          {room.status === "lobby" ? "Gather your players" : room.status === "finished" ? "The Coup is over" : "Coup in progress"}
        </h2>
        <p className="mt-2 max-w-xl text-sm leading-6 text-ink/65">
          Deal two hidden influences and two coins to each player. Bluff your way through the court,
          call out a lie, and be the last player with influence.
        </p>
        {room.status === "lobby" ? (
          <p className="mt-5 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">
            Share <strong className="font-mono tracking-widest">{roomCode}</strong>. Coup is built for
            3–6 players; start the game when everyone has joined.
          </p>
        ) : null}
        <div className="mt-5 grid grid-cols-3 gap-2 text-center">
          {[
            ["01", "Claim"],
            ["02", "Challenge"],
            ["03", "Survive"],
          ].map(([number, label]) => (
            <div key={number} className="rounded-xl border border-amber-900/10 bg-[#fbf8f0] px-2 py-3">
              <span className="font-mono text-xs font-bold text-amber-800">{number}</span>
              <p className="mt-1 text-sm font-semibold text-ink">{label}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-ink/10 bg-white/85 p-6 shadow-sm">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-ink/45">Room roster</p>
            <h3 className="mt-1 font-display text-xl text-ink">{participants.length} player{participants.length === 1 ? "" : "s"}</h3>
          </div>
          {room.status === "lobby" ? (
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${
              participants.length >= 3 && participants.length <= 6
                ? "bg-emerald-100 text-emerald-800"
                : "bg-amber-100 text-amber-900"
            }`}>
              {participants.length < 3 ? `${3 - participants.length} more needed` : participants.length > 6 ? "Too many players" : "Ready"}
            </span>
          ) : null}
        </div>
        <ol className="mt-4 flex flex-col gap-2">
          {participants.map((player, index) => (
            <li key={player.id} className="flex items-center gap-3 rounded-xl bg-[#fbf8f0] px-3 py-2.5">
              <span className="grid size-8 place-items-center rounded-full bg-amber-900 text-xs font-bold text-amber-50">{index + 1}</span>
              <span className="font-semibold text-ink">{player.display_name}</span>
            </li>
          ))}
          {players.length === 0 ? <li className="text-sm text-ink/45">Waiting for players to join…</li> : null}
        </ol>
        {room.status !== "lobby" ? (
          <p className="mt-4 text-xs text-ink/45">Your influence is private. Players see only their own cards.</p>
        ) : null}
      </div>
    </section>
  );
}
