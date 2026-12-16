/** An invoice line of the meal, in cents and basis points as its row stores them. */
export interface MealLineCents {
  id: string;
  rate: number;
  base: number;
  gross: number;
}

/** A line that takes an advance off the invoice, its base and gross stored below zero. */
export interface DeductionCents {
  rate: number;
  base: number;
  gross: number;
}

/** A row of an earlier correction, what it takes off stored below zero. */
export interface EarlierRowCents {
  correctsLineId: string | null;
  lineTotal: number;
  lineGross: number | null;
}

export interface TakenCents {
  saleLineId: string;
  rate: number;
  base: number;
  gross: number;
}

/**
 * What an invoice's deduction lines take from its meal, read as corrections already taken: from
 * what the rows of `earlier` left of each line they name, a row with no gross counted as taking no
 * gross. At each rate it is never more than is left there, and its tax never more than the tax left
 * there; it is spread over that rate's lines from the last back. `charged` is in line order.
 * Shared by the calculator's history and the correction writer's check, which must agree.
 */
export function deductionsTaken(
  charged: readonly MealLineCents[],
  deductions: readonly DeductionCents[],
  earlier: readonly EarlierRowCents[] = [],
): TakenCents[] {
  const meal = charged.map((line) => {
    const rows = earlier.filter((row) => row.correctsLineId === line.id);
    return {
      ...line,
      base: line.base + sum(rows.map((row) => row.lineTotal)),
      gross: line.gross + sum(rows.map((row) => row.lineGross ?? 0)),
    };
  });
  const taken: TakenCents[] = [];
  for (const rate of new Set(deductions.map((deduction) => deduction.rate))) {
    const lines = meal.filter((line) => line.rate === rate);
    const mealGross = sum(lines.map((line) => line.gross));
    const mealBase = sum(lines.map((line) => line.base));
    const atRate = deductions.filter((deduction) => deduction.rate === rate);
    const gross = -sum(atRate.map((deduction) => deduction.gross));
    const base = -sum(atRate.map((deduction) => deduction.base));
    if (gross <= 0) continue;
    const whole = gross >= mealGross;
    const takeGross = whole ? mealGross : gross;
    const takeBase = whole
      ? mealBase
      : Math.min(
          Math.max(base, takeGross - (mealGross - mealBase), 0),
          Math.min(mealBase, takeGross),
        );
    let grossLeft = takeGross;
    let baseLeft = takeBase;
    for (const line of [...lines].reverse()) {
      if (grossLeft <= 0) break;
      const pieceGross = Math.min(line.gross, grossLeft);
      if (pieceGross <= 0) continue;
      const pieceBase = Math.min(pieceGross, baseLeft);
      taken.push({ saleLineId: line.id, rate, base: pieceBase, gross: pieceGross });
      grossLeft -= pieceGross;
      baseLeft -= pieceBase;
    }
  }
  return taken;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
