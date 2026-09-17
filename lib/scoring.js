/**
 * =============================================================================
 * SCORING — cumulative points derived from a level's stored guess state
 * =============================================================================
 * Unique green position = +2
 * Unique yellow letter  = +1
 * Solved word           = +5 bonus
 */

import { TILE } from "@/lib/wordleLogic";

/**
 * scoreGuess(guesses, solved, targetWord)
 * --------------------------
 * @param {{word: string, colors: string[]}[]} guesses - all guesses for one level
 * @param {boolean} solved  - true when the guess matches the target word
 * @param {string} targetWord - target used to reconcile duplicate letters
 * @returns {{ points: number, yellow: number, green: number, bonus: number }}
 */
export function scoreGuess(guesses, solved, targetWord = "") {
  const greenPositions = new Set();
  const yellowLetters = new Set();
  const greenCounts = new Map();
  const targetCounts = new Map();
  const normalizedTarget = String(targetWord || "").trim().toLowerCase();

  for (const letter of normalizedTarget) {
    targetCounts.set(letter, (targetCounts.get(letter) || 0) + 1);
  }

  for (const guess of guesses || []) {
    const word = String(guess?.word || "").toLowerCase();
    for (let index = 0; index < (guess?.colors || []).length; index += 1) {
      const color = guess.colors[index];
      if (color === TILE.CORRECT) {
        if (!greenPositions.has(index)) {
          greenPositions.add(index);
          const letter = normalizedTarget[index] || word[index];
          greenCounts.set(letter, (greenCounts.get(letter) || 0) + 1);
        }
      }
      if (color === TILE.PRESENT && word[index]) {
        yellowLetters.add(word[index]);
      }
    }
  }

  for (const letter of yellowLetters) {
    if ((greenCounts.get(letter) || 0) >= (targetCounts.get(letter) || 0)) {
      yellowLetters.delete(letter);
    }
  }

  const yellow = yellowLetters.size;
  const green = greenPositions.size * 2;
  const bonus = solved ? 5 : 0;
  const points = yellow + green + bonus;

  return {
    points,
    yellow,
    green,
    bonus,
    uniqueGreenPositions: greenPositions.size,
    uniqueYellowLetters: yellowLetters.size,
  };
}

/** Calculate the complete score from persisted level state. */
export function scoreLevels(levels, targetWordsByLevel = {}) {
  return Object.entries(levels || {}).reduce(
    (total, [levelNumber, level]) =>
      total +
      scoreGuess(
        level?.guesses || [],
        Boolean(level?.solved),
        targetWordsByLevel[levelNumber]
      ).points,
    0
  );
}

export const calculateTotalScore = scoreGuess;

/**
 * sortPlayersByScore(rows)
 * ------------------------
 * Live standings: highest score first, then highest level, then name.
 */
export function sortPlayersByScore(rows) {
  return [...rows].sort((a, b) => {
    if (b.total_score !== a.total_score) return b.total_score - a.total_score;
    if (b.current_level !== a.current_level) return b.current_level - a.current_level;
    return String(a.display_name).localeCompare(String(b.display_name));
  });
}
