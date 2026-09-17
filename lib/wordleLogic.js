/**
 * =============================================================================
 * WORDLE CORE HELPERS (variable word length)
 * =============================================================================
 */

export const MAX_ATTEMPTS = 6;

export const TILE = {
  EMPTY: "empty",
  FILLED: "filled",
  CORRECT: "correct",
  PRESENT: "present",
  ABSENT: "absent",
};

/** Level N uses words of length (4 + N): L1=5, L2=6, L3=7, ... */
export function wordLengthForLevel(level) {
  return 4 + Number(level);
}

/**
 * evaluateGuess(guess, answer)
 * Normalizes both sides to lowercase before coloring tiles.
 */
export function evaluateGuess(guess, answer) {
  const g = String(guess).trim().toLowerCase();
  const a = String(answer).trim().toLowerCase();
  const len = a.length;
  const result = Array(len).fill(TILE.ABSENT);
  const answerChars = a.split("");
  const guessChars = g.split("");
  const remaining = [...answerChars];

  for (let i = 0; i < len; i++) {
    if (guessChars[i] === answerChars[i]) {
      result[i] = TILE.CORRECT;
      remaining[i] = null;
    }
  }

  for (let i = 0; i < len; i++) {
    if (result[i] === TILE.CORRECT) continue;
    const idx = remaining.indexOf(guessChars[i]);
    if (idx !== -1) {
      result[i] = TILE.PRESENT;
      remaining[idx] = null;
    }
  }

  return result;
}

export function buildKeyboardStatus(guesses) {
  const rank = {
    [TILE.ABSENT]: 1,
    [TILE.PRESENT]: 2,
    [TILE.CORRECT]: 3,
  };
  /** @type {Record<string, string>} */
  const status = {};

  for (const { word, colors } of guesses) {
    const letters = String(word).toUpperCase();
    for (let i = 0; i < letters.length; i++) {
      const letter = letters[i];
      const color = colors[i];
      if (!status[letter] || rank[color] > rank[status[letter]]) {
        status[letter] = color;
      }
    }
  }
  return status;
}

/** Sort legacy leaderboard rows without changing the room standings rules. */
export function sortLeaderboard(rows) {
  return [...rows].sort((a, b) => {
    if (Boolean(b.solved) !== Boolean(a.solved)) {
      return Number(Boolean(b.solved)) - Number(Boolean(a.solved));
    }
    if ((b.attempts_used || 0) !== (a.attempts_used || 0)) {
      return (a.attempts_used || 0) - (b.attempts_used || 0);
    }
    return (a.completion_time_ms ?? Infinity) - (b.completion_time_ms ?? Infinity);
  });
}

/** Seconds remaining from room.started_at + duration_seconds (server clock skew ignored). */
export function secondsRemaining(startedAt, durationSeconds, now = Date.now()) {
  if (!startedAt) return durationSeconds;
  const end = new Date(startedAt).getTime() + durationSeconds * 1000;
  return Math.max(0, Math.ceil((end - now) / 1000));
}
