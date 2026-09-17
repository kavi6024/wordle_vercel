/**
 * =============================================================================
 * LOCAL SESSION HELPERS (guest mode)
 * =============================================================================
 * Guests are not Supabase Auth users. We store a stable UUID + display name
 * in localStorage so they can rejoin the same room tab session.
 */

const GUEST_KEY = "team_wordle_guest_v1";

function randomId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `guest-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * getGuestSession()
 * -----------------
 * Returns { id, displayName } from localStorage (or null on server / empty).
 */
export function getGuestSession() {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(GUEST_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.id) return null;
    return {
      id: String(parsed.id),
      displayName: String(parsed.displayName || "").trim() || "Guest",
    };
  } catch {
    return null;
  }
}

/**
 * saveGuestSession(displayName)
 * -----------------------------
 * Creates or updates the guest identity used as player_identifier.
 */
export function saveGuestSession(displayName) {
  const existing = getGuestSession();
  const session = {
    id: existing?.id || randomId(),
    displayName: String(displayName || "").trim().slice(0, 24) || "Guest",
  };
  localStorage.setItem(GUEST_KEY, JSON.stringify(session));
  return session;
}

export function clearGuestSession() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(GUEST_KEY);
}

/** 6-character room code like GAME99 (A–Z + 0–9, no confusing 0/O/1/I). */
export function generateRoomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return code;
}

export function normalizeRoomCode(code) {
  return String(code || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
}
