export const CODENAMES_TEAMS = {
  red: "Red",
  blue: "Blue",
};

export const CODENAMES_TEAM_CARD_COUNTS = {
  red: 9,
  blue: 8,
};

export function getCodenamesTeamScore(board, team) {
  return (Array.isArray(board) ? board : []).filter(
    (card) => card.type === team && card.revealed
  ).length;
}

export function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function createCodenamesBoard(words) {
  const uniqueWords = [...new Set(
    (words || [])
      .map((word) => String(word).trim().toUpperCase())
      .filter(Boolean)
  )];

  if (uniqueWords.length < 25) {
    throw new Error("Codenames needs at least 25 unique words.");
  }

  const selected = shuffle(uniqueWords).slice(0, 25);
  const types = [
    ...Array(9).fill("red"),
    ...Array(8).fill("blue"),
    ...Array(7).fill("neutral"),
    "assassin",
  ];
  const shuffledTypes = shuffle(types);

  return selected.map((word, index) => ({
    word,
    type: shuffledTypes[index],
    revealed: false,
  }));
}
