export const DEFAULT_BINGO_SIZE = 5;
export const MIN_BINGO_SIZE = 3;
export const MAX_BINGO_SIZE = 10;
export const BINGO_WIN_LINES = 5;

export function normalizeBingoSize(size) {
  const value = Number(size);
  if (!Number.isInteger(value)) return DEFAULT_BINGO_SIZE;
  return Math.min(MAX_BINGO_SIZE, Math.max(MIN_BINGO_SIZE, value));
}

export function shuffleBingoCard(size = DEFAULT_BINGO_SIZE, random = Math.random) {
  const normalizedSize = normalizeBingoSize(size);
  const card = Array.from(
    { length: normalizedSize * normalizedSize },
    (_, index) => index + 1
  );
  for (let index = card.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [card[index], card[swapIndex]] = [card[swapIndex], card[index]];
  }
  return card;
}

export function countCompletedLines(card = [], calledNumbers = [], size = DEFAULT_BINGO_SIZE) {
  const normalizedSize = normalizeBingoSize(size);
  if (card.length !== normalizedSize * normalizedSize) return 0;
  const called = new Set(calledNumbers);
  const lines = [];

  for (let row = 0; row < normalizedSize; row += 1) {
    lines.push(
      Array.from(
        { length: normalizedSize },
        (_, column) => row * normalizedSize + column
      )
    );
  }
  for (let column = 0; column < normalizedSize; column += 1) {
    lines.push(
      Array.from(
        { length: normalizedSize },
        (_, row) => row * normalizedSize + column
      )
    );
  }
  lines.push(
    Array.from({ length: normalizedSize }, (_, index) => index * (normalizedSize + 1)),
    Array.from(
      { length: normalizedSize },
      (_, index) => (index + 1) * (normalizedSize - 1)
    )
  );

  return lines.filter((line) => line.every((index) => called.has(card[index]))).length;
}

export function isBingoWinner(card, calledNumbers, size = DEFAULT_BINGO_SIZE) {
  return countCompletedLines(card, calledNumbers, size) >= BINGO_WIN_LINES;
}
