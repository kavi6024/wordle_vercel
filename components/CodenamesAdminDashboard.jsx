"use client";

import { useEffect, useState } from "react";
import { supabase, subscribeToTable } from "@/lib/supabase";
import {
  CODENAMES_TEAM_CARD_COUNTS,
  getCodenamesTeamScore,
} from "@/lib/codenames";

export default function CodenamesAdminDashboard({ room, roomCode, canControl, profile }) {
  const [players, setPlayers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!room?.id) return;
    let channel;

    async function load() {
      const { data, error } = await supabase
        .from("player_game_states")
        .select("id, display_name, player_identifier, codenames_team, codenames_role, is_spectator")
        .eq("room_id", room.id);
      if (!error) setPlayers(data || []);

      channel = subscribeToTable({
        channelName: `codenames-admin-pgs-${room.id}`,
        table: "player_game_states",
        filter: `room_id=eq.${room.id}`,
        onChange: (payload) => {
          setPlayers((current) => {
            if (payload.eventType === "DELETE") {
              return current.filter((player) => player.id !== payload.old.id);
            }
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

  async function joinAsAdmin(team = "red", role = "operative") {
    if (!canControl || room.status !== "lobby") return;
    setBusy(true);
    setMessage("");
    const { error } = await supabase.from("player_game_states").upsert(
      {
        room_id: room.id,
        player_identifier: profile.id,
        display_name: profile.email?.split("@")[0] || "Admin",
        codenames_team: team,
        codenames_role: role,
        is_spectator: false,
        current_level: 1,
        total_score: 0,
        is_finished: false,
        guesses_json: { levels: {} },
      },
      { onConflict: "room_id,player_identifier" }
    );
    setBusy(false);
    setMessage(error ? error.message : `Admin joined ${team} team as ${role}.`);
  }

  async function updatePlayer(player, patch) {
    if (!canControl) return;
    setBusy(true);
    setMessage("");
    const { error } = await supabase
      .from("player_game_states")
      .update(patch)
      .eq("id", player.id);
    setBusy(false);
    setMessage(error ? error.message : "Player updated.");
  }

  async function resetAssignments() {
    if (!canControl || room.status !== "lobby") return;
    setBusy(true);
    const { error } = await supabase
      .from("player_game_states")
      .update({ codenames_team: null, codenames_role: "operative" })
      .eq("room_id", room.id);
    setBusy(false);
    setMessage(error ? error.message : "Team assignments cleared.");
  }

  async function shuffleTeams() {
    if (!canControl || room.status !== "lobby") return;
    setBusy(true);
    setMessage("");
    const { data, error } = await supabase.rpc("codenames_shuffle_teams", {
      p_room_id: room.id,
    });
    setBusy(false);
    setMessage(
      error
        ? error.message
        : `${data} players assigned to balanced teams, with a random spymaster on each team.`
    );
  }

  const red = players.filter((player) => player.codenames_team === "red" && !player.is_spectator);
  const blue = players.filter((player) => player.codenames_team === "blue" && !player.is_spectator);
  const unassigned = players.filter((player) => !player.codenames_team && !player.is_spectator);
  const adminJoined = players.some((player) => player.player_identifier === profile?.id);
  const redHasSpymaster = red.some((player) => player.codenames_role === "spymaster");
  const teamScores = {
    red: getCodenamesTeamScore(room.codenames_board, "red"),
    blue: getCodenamesTeamScore(room.codenames_board, "blue"),
  };

  function PlayerRow({ player }) {
    const anotherSpymaster = players.some(
      (candidate) =>
        candidate.id !== player.id &&
        candidate.codenames_team === player.codenames_team &&
        candidate.codenames_role === "spymaster"
    );

    return (
      <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-ink/10 bg-white/80 px-3 py-2">
        <div>
          <p className="font-semibold text-ink">{player.display_name}</p>
          <p className="text-xs capitalize text-ink/50">{player.codenames_role || "operative"}</p>
        </div>
        {room.status === "lobby" ? (
          <div className="flex flex-wrap gap-1">
            {["red", "blue"].map((team) => (
              <button
                key={team}
                type="button"
                disabled={busy}
                onClick={() => updatePlayer(player, { codenames_team: team })}
                className={`rounded px-2 py-1 text-xs font-bold ${
                  team === "red"
                    ? "bg-red-100 text-red-700"
                    : "bg-blue-100 text-blue-700"
                }`}
              >
                {team}
              </button>
            ))}
            <button
              type="button"
              disabled={busy || (player.codenames_role !== "spymaster" && anotherSpymaster)}
              onClick={() =>
                updatePlayer(player, {
                  codenames_role: player.codenames_role === "spymaster" ? "operative" : "spymaster",
                })
              }
              className="rounded border border-ink/15 px-2 py-1 text-xs font-semibold text-ink"
            >
              {player.codenames_role === "spymaster" ? "Operative" : "Spymaster"}
            </button>
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl text-ink">
            {room.status === "lobby" ? "Codenames lobby" : "Codenames control room"}
          </h2>
          <p className="text-sm text-ink/55">
            Room <span className="font-mono font-semibold text-ink">{roomCode}</span> ·
            {" "}Red starts with 9 cards; Blue has 8.
          </p>
        </div>
        {room.status === "lobby" ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={shuffleTeams} className="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">
              Shuffle teams & spymasters
            </button>
            {!adminJoined ? (
              <>
                <button type="button" disabled={busy} onClick={() => joinAsAdmin("red", "operative")} className="rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white">
                  Join as Red
                </button>
                <button type="button" disabled={busy} onClick={() => joinAsAdmin("blue", "operative")} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white">
                  Join as Blue
                </button>
                <button type="button" disabled={busy || redHasSpymaster} onClick={() => joinAsAdmin("red", "spymaster")} className="rounded-lg border border-red-600 px-3 py-2 text-sm font-semibold text-red-700 disabled:opacity-50">
                  Join Red as Spymaster
                </button>
              </>
            ) : null}
            <button type="button" disabled={busy} onClick={resetAssignments} className="rounded-lg border border-ink/20 bg-white px-3 py-2 text-sm font-semibold text-ink">
              Clear assignments
            </button>
          </div>
        ) : null}
      </div>

      {message ? <p className="text-sm text-ink/65" role="status">{message}</p> : null}

      {room.status !== "lobby" ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {["red", "blue"].map((team) => (
              <div
                key={team}
                className={`flex items-center justify-between rounded-lg px-4 py-3 ${
                  team === "red" ? "bg-red-100 text-red-800" : "bg-blue-100 text-blue-800"
                }`}
              >
                <span className="font-semibold capitalize">
                  {team} team
                  {room.status === "finished" && room.codenames_winner === team ? " · winner" : ""}
                </span>
                <span className="font-mono text-lg font-bold">
                  {teamScores[team]} / {CODENAMES_TEAM_CARD_COUNTS[team]}
                </span>
              </div>
            ))}
          </div>
          <section aria-label="Codenames spectator board">
            <h3 className="font-display text-xl text-ink">Operative view</h3>
            <p className="mb-3 text-xs text-ink/50">
              Unrevealed card identities are hidden, as they are for operatives.
            </p>
            <div className="grid grid-cols-5 gap-2 sm:gap-3">
              {(room.codenames_board || []).map((card, index) => {
                let colors = "border-ink/15 bg-[#dfd4ba] text-ink";
                if (card.revealed) {
                  if (card.type === "red") colors = "border-red-900/20 bg-red-600 text-white";
                  else if (card.type === "blue") colors = "border-blue-900/20 bg-blue-600 text-white";
                  else if (card.type === "assassin") colors = "border-black bg-black text-white";
                  else colors = "border-stone-500/20 bg-stone-400 text-white";
                }

                return (
                  <div
                    key={`${card.word}-${index}`}
                    className={`flex aspect-[1.28] min-h-14 items-center justify-center rounded-lg border px-1 text-center text-[clamp(0.55rem,1.8vw,0.95rem)] font-bold uppercase leading-tight shadow-sm ${colors}`}
                  >
                    {card.word}
                  </div>
                );
              })}
            </div>
          </section>
        </>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <TeamPanel title="Red team" teamClass="border-red-500/40 bg-red-50/70" players={red} />
        <TeamPanel title="Blue team" teamClass="border-blue-500/40 bg-blue-50/70" players={blue} />
        <TeamPanel title="Unassigned" teamClass="border-ink/10 bg-white/70" players={unassigned} />
      </div>
    </section>
  );

  function TeamPanel({ title, teamClass, players }) {
    return (
      <section className={`rounded-xl border p-4 ${teamClass}`}>
        <h3 className="font-display text-lg text-ink">{title}</h3>
        <p className="mb-3 text-xs text-ink/50">{players.length} players</p>
        <ul className="flex flex-col gap-2">
          {players.map((player) => <PlayerRow key={player.id} player={player} />)}
          {!players.length ? <li className="text-sm text-ink/40">No players assigned</li> : null}
        </ul>
      </section>
    );
  }
}
