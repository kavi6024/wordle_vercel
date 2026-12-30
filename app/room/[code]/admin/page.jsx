"use client";

/**
 * /room/[code]/admin — Admin control panel + live telemetry dashboard
 */

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import AdminDashboard from "@/components/AdminDashboard";
import BingoAdminDashboard from "@/components/BingoAdminDashboard";
import CodenamesAdminDashboard from "@/components/CodenamesAdminDashboard";
import CoupAdminDashboard from "@/components/CoupAdminDashboard";
import RoomCountdown from "@/components/RoomCountdown";
import { supabase, isSupabaseConfigured, subscribeToTable } from "@/lib/supabase";
import { shuffleBingoCard } from "@/lib/bingoScoring";
import { createCodenamesBoard } from "@/lib/codenames";

export default function RoomAdminPage() {
  const { code } = useParams();
  const router = useRouter();
  const roomCode = String(code || "").toUpperCase();

  const [room, setRoom] = useState(null);
  const [profile, setProfile] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const isRoomOwner = room?.admin_id === profile?.id;

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let channel;

    async function init() {
      const { data: auth } = await supabase.auth.getSession();
      const user = auth.session?.user;
      if (!user) {
        router.replace("/login");
        return;
      }

      const { data: prof } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();

      if (!prof || prof.role !== "admin") {
        setMessage("Admin role required.");
        setLoading(false);
        return;
      }
      setProfile(prof);

      const { data: roomRow, error } = await supabase
        .from("rooms")
        .select("*")
        .eq("code", roomCode)
        .maybeSingle();

      if (error || !roomRow) {
        setMessage(error?.message || "Room not found");
        setLoading(false);
        return;
      }

      // Soft ownership check — still allow if same admin
      if (roomRow.admin_id && roomRow.admin_id !== user.id) {
        setMessage("This room belongs to another admin.");
      }

      setRoom(roomRow);
      setLoading(false);

      // Live room updates (status / started_at) — .on before .subscribe
      channel = subscribeToTable({
        channelName: `admin-room-${roomRow.id}`,
        table: "rooms",
        filter: `id=eq.${roomRow.id}`,
        onChange: (payload) => {
          if (payload.new) setRoom(payload.new);
        },
      });
    }

    init();
    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [roomCode, router]);

  const startGame = useCallback(async () => {
    if (!room || !isRoomOwner) return;
    setBusy(true);
    setMessage("");
    if (room.game_type === "coup") {
      const { data, error } = await supabase.rpc("coup_start_game", {
        p_room_id: room.id,
      });
      setBusy(false);
      if (error) {
        setMessage(error.message);
      } else {
        setRoom({ ...room, status: "active", coup_state: data });
        setMessage("Coup has begun. The first player is up.");
      }
      return;
    }
    if (room.game_type === "codenames") {
      try {
        const { data: players, error: playersError } = await supabase
          .from("player_game_states")
          .select("codenames_team, codenames_role, is_spectator")
          .eq("room_id", room.id)
          .eq("is_spectator", false);
        if (playersError) throw playersError;

        for (const team of ["red", "blue"]) {
          const members = (players || []).filter((player) => player.codenames_team === team);
          if (!members.length) throw new Error(`Assign at least one player to the ${team} team.`);
          const spymasterCount = members.filter((player) => player.codenames_role === "spymaster").length;
          if (spymasterCount !== 1) {
            throw new Error(`The ${team} team must have exactly one spymaster (currently ${spymasterCount}).`);
          }
        }

        const response = await fetch("/codenames.txt");
        if (!response.ok) throw new Error("Could not load the Codenames word list.");
        const words = (await response.text()).split(/\r?\n/);
        const board = createCodenamesBoard(words);
        const { data, error } = await supabase
          .from("rooms")
          .update({
            status: "active",
            started_at: new Date().toISOString(),
            codenames_board: board,
            codenames_turn_team: "red",
            codenames_phase: "clue",
            codenames_clue: null,
            codenames_clue_number: 0,
            codenames_guesses_remaining: 0,
            codenames_winner: null,
            turn_expires_at: room.timer_enabled
              ? new Date(Date.now() + room.duration_seconds * 1000).toISOString()
              : null,
          })
          .eq("id", room.id)
          .eq("admin_id", profile.id)
          .select("*")
          .single();
        setBusy(false);
        if (error) setMessage(error.message);
        else {
          setRoom(data);
          setMessage("Codenames started — red team goes first.");
        }
      } catch (err) {
        setBusy(false);
        setMessage(err.message || "Could not start Codenames.");
      }
      return;
    }
    if (room.game_type === "bingo") {
      const { data: players, error: playersError } = await supabase
        .from("player_game_states")
        .select("id, player_identifier")
        .eq("room_id", room.id)
        .eq("is_spectator", false);
      if (playersError) {
        setBusy(false);
        setMessage(playersError.message);
        return;
      }
      const turnOrder = (players || []).sort(() => Math.random() - 0.5).map((player) => player.player_identifier);
      const stateResults = await Promise.all(
        (players || []).map((player) =>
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
      const stateError = stateResults.find(({ error }) => error)?.error;
      if (stateError) {
        setBusy(false);
        setMessage(stateError.message);
        return;
      }
      const { data, error } = await supabase
        .from("rooms")
        .update({
          status: "active",
          started_at: new Date().toISOString(),
          turn_order: turnOrder,
          current_turn_index: 0,
          called_numbers: [],
          turn_expires_at: turnOrder.length ? new Date(Date.now() + 20000).toISOString() : null,
        })
        .eq("id", room.id)
        .eq("admin_id", profile.id)
        .select("*")
        .single();
      setBusy(false);
      if (error) setMessage(error.message);
      else {
        setRoom(data);
        setMessage("Bingo started — turns are live for everyone.");
      }
      return;
    }
    const { data, error } = await supabase
      .from("rooms")
      .update({
        status: "active",
        started_at: new Date().toISOString(),
      })
      .eq("id", room.id)
      .eq("admin_id", profile.id)
      .select("*")
      .single();
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setRoom(data);
    setMessage("Game started — all lobbies will sync via Realtime.");
  }, [isRoomOwner, profile, room]);

  const finishRoom = useCallback(async () => {
    if (!room || !isRoomOwner) return;
    setBusy(true);
    const { data, error } = await supabase
      .from("rooms")
      .update({ status: "finished" })
      .eq("id", room.id)
      .eq("admin_id", profile.id)
      .select("*")
      .single();
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setRoom(data);
  }, [isRoomOwner, profile, room]);

  if (!isSupabaseConfigured) {
    return <main className="p-8">Configure Supabase first.</main>;
  }

  if (loading) {
    return (
      <main className="flex min-h-full items-center justify-center p-8 text-ink/60">
        Loading admin for {roomCode}…
      </main>
    );
  }

  if (!room || !profile) {
    return (
      <main className="mx-auto max-w-lg p-8">
        <p className="text-red-700">{message || "Unable to open admin panel."}</p>
        <Link href="/" className="mt-4 inline-block underline">
          Back
        </Link>
      </main>
    );
  }

  return (
    <main className="relative flex min-h-full flex-1 flex-col">
      <div className="pointer-events-none absolute inset-0 bg-hero opacity-70" aria-hidden />
      <header className="relative z-10 border-b border-ink/10 bg-cream/85 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">
              Admin panel
            </p>
            <h1 className="font-display text-3xl text-ink">
              Room <span className="font-mono">{roomCode}</span>
            </h1>
            <p className="text-sm text-ink/55">
              Status: <strong>{room.status}</strong>
              {room.game_type === "coup"
                ? " · Coup · 3–6 players"
                : room.game_type === "codenames"
                ? ` · ${room.timer_enabled ? `${Math.round(room.duration_seconds / 60)} min per turn` : "No turn timer"}`
                : ` · Duration ${Math.round(room.duration_seconds / 60)} min`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {room.status === "active" && room.started_at && !["codenames", "coup"].includes(room.game_type) ? (
              <RoomCountdown
                startedAt={room.started_at}
                durationSeconds={room.duration_seconds}
                onExpire={finishRoom}
              />
            ) : null}

            {room.status === "lobby" && isRoomOwner ? (
              <button
                type="button"
                disabled={busy}
                onClick={startGame}
                className="rounded-lg bg-accent px-4 py-2.5 font-semibold text-white hover:bg-accent/90 disabled:opacity-60"
              >
                {busy ? "Starting…" : "Start Game"}
              </button>
            ) : null}

            {room.status === "active" && isRoomOwner ? (
              <button
                type="button"
                disabled={busy}
                onClick={finishRoom}
                className="rounded-lg bg-ink px-4 py-2.5 font-semibold text-white hover:bg-ink/90 disabled:opacity-60"
              >
                End room
              </button>
            ) : null}

            <Link href={`/room/${roomCode}`} className="text-sm underline text-ink/60">
              Open player view
            </Link>
            <Link href="/" className="text-sm underline text-ink/60">
              Lobby hub
            </Link>
          </div>
        </div>
      </header>

      <div className="relative z-10 mx-auto w-full max-w-6xl px-4 py-8">
        {room.status === "lobby" ? (
          <div className="mb-8 rounded-xl border border-dashed border-accent/40 bg-accent/5 px-4 py-4 text-sm text-ink/70">
            Share code <strong className="font-mono text-ink">{roomCode}</strong> with players.
            When everyone is in the lobby, click <strong>Start Game</strong>. The live game state
            syncs over Realtime WebSockets.
          </div>
        ) : null}

        {message ? <p className="mb-4 text-sm text-ink/70">{message}</p> : null}

        {room.game_type === "bingo" ? (
          <BingoAdminDashboard room={room} roomCode={roomCode} canControl={isRoomOwner} />
        ) : room.game_type === "codenames" ? (
          <CodenamesAdminDashboard
            room={room}
            roomCode={roomCode}
            canControl={isRoomOwner}
            profile={profile}
          />
        ) : room.game_type === "coup" ? (
          <CoupAdminDashboard room={room} roomCode={roomCode} />
        ) : (
          <AdminDashboard
            roomId={room.id}
            roomCode={roomCode}
            canEditWords={isRoomOwner && room.status === "lobby"}
          />
        )}
      </div>
    </main>
  );
}
