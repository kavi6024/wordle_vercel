"use client";

/**
 * WordleGrid — supports 5 / 6 / 7 letter boards via `wordLength`.
 */

import { MAX_ATTEMPTS, TILE } from "@/lib/wordleLogic";

function tileClasses(status, hasLetter) {
  switch (status) {
    case TILE.CORRECT:
      return "bg-tile-correct border-tile-correct text-white";
    case TILE.PRESENT:
      return "bg-tile-present border-tile-present text-white";
    case TILE.ABSENT:
      return "bg-tile-absent border-tile-absent text-white";
    default:
      return hasLetter
        ? "bg-white border-ink/40 text-ink"
        : "bg-white border-ink/15 text-ink";
  }
}

function tileSize(wordLength) {
  if (wordLength >= 7) return "h-10 w-10 text-lg sm:h-12 sm:w-12 sm:text-xl";
  if (wordLength === 6) return "h-12 w-12 text-xl sm:h-14 sm:w-14 sm:text-2xl";
  return "h-14 w-14 text-2xl sm:h-16 sm:w-16 sm:text-3xl";
}

/**
 * @param {{
 *   wordLength: number,
 *   guesses: { word: string, colors: string[] }[],
 *   currentGuess: string,
 *   shakeRow: number | null,
 *   gameOver: boolean,
 *   compact?: boolean
 * }} props
 */
export default function WordleGrid({
  wordLength = 5,
  guesses,
  currentGuess,
  shakeRow,
  gameOver,
  compact = false,
}) {
  const rows = [];
  const size = compact
    ? "h-6 w-6 text-[10px] sm:h-7 sm:w-7 sm:text-xs"
    : tileSize(wordLength);

  for (let r = 0; r < MAX_ATTEMPTS; r++) {
    if (r < guesses.length) {
      rows.push({
        letters: String(guesses[r].word).toUpperCase().split(""),
        colors: guesses[r].colors,
      });
    } else if (r === guesses.length && !gameOver) {
      const letters = currentGuess
        .toUpperCase()
        .padEnd(wordLength, " ")
        .slice(0, wordLength)
        .split("")
        .map((ch) => (ch === " " ? "" : ch));
      rows.push({
        letters,
        colors: Array(wordLength).fill(TILE.EMPTY),
      });
    } else {
      rows.push({
        letters: Array(wordLength).fill(""),
        colors: Array(wordLength).fill(TILE.EMPTY),
      });
    }
  }

  return (
    <div
      className="flex flex-col gap-1.5"
      aria-label={`${wordLength}-letter Wordle grid`}
      style={{ ["--cols"]: wordLength }}
    >
      {rows.map((row, rowIndex) => (
        <div
          key={rowIndex}
          className={`grid gap-1.5 ${shakeRow === rowIndex ? "animate-shake" : ""}`}
          style={{ gridTemplateColumns: `repeat(${wordLength}, minmax(0, 1fr))` }}
        >
          {row.letters.map((letter, colIndex) => {
            const status = row.colors[colIndex];
            const delay = status !== TILE.EMPTY ? `${colIndex * 100}ms` : "0ms";
            const scored =
              status === TILE.CORRECT ||
              status === TILE.PRESENT ||
              status === TILE.ABSENT;

            return (
              <div
                key={colIndex}
                style={{ animationDelay: delay }}
                className={[
                  "flex items-center justify-center border-2 font-bold uppercase select-none",
                  size,
                  tileClasses(status, Boolean(letter)),
                  scored ? "animate-flip" : letter ? "animate-pop" : "",
                ].join(" ")}
              >
                {letter}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
