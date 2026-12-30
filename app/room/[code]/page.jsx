"use client";

/**
 * /room/[code] — Player game view
 * --------------------------------
 * Lobby waits for room.status === 'active' via Realtime.
 * Then progressive Wordle (5→6→7) with live score sync.
 *
 * Realtime rule: always `.on(...).subscribe()` — never subscribe first.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import WordleEngine from "@/components/WordleEngine";
import BingoEngine from "@/components/BingoEngine";
import CodenamesEngine from "@/components/CodenamesEngine";
import CoupEngine from "@/components/CoupEngine";
import RoomCountdown from "@/components/RoomCountdown";
import { supabase, isSupabaseConfigured, subscribeToTable } from "@/lib/supabase";
import { getGuestSession } from "@/lib/session";
import {
  MAX_ATTEMPTS,
  wordLengthForLevel,
  secondsRemaining,
} from "@/lib/wordleLogic";
import { sortPlayersByScore } from "@/lib/scoring";
import { normalizeWord, MAX_LEVEL } from "@/lib/words";
import {
  CODENAMES_TEAM_CARD_COUNTS,
  getCodenamesTeamScore,
} from "@/lib/codenames";
import { getCoupAccessToken } from "@/lib/coup";

export default function RoomPlayerPage() {
  const { code } = useParams();
  const router = useRouter();
  const roomCode = String(code || "").toUpperCase();

  const [room, setRoom] = useState(null);
  const [wordsByLevel, setWordsByLevel] = useState({});
  const [stateRow, setStateRow] = useState(null);
  const [standings, setStandings] = useState([]);
  const [coupView, setCoupView] = useState(null);
  const [playerId, setPlayerId] = useState(null);
  const [displayName, setDisplayName] = useState("");

  const [currentGuess, setCurrentGuess] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [shakeRow, setShakeRow] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState("");

  const level = stateRow?.current_level || 1;
  const wordLength = wordLengthForLevel(level);
  const targetWord = wordsByLevel[level] || "";
  const codenamesTeamScores = useMemo(
    () => ({
      red: getCodenamesTeamScore(room?.codenames_board, "red"),
      blue: getCodenamesTeamScore(room?.codenames_board, "blue"),
    }),
    [room?.codenames_board]
  );
  const levelData = stateRow?.guesses_json?.levels?.[String(level)] || {
    guesses: [],
    solved: false,
    attempts: 0,
  };
  const guesses = useMemo(() => levelData.guesses || [], [levelData.guesses]);
  const gameLocked =
    !room ||
    room.status !== "active" ||
    stateRow?.is_spectator ||
    stateRow?.is_finished ||
    secondsRemaining(room?.started_at, room?.duration_seconds) <= 0;

  // Resolve identity (auth user OR guest)
  useEffect(() => {
    async function resolveIdentity() {
      const { data } = await supabase.auth.getSession();
      if (data.session?.user) {
        setPlayerId(data.session.user.id);
        setDisplayName(data.session.user.email?.split("@")[0] || "Player");
        return;
      }
      const guest = getGuestSession();
      if (!guest) {
        router.replace("/login");
        return;
      }
      setPlayerId(guest.id);
      setDisplayName(guest.displayName);
    }
    if (isSupabaseConfigured) resolveIdentity();
  }, [router]);

  // Load room + words + player state; subscribe to room + standings
  useEffect(() => {
    if (!playerId || !isSupabaseConfigured) return;

    let roomChannel;
    let standingsChannel;
    let cancelled = false;

    async function bootstrap() {
      setLoading(true);
      setError("");

      const { data: roomRow, error: roomErr } = await supabase
        .from("rooms")
        .select("*")
        .eq("code", roomCode)
        .maybeSingle();

      if (roomErr || !roomRow) {
        setError(roomErr?.message || "Room not found");
        setLoading(false);
        return;
      }
      if (cancelled) return;
      setRoom(roomRow);

      const { data: words } = await supabase
        .from("room_words")
        .select("level, target_word")
        .eq("room_id", roomRow.id);

      const map = {};
      for (const w of words || []) {
        map[w.level] = normalizeWord(w.target_word);
      }
      setWordsByLevel(map);

      const { data: myState, error: stErr } = await supabase
        .from("player_game_states")
        .select("*")
        .eq("room_id", roomRow.id)
        .eq("player_identifier", playerId)
        .maybeSingle();

      if (stErr) {
        setError(stErr.message);
        setLoading(false);
        return;
      }

      if (!myState) {
        setError("You have not joined this room yet. Go back to the lobby.");
        setLoading(false);
        return;
      }
      setStateRow(myState);
      if (myState.display_name) setDisplayName(myState.display_name);

      if (roomRow.game_type === "coup" && roomRow.status !== "lobby") {
        const { data: privateView, error: coupError } = await supabase.rpc("coup_get_state", {
          p_room_id: roomRow.id,
          p_player_identifier: playerId,
          p_access_token: getCoupAccessToken(roomRow.id, playerId),
        });
        if (coupError) {
          setError(coupError.message);
          setLoading(false);
          return;
        }
        setCoupView(privateView);
      }

      const { data: allPlayers } = await supabase
        .from("player_game_states")
        .select("id, display_name, current_level, total_score, is_finished, is_spectator, codenames_team, codenames_role")
        .eq("room_id", roomRow.id);
      setStandings(sortPlayersByScore(allPlayers || []));

      // Realtime: room status / start time (handlers BEFORE subscribe)
      roomChannel = subscribeToTable({
        channelName: `room-${roomRow.id}`,
        table: "rooms",
        filter: `id=eq.${roomRow.id}`,
        onChange: (payload) => {
          if (payload.new) {
            setRoom(payload.new);
            if (roomRow.game_type === "coup" && payload.new.status !== "lobby") {
              supabase.rpc("coup_get_state", {
                p_room_id: roomRow.id,
                p_player_identifier: playerId,
                p_access_token: getCoupAccessToken(roomRow.id, playerId),
              }).then(({ data, error: coupError }) => {
                if (coupError) {
                  setStatusMsg(coupError.message);
                } else {
                  setCoupView(data);
                }
              });
            }
          }
        },
      });

      standingsChannel = subscribeToTable({
        channelName: `standings-${roomRow.id}`,
        table: "player_game_states",
        filter: `room_id=eq.${roomRow.id}`,
        onChange: (payload) => {
          setStandings((prev) => {
            let next = [...prev];
            const row = payload.new || payload.old;
            if (payload.eventType === "DELETE") {
              return sortPlayersByScore(next.filter((r) => r.id !== payload.old.id));
            }
            const i = next.findIndex((r) => r.id === row.id);
            const slim = {
              id: payload.new.id,
              display_name: payload.new.display_name,
              current_level: payload.new.current_level,
              total_score: payload.new.total_score,
              is_finished: payload.new.is_finished,
              is_spectator: payload.new.is_spectator,
            };
            if (i >= 0) next[i] = slim;
            else next.push(slim);

            // Keep our full state row fresh too
            if (payload.new.player_identifier === playerId) {
              setStateRow(payload.new);
            }
            return sortPlayersByScore(next);
          });
        },
      });

      setLoading(false);
    }

    bootstrap();
    return () => {
      cancelled = true;
      if (roomChannel) supabase.removeChannel(roomChannel);
      if (standingsChannel) supabase.removeChannel(standingsChannel);
    };
  }, [playerId, roomCode]);

  const persistState = useCallback(
    async (patch) => {
      if (!stateRow?.id) return null;
      const { data, error: upErr } = await supabase
        .from("player_game_states")
        .update(patch)
        .eq("id", stateRow.id)
        .select("*")
        .single();
      if (upErr) {
        console.error(upErr);
        setStatusMsg(upErr.message);
        return null;
      }
      setStateRow(data);
      return data;
    },
    [stateRow]
  );

  const finishPlayer = useCallback(
    async (reason) => {
      setStatusMsg(reason);
      await persistState({ is_finished: true });
    },
    [persistState]
  );

  const onTimerExpire = useCallback(() => {
    if (stateRow && !stateRow.is_spectator && !stateRow.is_finished) {
      finishPlayer("Time is up!");
    }
  }, [finishPlayer, stateRow]);

  const onBingoRoomChange = useCallback((nextRoom) => {
    if (nextRoom) setRoom(nextRoom);
  }, []);

  const onCodenamesRoomChange = useCallback((nextRoom) => {
    if (nextRoom) setRoom(nextRoom);
  }, []);

  const onCoupViewChange = useCallback((nextView) => {
    if (nextView) {
      setCoupView(nextView);
      if (nextView.state) {
        setRoom((current) => current ? { ...current, coup_state: nextView.state } : current);
      }
    }
  }, []);

  async function leaveLobby() {
    if (!room?.id || !playerId || leaving) return;
    setLeaving(true);
    setLeaveError("");

    try {
      const { error: leaveErrorResponse } = await supabase.rpc("leave_room", {
        p_room_id: room.id,
        p_player_identifier: playerId,
      });
      if (leaveErrorResponse) throw leaveErrorResponse;
      router.replace("/");
    } catch (leaveErrorResponse) {
      setLeaveError(leaveErrorResponse.message || "Could not leave the room.");
      setLeaving(false);
    }
  }

  if (!isSupabaseConfigured) {
    return (
      <main className="p-8">
        <p>Configure Supabase env vars first.</p>
      </main>
    );
  }

  if (loading) {
    return (
      <main className="flex min-h-full items-center justify-center p-8 text-ink/60">
        Loading room {roomCode}…
      </main>
    );
  }

  if (error) {
    return (
      <main className="mx-auto max-w-lg p-8">
        <p className="text-red-700">{error}</p>
        <Link href="/" className="mt-4 inline-block underline">
          Back to lobby
        </Link>
      </main>
    );
  }

  // ----- LOBBY -----
  if (room.status === "lobby") {
    return (
      <main className="relative flex min-h-full flex-1 flex-col items-center justify-center px-4">
        <div className="pointer-events-none absolute inset-0 bg-hero" aria-hidden />
        <div className="relative z-10 max-w-md text-center">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-accent">Lobby</p>
          <h1 className="mt-2 font-display text-4xl text-ink">{roomCode}</h1>
          <p className="mt-3 text-ink/65">
            Hi <strong>{displayName}</strong> — waiting for the admin to start the game.
            {room.game_type === "codenames"
              ? room.timer_enabled
                ? ` The timer is ${Math.round(room.duration_seconds / 60)} minutes per turn.`
                : " This game will have no turn timer."
              : room.game_type === "coup"
                ? " Coup needs 3–6 players; the admin will deal when the table is ready."
              : ` Timer will be ${Math.round(room.duration_seconds / 60)} minutes.`}
          </p>
          <p className="mt-6 text-sm text-ink/45">● Listening for live start via Realtime…</p>
          {leaveError ? (
            <p className="mt-4 text-sm font-medium text-red-700" role="alert">{leaveError}</p>
          ) : null}
          <button
            type="button"
            disabled={leaving}
            onClick={leaveLobby}
            className="mt-8 rounded-lg border border-ink/20 bg-white/80 px-4 py-2 text-sm font-semibold text-ink hover:border-accent hover:text-accent disabled:opacity-60"
          >
            {leaving ? "Leaving…" : "Leave Lobby"}
          </button>
        </div>
      </main>
    );
  }

  // ----- ACTIVE / FINISHED GAME -----
  return (
    <main className="relative flex min-h-full flex-1 flex-col">
      <div className="pointer-events-none absolute inset-0 bg-hero opacity-80" aria-hidden />
      <header className="relative z-10 border-b border-ink/10 bg-cream/80 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <h1 className="font-display text-xl text-ink">
              {roomCode} · {
                room.game_type === "bingo"
                  ? "Bingo"
                  : room.game_type === "codenames"
                    ? "Codenames"
                    : room.game_type === "coup"
                      ? "Coup"
                    : `Level ${level}/${MAX_LEVEL}`
              }
            </h1>
            <p className="text-xs text-ink/55">
              {stateRow?.is_spectator
                ? `${displayName} · Spectating`
                : room.game_type === "codenames"
                  ? `${displayName} · ${stateRow?.codenames_team || "Unassigned"} team · ${stateRow?.codenames_role || "operative"}`
                    : room.game_type === "coup"
                      ? `${displayName} · ${coupView?.state?.phase === "finished" ? "Game over" : "Coup"}`
                  : `${displayName} · ${stateRow?.total_score || 0} pts · ${
                      room.game_type === "bingo"
                        ? `${stateRow?.completed_lines || 0} lines`
                        : `${wordLength}-letter word`
                    }`}
            </p>
          </div>
          {room.status === "finished" ? (
            <span className="text-sm font-semibold text-ink/50">Finished</span>
          ) : ["codenames", "coup"].includes(room.game_type) ? null : room.status === "active" && room.started_at ? (
            <RoomCountdown
              startedAt={room.started_at}
              durationSeconds={room.duration_seconds}
              onExpire={onTimerExpire}
            />
          ) : null}
        </div>
      </header>

      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-6 lg:flex-row">
        <section className="flex flex-1 flex-col items-center gap-5">
          {stateRow?.is_spectator ? (
            <div className="rounded-lg bg-white/90 px-5 py-4 text-center text-sm text-ink">
              <p className="font-semibold">You joined after the game started.</p>
              <p className="mt-1 text-ink/60">
                {room.game_type === "codenames"
                  ? "You are spectating the live board in the operatives' view."
                  : "You are spectating and can watch the live standings."}
              </p>
            </div>
          ) : null}

          {!stateRow?.is_spectator &&
          !["codenames", "coup"].includes(room.game_type) &&
          (stateRow?.is_finished || room.status === "finished") ? (
            <div className="rounded-lg bg-white/90 px-4 py-3 text-center text-sm text-ink">
              <p className="font-semibold">{statusMsg || "Your run is over."}</p>
              <p className="mt-1 text-ink/55">Final score: {stateRow?.total_score || 0}</p>
            </div>
          ) : null}

          {room.game_type === "codenames" ? (
            <CodenamesEngine
              room={room}
              stateRow={stateRow}
              playerId={playerId}
              onRoomChange={onCodenamesRoomChange}
            />
          ) : room.game_type === "coup" ? (
            <CoupEngine
              room={room}
              playerId={playerId}
              playerState={stateRow}
              view={coupView}
              onViewChange={onCoupViewChange}
            />
          ) : !stateRow?.is_spectator && room.game_type === "bingo" ? (
            <BingoEngine
              room={room}
              stateRow={stateRow}
              playerId={playerId}
              onRoomChange={onBingoRoomChange}
            />
          ) : !stateRow?.is_spectator ? (
            <WordleEngine
              gameLocked={gameLocked}
              targetWord={targetWord}
              targetWordsByLevel={wordsByLevel}
              wordLength={wordLength}
              level={level}
              guesses={guesses}
              levelData={levelData}
              stateRow={stateRow}
              persistState={persistState}
              currentGuess={currentGuess}
              setCurrentGuess={setCurrentGuess}
              statusMsg={statusMsg}
              setStatusMsg={setStatusMsg}
              shakeRow={shakeRow}
              setShakeRow={setShakeRow}
            />
          ) : null}
        </section>

        <aside className="w-full lg:max-w-xs">
          {room.game_type === "coup" ? (
            <>
              <h2 className="font-display text-lg text-ink">At the table</h2>
              <p className="mt-1 text-xs text-ink/50">Live influence and treasury count.</p>
              <ol className="mt-3 flex flex-col gap-2">
                {(coupView?.state?.players || []).map((player) => (
                  <li key={player.id} className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm ${
                    player.id === playerId ? "bg-amber-100" : "bg-white/70"
                  } ${player.out ? "opacity-45" : ""}`}>
                    <span className="truncate pr-2">{player.name}{player.id === playerId ? " · you" : ""}</span>
                    <span className="shrink-0 font-mono font-semibold">
                      {player.out ? "out" : `${player.cards} cards · ${player.coins} ◈`}
                    </span>
                  </li>
                ))}
              </ol>
              <div className="mt-6 rounded-xl border border-ink/10 bg-white/70 p-4">
                <h3 className="font-display text-base text-ink">The objective</h3>
                <p className="mt-1 text-xs leading-5 text-ink/55">
                  Keep one influence. Bluff about your characters, challenge a lie, and eliminate every rival.
                </p>
              </div>
            </>
          ) : room.game_type === "codenames" ? (
            <>
              <h2 className="font-display text-lg text-ink">Team score</h2>
              <p className="mt-1 text-xs text-ink/50">One point per revealed team card.</p>
              <div className="mt-3 flex flex-col gap-2">
                {["red", "blue"].map((team) => (
                  <div
                    key={team}
                    className={`flex items-center justify-between rounded-lg px-3 py-3 ${
                      team === "red" ? "bg-red-100 text-red-800" : "bg-blue-100 text-blue-800"
                    }`}
                  >
                    <span className="font-semibold capitalize">
                      {team} team
                      {room.status === "finished" && room.codenames_winner === team ? " · winner" : ""}
                    </span>
                    <span className="font-mono text-lg font-bold">
                      {codenamesTeamScores[team]} / {CODENAMES_TEAM_CARD_COUNTS[team]}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              <h2 className="font-display text-lg text-ink">Standings</h2>
              <ol className="mt-3 flex flex-col gap-2">
                {standings.map((p, i) => (
                  <li
                    key={p.id}
                    className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm ${
                      p.display_name === displayName ? "bg-accent/15" : "bg-white/70"
                    }`}
                  >
                    <span>
                      <span className="mr-2 text-ink/40">{i + 1}.</span>
                      {p.display_name}
                      {p.is_spectator ? " · spectating" : ""}
                      {p.is_finished ? " · done" : ""}
                    </span>
                    <span className="font-mono font-semibold">
                      {p.is_spectator ? "Spectating" : `${p.total_score} · L${p.current_level}`}
                    </span>
                  </li>
                ))}
              </ol>
            </>
          )}
        </aside>
      </div>
    </main>
  );
}
