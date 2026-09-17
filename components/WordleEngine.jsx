"use client";

import { useCallback, useEffect, useState } from "react";
import WordleGrid from "@/components/WordleGrid";
import Keyboard from "@/components/Keyboard";
import { MAX_ATTEMPTS, buildKeyboardStatus, evaluateGuess } from "@/lib/wordleLogic";
import { scoreGuess, scoreLevels } from "@/lib/scoring";
import { isValidGuess, normalizeWord, MAX_LEVEL } from "@/lib/words";

const REVEAL_DURATION_MS = 1100;

export default function WordleEngine({
  gameLocked,
  targetWord,
  targetWordsByLevel = {},
  wordLength,
  level,
  guesses,
  levelData,
  stateRow,
  persistState,
  currentGuess,
  setCurrentGuess,
  statusMsg,
  setStatusMsg,
  shakeRow,
  setShakeRow,
}) {
  const [submitting, setSubmitting] = useState(false);
  const [revealingGuess, setRevealingGuess] = useState(null);
  const keyStatus = buildKeyboardStatus(guesses);

  const submitGuess = useCallback(async () => {
    if (submitting || gameLocked || !targetWord || !stateRow) return;

    const guess = normalizeWord(currentGuess);
    if (guess.length !== wordLength) {
      setStatusMsg(`Need ${wordLength} letters`);
      setShakeRow(guesses.length);
      setTimeout(() => setShakeRow(null), 450);
      return;
    }

    if (!isValidGuess(guess, wordLength)) {
      setCurrentGuess("");
      setStatusMsg("Not in word list");
      setShakeRow(guesses.length);
      setTimeout(() => setShakeRow(null), 450);
      return;
    }

    const colors = evaluateGuess(guess, targetWord);
    const solved = guess === targetWord;
    const nextGuesses = [...guesses, { word: guess, colors }];
    const attempts = nextGuesses.length;
    const levels = {
      ...(stateRow.guesses_json?.levels || {}),
      [String(level)]: { guesses: nextGuesses, solved, attempts },
    };
    const totalScore = scoreLevels(levels, { ...targetWordsByLevel, [level]: targetWord });
    const points =
      totalScore -
      scoreLevels(stateRow.guesses_json?.levels, targetWordsByLevel);

    let nextLevel = level;
    let finished = false;
    let message = `+${points} pts`;

    if (solved) {
      message = `Solved! +${points} pts`;
      if (level >= MAX_LEVEL) {
        finished = true;
        message = `All levels complete! +${points} pts`;
      } else {
        nextLevel = level + 1;
      }
    } else if (attempts >= MAX_ATTEMPTS) {
      finished = true;
      message = `Out of tries on level ${level}. Answer was ${targetWord.toUpperCase()}.`;
    }

    setSubmitting(true);
    setRevealingGuess({ word: guess, colors });
    try {
      setCurrentGuess("");
      setStatusMsg(message);
      await new Promise((resolve) => setTimeout(resolve, REVEAL_DURATION_MS));
      await persistState({
        guesses_json: { levels },
        total_score: totalScore,
        current_level: nextLevel,
        is_finished: finished,
      });
    } finally {
      setRevealingGuess(null);
      setSubmitting(false);
    }
  }, [
    currentGuess,
    gameLocked,
    guesses,
    level,
    persistState,
    setCurrentGuess,
    setShakeRow,
    setStatusMsg,
    stateRow,
    submitting,
    targetWord,
    targetWordsByLevel,
    wordLength,
  ]);

  const displayedGuesses = revealingGuess ? [...guesses, revealingGuess] : guesses;

  const handleKey = useCallback(
    (key) => {
      if (submitting || gameLocked) return;
      if (key === "ENTER") {
        submitGuess();
        return;
      }
      if (key === "BACK" || key === "BACKSPACE") {
        setCurrentGuess((guess) => guess.slice(0, -1));
        return;
      }
      if (!/^[A-Z]$/.test(key) || currentGuess.length >= wordLength) return;
      setCurrentGuess((guess) => guess + key.toLowerCase());
      setStatusMsg("");
    },
    [currentGuess.length, gameLocked, setCurrentGuess, setStatusMsg, submitGuess, submitting, wordLength]
  );

  useEffect(() => {
    function onKeyDown(event) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Enter") {
        event.preventDefault();
        handleKey("ENTER");
      } else if (event.key === "Backspace") {
        event.preventDefault();
        handleKey("BACK");
      } else if (/^[a-zA-Z]$/.test(event.key)) {
        handleKey(event.key.toUpperCase());
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleKey]);

  return (
    <>
      <WordleGrid
        wordLength={wordLength}
        guesses={displayedGuesses}
        currentGuess={currentGuess}
        shakeRow={shakeRow}
        gameOver={gameLocked || Boolean(levelData.solved) || Boolean(revealingGuess)}
      />
      <p className="min-h-[1.25rem] text-sm text-ink/70" role="status">
        {statusMsg}
      </p>
      <Keyboard keyStatus={keyStatus} onKey={handleKey} disabled={gameLocked || submitting} />
    </>
  );
}