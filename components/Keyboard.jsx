"use client";

/**
 * Keyboard
 * --------
 * On-screen QWERTY keyboard. Clicking a key calls `onKey(letter)` so the
 * parent page can treat mouse taps the same as physical key presses.
 *
 * Letter colors come from `keyStatus` (built by buildKeyboardStatus in wordleLogic).
 */

import { TILE } from "@/lib/wordleLogic";

const ROWS = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["ENTER", "Z", "X", "C", "V", "B", "N", "M", "BACK"],
];

function keyClasses(status, isWide) {
  const base =
    "rounded-md font-semibold uppercase select-none transition-colors " +
    "active:scale-95 disabled:opacity-50 " +
    (isWide ? "h-14 min-w-[3.4rem] px-2 text-xs sm:min-w-[4.2rem]" : "h-14 w-9 text-sm sm:w-11 sm:text-base");

  switch (status) {
    case TILE.CORRECT:
      return `${base} bg-tile-correct text-white`;
    case TILE.PRESENT:
      return `${base} bg-tile-present text-white`;
    case TILE.ABSENT:
      return `${base} bg-tile-absent text-white`;
    default:
      return `${base} bg-key text-ink hover:bg-key-hover`;
  }
}

/**
 * @param {{
 *   keyStatus: Record<string, string>,
 *   onKey: (key: string) => void,
 *   disabled: boolean
 * }} props
 */
export default function Keyboard({ keyStatus, onKey, disabled }) {
  return (
    <div className="flex w-full max-w-lg flex-col gap-1.5" aria-label="Keyboard">
      {ROWS.map((row, i) => (
        <div key={i} className="flex justify-center gap-1.5">
          {row.map((key) => {
            const isWide = key === "ENTER" || key === "BACK";
            const status = keyStatus[key] || TILE.EMPTY;
            const label = key === "BACK" ? "⌫" : key;

            return (
              <button
                key={key}
                type="button"
                disabled={disabled}
                // Pass the logical key name up ("ENTER", "BACK", or a letter)
                onClick={() => onKey(key)}
                className={keyClasses(isWide ? TILE.EMPTY : status, isWide)}
                aria-label={key === "BACK" ? "Backspace" : key}
              >
                {label}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
