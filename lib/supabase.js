/**
 * =============================================================================
 * SUPABASE BROWSER CLIENT
 * =============================================================================
 * Shared by all Client Components. Uses the public anon key + RLS/GRANTs
 * from supabase/schema.sql (never put the service_role key here).
 *
 * Configuration belongs in:
 *   - Local:  `.env.local` (from `.env.local.example`)
 *   - Vercel: Project → Settings → Environment Variables
 */

import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** True when env vars look real (not placeholders). */
export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !String(supabaseUrl).includes("your_supabase_url_here") &&
    !String(supabaseAnonKey).includes("your_supabase_anon_key_here")
);

/**
 * Auth options keep email/password sessions in localStorage so refresh
 * survives page reloads. Guests do NOT use Auth — see lib/session.js.
 */
export const supabase = createClient(
  supabaseUrl || "https://placeholder.supabase.co",
  supabaseAnonKey || "public-anon-key-placeholder",
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

/**
 * subscribeToTable({ channelName, table, filter, onChange })
 * ----------------------------------------------------------
 * Helper that ALWAYS chains `.on(...)` BEFORE `.subscribe()`.
 * Wrong order is a common Realtime bug and silently breaks live updates.
 *
 * @returns the Realtime channel (pass to supabase.removeChannel on cleanup)
 */
export function subscribeToTable({ channelName, table, filter, onChange }) {
  const existingChannel = supabase
    .getChannels()
    .find((channel) => channel.topic === `realtime:${channelName}`);

  if (existingChannel) {
    supabase.removeChannel(existingChannel);
  }

  let builder = supabase.channel(channelName).on(
    "postgres_changes",
    {
      event: "*",
      schema: "public",
      table,
      ...(filter ? { filter } : {}),
    },
    onChange
  );

  // CRITICAL: .subscribe() must be last in the chain
  return builder.subscribe();
}
