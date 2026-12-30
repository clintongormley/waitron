export interface TableFigures {
  seats: number;
  lostPerSide: number;
}

export function lineSeats(tables: readonly TableFigures[]): number {
  if (tables.length === 1) return tables[0]!.seats;

  let total = 0;
  let best = 0;
  let second = 0;
  for (const { seats, lostPerSide } of tables) {
    const middle = Math.max(0, seats - 2 * lostPerSide);
    total += middle;
    // An end saves only seats still available after the first join.
    const gain = Math.max(0, seats - lostPerSide) - middle;
    second = Math.max(second, Math.min(best, gain));
    best = Math.max(best, gain);
  }
  return total + best + second;
}
