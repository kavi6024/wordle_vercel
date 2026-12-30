"use client";

/**
 * Home / Lobby hub
 * ----------------
 * - Guests & players: join a room by code
 * - Admins: create a timed room with progressive words (5→6→7)
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import {
  getGuestSession,
  saveGuestSession,
  generateRoomCode,
  normalizeRoomCode,
} from "@/lib/session";
import { pickAnswerForLevel, MAX_LEVEL, normalizeWord } from "@/lib/words";
import { getCoupAccessToken } from "@/lib/coup";
import {
  DEFAULT_BINGO_SIZE,
  MAX_BINGO_SIZE,
  MIN_BINGO_SIZE,
  normalizeBingoSize,
} from "@/lib/bingoScoring";

export default function HomePage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [guest, setGuest] = useState(null);

  const [joinCode, setJoinCode] = useState("");
  const [joinName, setJoinName] = useState("");
  const [durationMin, setDurationMin] = useState(5);
  const [gameType, setGameType] = useState("wordle");
  const [bingoSize, setBingoSize] = useState(DEFAULT_BINGO_SIZE);
  const [codenamesTimerEnabled, setCodenamesTimerEnabled] = useState(true);
  const [codenamesTimerMin, setCodenamesTimerMin] = useState(2);
  const [message, setMessage] = useState("");
  const [joinError, setJoinError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const guestSession = getGuestSession();
    const mountTimer = window.setTimeout(() => {
      setMounted(true);
      setGuest(guestSession);
      if (guestSession?.displayName) setJoinName(guestSession.displayName);
    }, 0);

    if (!isSupabaseConfigured) {
      return () => window.clearTimeout(mountTimer);
    }

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        router.replace("/update-password");
        return;
      }
      setUser(session?.user ?? null);
    });

    supabase.auth.getSession().then(async ({ data }) => {
      const sessionUser = data.session?.user ?? null;
      setUser(sessionUser);
      if (sessionUser) {
        const { data: prof } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", sessionUser.id)
          .maybeSingle();
        setProfile(prof);
        if (prof?.email) setJoinName((current) => current || prof.email.split("@")[0]);
      }
    });
    return () => {
      window.clearTimeout(mountTimer);
      sub.subscription.unsubscribe();
    };
  }, [router]);

  const isAdmin = profile?.role === "admin";

  async function createRoom(e) {
    e.preventDefault();
    if (!user || !isAdmin) {
      setMessage("Only registered admins can create rooms. Sign in as admin.");
      return;
    }
    setBusy(true);
    setMessage("");

    try {
      let code = generateRoomCode();
      // Retry a couple times on rare unique collisions
      let room = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        const { data, error } = await supabase
          .from("rooms")
          .insert({
            code,
            admin_id: user.id,
            status: "lobby",
            game_type: gameType,
            bingo_size: gameType === "bingo" ? normalizeBingoSize(bingoSize) : DEFAULT_BINGO_SIZE,
            duration_seconds: gameType === "codenames"
              ? (codenamesTimerEnabled ? Math.max(60, Number(codenamesTimerMin) * 60) : 300)
              : Math.max(60, Number(durationMin) * 60),
            timer_enabled: gameType === "codenames" ? codenamesTimerEnabled : false,
          })
          .select("*")
          .single();

        if (!error) {
          room = data;
          break;
        }
        if (error.code === "23505") {
          code = generateRoomCode();
          continue;
        }
        throw error;
      }
      if (!room) throw new Error("Could not allocate a unique room code.");

      if (gameType === "wordle") {
        const words = [];
        for (let level = 1; level <= MAX_LEVEL; level++) {
          words.push({
            room_id: room.id,
            level,
            target_word: normalizeWord(pickAnswerForLevel(level, room.id)),
          });
        }
        const { error: wErr } = await supabase.from("room_words").insert(words);
        if (wErr) throw wErr;
      }

      router.push(`/room/${room.code}/admin`);
    } catch (err) {
      console.error(err);
      setMessage(err.message || "Failed to create room");
    } finally {
      setBusy(false);
    }
  }

  async function joinRoom(e) {
    e.preventDefault();
    setJoinError("");
    const code = normalizeRoomCode(joinCode);
    const name = joinName.trim().slice(0, 24);
    if (code.length !== 6) {
      setJoinError("Enter a 6-character room code.");
      return;
    }
    if (!name) {
      setJoinError("Enter a display name.");
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      if (!user) saveGuestSession(name);

      const { data: room, error } = await supabase
        .from("rooms")
        .select("*")
        .eq("code", code)
        .maybeSingle();

      if (error) {
        setJoinError(error.message || "Could not find that room.");
        return;
      }
      if (!room) {
        setJoinError("Room not found. Check the code.");
        return;
      }
      if (room.status === "finished") {
        setJoinError("That room has already finished.");
        return;
      }

      const playerIdentifier = user?.id || getGuestSession()?.id || saveGuestSession(name).id;

      let upsertErr;
      if (room.game_type === "coup") {
        const { error: joinErrorResponse } = await supabase.rpc("coup_join_room", {
          p_room_id: room.id,
          p_player_identifier: playerIdentifier,
          p_display_name: name,
          p_access_token: user ? null : getCoupAccessToken(room.id, playerIdentifier, true),
        });
        upsertErr = joinErrorResponse;
      } else {
        const { error: joinErrorResponse } = await supabase.from("player_game_states").upsert(
          {
            room_id: room.id,
            player_identifier: playerIdentifier,
            display_name: name,
            current_level: 1,
            total_score: 0,
            is_finished: false,
            is_spectator: room.status === "active",
            guesses_json: { levels: {} },
            codenames_team: room.game_type === "codenames" ? null : undefined,
            codenames_role: "operative",
          },
          { onConflict: "room_id,player_identifier", ignoreDuplicates: true }
        );
        upsertErr = joinErrorResponse;
      }
      if (upsertErr) {
        setJoinError(upsertErr.message || "Could not join the room.");
        return;
      }

      router.push(`/room/${code}`);
    } catch (err) {
      console.error(err);
      setJoinError(err.message || "Could not join room");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await supabase.auth.signOut();
    setProfile(null);
    setUser(null);
  }

  if (!isSupabaseConfigured) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <h1 className="font-display text-3xl text-ink">Team Wordle Arena</h1>
        <p className="mt-3 text-ink/70">
          Missing env vars. Copy <code>.env.local.example</code> to{" "}
          <code>.env.local</code> and add your Supabase URL + anon key. Run{" "}
          <code>supabase/schema.sql</code> in the SQL Editor.
        </p>
      </main>
    );
  }

  return (
    <main className="relative flex min-h-full flex-1 flex-col">
      <div className="pointer-events-none absolute inset-0 bg-hero" aria-hidden />
      <header className="relative z-10 border-b border-ink/10 bg-cream/80 backdrop-blur">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-3">
          <h1 className="font-display text-2xl text-ink">Team Games Arena</h1>
          <div className="flex items-center gap-3 text-sm">
            {user ? (
              <>
                <span className="text-ink/60">
                  {profile?.email || user.email}
                  {isAdmin ? (
                    <span className="ml-2 rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-accent">
                      Admin
                    </span>
                  ) : null}
                </span>
                <button type="button" onClick={signOut} className="underline text-ink/70">
                  Sign out
                </button>
              </>
            ) : (
              <>
                <span className="text-ink/55">
                  {mounted && guest ? `Guest: ${guest.displayName}` : "Not signed in"}
                </span>
                <Link href="/login" className="font-semibold text-accent underline">
                  Login
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="relative z-10 mx-auto grid w-full max-w-5xl gap-8 px-4 py-10 md:grid-cols-2">
        <section className="rounded-2xl border border-ink/10 bg-white/80 p-6 shadow-sm">
          <h2 className="font-display text-xl text-ink">Join a room</h2>
          <p className="mt-1 text-sm text-ink/55">
            Enter the 6-character code from your admin (e.g. GAME99).
          </p>
          <form onSubmit={joinRoom} className="mt-5 flex flex-col gap-3">
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              maxLength={6}
              placeholder="ROOM CODE"
              className="rounded-lg border border-ink/15 bg-white px-4 py-3 font-mono text-lg tracking-widest text-ink outline-none ring-accent focus:ring-2"
            />
            {joinError ? (
              <p className="text-sm font-medium text-red-500" role="alert">
                {joinError}
              </p>
            ) : null}
            <input
              value={joinName}
              onChange={(e) => setJoinName(e.target.value)}
              maxLength={24}
              placeholder="Your display name"
              className="rounded-lg border border-ink/15 bg-white px-4 py-3 text-ink outline-none ring-accent focus:ring-2"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-ink px-4 py-3 font-semibold text-white hover:bg-ink/90 disabled:opacity-60"
            >
              {busy ? "Joining…" : "Join room"}
            </button>
          </form>
        </section>

        <section className="rounded-2xl border border-ink/10 bg-white/80 p-6 shadow-sm">
          <h2 className="font-display text-xl text-ink">Create a room</h2>
          <p className="mt-1 text-sm text-ink/55">
            Host Wordle, Bingo, Codenames, or a bluff-filled Coup room.
          </p>
          {isAdmin ? (
            <form onSubmit={createRoom} className="mt-5 flex flex-col gap-3">
              <label className="text-sm font-medium text-ink" htmlFor="game-type">
                Game mode
              </label>
              <select
                id="game-type"
                value={gameType}
                onChange={(e) => setGameType(e.target.value)}
                className="rounded-lg border border-ink/15 bg-white px-4 py-3 text-ink outline-none ring-accent focus:ring-2"
              >
                <option value="wordle">Wordle</option>
                <option value="bingo">Custom Bingo</option>
                <option value="codenames">Codenames</option>
                <option value="coup">Coup</option>
              </select>
              {gameType === "codenames" ? (
                <>
                  <label className="text-sm font-medium text-ink">Turn timer</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCodenamesTimerEnabled(false)}
                      className={`rounded-lg border px-3 py-2 text-sm font-semibold ${
                        !codenamesTimerEnabled
                          ? "border-accent bg-accent/10 text-accent"
                          : "border-ink/15 bg-white text-ink"
                      }`}
                    >
                      No timer
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodenamesTimerEnabled(true)}
                      className={`rounded-lg border px-3 py-2 text-sm font-semibold ${
                        codenamesTimerEnabled
                          ? "border-accent bg-accent/10 text-accent"
                          : "border-ink/15 bg-white text-ink"
                      }`}
                    >
                      Timer
                    </button>
                  </div>
                  {codenamesTimerEnabled ? (
                    <>
                      <label className="text-sm font-medium text-ink" htmlFor="codenames-timer">
                        Minutes per turn
                      </label>
                      <input
                        id="codenames-timer"
                        type="number"
                        min={1}
                        max={60}
                        value={codenamesTimerMin}
                        onChange={(e) => setCodenamesTimerMin(e.target.value)}
                        className="rounded-lg border border-ink/15 bg-white px-4 py-3 text-ink outline-none ring-accent focus:ring-2"
                      />
                    </>
                  ) : null}
                  <p className="text-xs text-ink/50">
                    The timer applies to each turn, not the full game.
                  </p>
                </>
              ) : null}
              {gameType === "bingo" ? (
                <>
                  <label className="text-sm font-medium text-ink" htmlFor="bingo-size">
                    Bingo grid size
                  </label>
                  <input
                    id="bingo-size"
                    type="number"
                    min={MIN_BINGO_SIZE}
                    max={MAX_BINGO_SIZE}
                    value={bingoSize}
                    onChange={(e) => setBingoSize(e.target.value)}
                    className="rounded-lg border border-ink/15 bg-white px-4 py-3 text-ink outline-none ring-accent focus:ring-2"
                  />
                  <p className="text-xs text-ink/50">
                    Each player gets a {bingoSize}×{bingoSize} card numbered 1–{Number(bingoSize) * Number(bingoSize)}.
                  </p>
                </>
              ) : null}
              {gameType !== "codenames" && gameType !== "coup" ? (
                <>
                  <label className="text-sm font-medium text-ink" htmlFor="duration">
                    Duration (minutes)
                  </label>
                  <input
                    id="duration"
                    type="number"
                    min={1}
                    max={60}
                    value={durationMin}
                    onChange={(e) => setDurationMin(e.target.value)}
                    className="rounded-lg border border-ink/15 bg-white px-4 py-3 text-ink outline-none ring-accent focus:ring-2"
                  />
                </>
              ) : null}
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-accent px-4 py-3 font-semibold text-white hover:bg-accent/90 disabled:opacity-60"
              >
                {busy ? "Creating…" : "Create room & open admin"}
              </button>
            </form>
          ) : (
            <div className="mt-5 rounded-lg bg-ink/5 px-4 py-4 text-sm text-ink/70">
              <p>
                You need an <strong>admin</strong> account to host.{" "}
                <Link href="/login" className="font-semibold text-accent underline">
                  Register as admin
                </Link>
                , or run this in SQL after signup:
              </p>
              <pre className="mt-2 overflow-x-auto rounded bg-ink/90 p-2 text-xs text-cream">
                {`update profiles set role = 'admin' where email = 'you@email.com';`}
              </pre>
            </div>
          )}
        </section>
      </div>

      {message ? (
        <p className="relative z-10 mx-auto max-w-5xl px-4 pb-10 text-sm text-red-700" role="status">
          {message}
        </p>
      ) : null}
    </main>
  );
}
