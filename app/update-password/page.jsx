"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";

export default function UpdatePasswordPage() {
  const [sessionReady, setSessionReady] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [updated, setUpdated] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    let cancelled = false;
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (event === "SIGNED_OUT") {
        setSessionReady(false);
      } else if (session) {
        setSessionReady(true);
      }
    });

    supabase.auth
      .getSession()
      .then(({ data, error: sessionError }) => {
        if (cancelled) return;
        if (sessionError) {
          setError(sessionError.message);
        } else {
          setSessionReady(Boolean(data.session));
        }
        setSessionChecked(true);
      })
      .catch((sessionError) => {
        if (cancelled) return;
        setError(sessionError.message || "Could not verify the recovery session.");
        setSessionChecked(true);
      });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  async function updatePassword(event) {
    event.preventDefault();
    setMessage("");
    setError("");

    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setUpdated(true);
      setMessage("Your password has been updated.");
    } catch (updateError) {
      setError(updateError.message || "Could not update the password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative flex min-h-full flex-1 flex-col items-center justify-center px-4 py-12">
      <div className="pointer-events-none absolute inset-0 bg-hero" aria-hidden />
      <section className="relative z-10 w-full max-w-md rounded-xl bg-white/90 p-6 shadow-sm">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-accent">
          Team Wordle Arena
        </p>
        <h1 className="mt-2 font-display text-3xl text-ink">Set a new password</h1>

        {!isSupabaseConfigured ? (
          <p className="mt-4 text-sm text-red-700">Configure Supabase before updating your password.</p>
        ) : !sessionChecked ? (
          <p className="mt-4 text-sm text-ink/60">Checking your recovery session…</p>
        ) : !sessionReady ? (
          <p className="mt-4 text-sm text-ink/70">
            {error || "This recovery link is invalid or expired. Request a new reset email and open its link again."}
          </p>
        ) : updated ? (
          <p className="mt-4 text-sm text-ink/70" role="status">{message}</p>
        ) : (
          <form onSubmit={updatePassword} className="mt-5 flex flex-col gap-3">
            <label className="text-sm font-medium text-ink" htmlFor="new-password">
              New password
            </label>
            <input
              id="new-password"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="rounded-lg border border-ink/15 bg-white px-4 py-3 text-ink outline-none ring-accent focus:ring-2"
            />
            <label className="text-sm font-medium text-ink" htmlFor="confirm-password">
              Confirm new password
            </label>
            <input
              id="confirm-password"
              type="password"
              required
              minLength={6}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="rounded-lg border border-ink/15 bg-white px-4 py-3 text-ink outline-none ring-accent focus:ring-2"
            />
            <button
              type="submit"
              disabled={busy}
              className="mt-2 rounded-lg bg-ink px-4 py-3 font-semibold text-white hover:bg-ink/90 disabled:opacity-60"
            >
              {busy ? "Updating…" : "Update password"}
            </button>
          </form>
        )}

        {error && sessionReady && !updated ? (
          <p className="mt-4 text-sm text-red-700" role="alert">{error}</p>
        ) : null}
        {message && !updated ? (
          <p className="mt-4 text-sm text-ink/70" role="status">{message}</p>
        ) : null}
        <Link href="/" className="mt-6 inline-block text-sm underline text-ink/60">
          {updated ? "Continue to the app" : "Back to the app"}
        </Link>
      </section>
    </main>
  );
}
