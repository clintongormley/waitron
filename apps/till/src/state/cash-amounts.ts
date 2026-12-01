import { centsToDecimal, stringToCents } from "@waitron/shared";
import { TYPED_WHOLE_DIGITS } from "./bill-payment.js";

/** The euro notes a guest is likely to hand over, in cents. */
const EURO_NOTES = [500, 1000, 2000, 5000, 10000] as const;
const FILL_STEP = 5000;
const OFFERED = 3;

function nextAbove(value: number, step: number): number {
  return (Math.floor(value / step) + 1) * step;
}

/** The three round amounts above `amount` a guest is likely to hand over: the next multiple of
 * each euro note, then of €50 while fewer than three differ. */
export function roundCashAmounts(amount: string): string[] {
  const due = stringToCents(amount);
  const offered: number[] = [];
  for (const note of EURO_NOTES) {
    const next = nextAbove(due, note);
    if (!offered.includes(next)) offered.push(next);
  }
  for (let next = nextAbove(due, FILL_STEP); offered.length < OFFERED; next += FILL_STEP)
    if (!offered.includes(next)) offered.push(next);
  return offered.slice(0, OFFERED).map(centsToDecimal);
}

const TYPING = new RegExp(`^\\d{0,${TYPED_WHOLE_DIGITS}}(?:\\.\\d{0,2})?$`);

/** Whether a keypad entry stays within what typedAmount accepts: nine whole digits, two decimals. */
export function cashTyped(value: string): boolean {
  return TYPING.test(value);
}
