import { wordList as wordList5 } from "@/lib/dict5";
import { wordList as wordList6 } from "@/lib/dict6";
import { wordList as wordList7 } from "@/lib/dict7";

/** Canonical dictionaries keyed by progressive game level. */
const WORD_LISTS = {
  1: wordList5,
  2: wordList6,
  3: wordList7,
};

const DICTS = Object.fromEntries(
  Object.entries(WORD_LISTS).map(([level, words]) => [
    level,
    new Set(words.map((word) => String(word).trim().toLowerCase())),
  ])
);

export function normalizeWord(word) {
  return String(word ?? "")
    .trim()
    .toLowerCase();
}

export function isValidGuess(word, expectedLength) {
  const normalized = normalizeWord(word);
  const length = Number(expectedLength);
  const level = length - 4;

  if (!normalized || normalized.length !== length) return false;
  if (!/^[a-z]+$/.test(normalized)) return false;

  return Boolean(DICTS[level]?.has(normalized));
}

export function pickAnswerForLevel(level, salt = "default") {
  const pool = WORD_LISTS[level] || [];
  if (!pool.length) {
    throw new Error(`No answer words configured for level ${level}`);
  }

  const seed = `${salt}:${level}`;
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }

  return pool[hash % pool.length];
}

export const MAX_LEVEL = 3;
