"use client";

/**
 * /login — Dual entry:
 *   1) Guest: display name → localStorage session → join/create hub
 *   2) Registered: email/password (Supabase Auth) with optional admin signup
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { saveGuestSession } from "@/lib/session";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState("guest"); // guest | login | signup
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [asAdmin, setAsAdmin] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const hasRecoveryCallback =
      new URLSearchParams(window.location.search).has("code") ||
      new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery";
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        router.replace("/update-password");
      } else if (event === "SIGNED_IN" && session && !hasRecoveryCallback) {
        router.replace("/");
      }
    });

    supabase.auth.getSession().then(({ data }) => {
      if (data.session && !hasRecoveryCallback) router.replace("/");
    });

    return () => sub.subscription.unsubscribe();
  }, [router]);

  async function continueAsGuest(e) {
    e.preventDefault();
    const name = displayName.trim();
    if (!name) {
      setMessage("Enter a display name to continue as guest.");
      return;
    }
    saveGuestSession(name);
    router.push("/");
  }

  async function handleAuth(e) {
    e.preventDefault();
    if (!isSupabaseConfigured) {
      setMessage("Add Supabase keys to .env.local first.");
      return;
    }
    setBusy(true);
    setMessage("");

    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { role: asAdmin ? "admin" : "player" },
          },
        });
        if (error) throw error;

        // Ensure profile row exists (trigger usually handles this)
        if (data.user) {
          await supabase.from("profiles").upsert({
            id: data.user.id,
            email: data.user.email,
            role: asAdmin ? "admin" : "player",
          });
        }

        setMessage(
          data.session
            ? "Account created — you're signed in."
            : "Check your email to confirm, then sign in."
        );
        if (data.session) router.push("/");
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        router.push("/");
      }
    } catch (err) {
      setMessage(err.message || "Auth failed");
    } finally {
      setBusy(false);
    }
  }

  async function sendPasswordRecovery(e) {
    e.preventDefault();
    setBusy(true);
    setMessage("");

    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/update-password`,
      });
      if (error) throw error;
      setMessage("If an account exists for that email, a password reset link has been sent.");
    } catch (err) {
      setMessage(err.message || "Could not send the password reset email.");
    } finally {
      setBusy(false);
    }
  }

  if (!isSupabaseConfigured) {
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <h1 className="font-display text-3xl text-ink">Configure Supabase</h1>
        <p className="mt-3 text-ink/70">
          Copy <code className="rounded bg-ink/5 px-1">.env.local.example</code> →{" "}
          <code className="rounded bg-ink/5 px-1">.env.local</code> and paste your
          Project URL + anon key.
        </p>
      </main>
    );
  }

  return (
    <main className="relative flex min-h-full flex-1 flex-col items-center justify-center px-4 py-12">
      <div className="pointer-events-none absolute inset-0 bg-hero" aria-hidden />
      <div className="relative z-10 w-full max-w-md">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-accent">
          Team Wordle Arena
        </p>
        <h1 className="mt-2 font-display text-4xl tracking-tight text-ink">Sign in</h1>
        <p className="mt-2 text-sm text-ink/60">
          Play as a guest, or register for admin room controls.
        </p>

        <div className="mt-6 flex gap-2 rounded-lg bg-ink/5 p-1">
          {[
            ["guest", "Guest"],
            ["login", "Sign in"],
            ["signup", "Register"],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setMode(id);
                setMessage("");
              }}
              className={`flex-1 rounded-md px-3 py-2 text-sm font-semibold transition ${
                mode === id ? "bg-white text-ink shadow-sm" : "text-ink/55 hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {mode === "guest" ? (
          <form onSubmit={continueAsGuest} className="mt-6 flex flex-col gap-3">
            <label className="text-sm font-medium text-ink" htmlFor="guest-name">
              Display name
            </label>
            <input
              id="guest-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={24}
              className="rounded-lg border border-ink/15 bg-white px-4 py-3 text-ink outline-none ring-accent focus:ring-2"
              placeholder="e.g. Alex"
              autoFocus
            />
            <button
              type="submit"
              className="rounded-lg bg-ink px-4 py-3 font-semibold text-white hover:bg-ink/90"
            >
              Continue as guest
            </button>
          </form>
        ) : mode === "reset" ? (
          <form onSubmit={sendPasswordRecovery} className="mt-6 flex flex-col gap-3">
            <label className="text-sm font-medium text-ink" htmlFor="recovery-email">
              Email
            </label>
            <input
              id="recovery-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded-lg border border-ink/15 bg-white px-4 py-3 text-ink outline-none ring-accent focus:ring-2"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-ink px-4 py-3 font-semibold text-white hover:bg-ink/90 disabled:opacity-60"
            >
              {busy ? "Sending…" : "Send password reset link"}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setMessage("");
              }}
              className="text-sm underline text-ink/60"
            >
              Back to sign in
            </button>
          </form>
        ) : (
          <form onSubmit={handleAuth} className="mt-6 flex flex-col gap-3">
            <label className="text-sm font-medium text-ink" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded-lg border border-ink/15 bg-white px-4 py-3 text-ink outline-none ring-accent focus:ring-2"
            />
            <label className="text-sm font-medium text-ink" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="rounded-lg border border-ink/15 bg-white px-4 py-3 text-ink outline-none ring-accent focus:ring-2"
            />
            {mode === "signup" ? (
              <label className="flex items-center gap-2 text-sm text-ink/80">
                <input
                  type="checkbox"
                  checked={asAdmin}
                  onChange={(e) => setAsAdmin(e.target.checked)}
                />
                Register as <strong>admin</strong> (can create rooms)
              </label>
            ) : null}
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-ink px-4 py-3 font-semibold text-white hover:bg-ink/90 disabled:opacity-60"
            >
              {busy ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in"}
            </button>
            {mode === "login" ? (
              <button
                type="button"
                onClick={() => {
                  setMode("reset");
                  setMessage("");
                }}
                className="text-sm underline text-ink/60"
              >
                Forgot password?
              </button>
            ) : null}
          </form>
        )}

        {message ? (
          <p className="mt-4 text-sm text-ink/70" role="status">
            {message}
          </p>
        ) : null}

        <p className="mt-6 text-center text-sm text-ink/50">
          <Link href="/" className="underline hover:text-ink">
            Back to lobby
          </Link>
        </p>
      </div>
    </main>
  );
}
