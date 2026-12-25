import { expect } from "vitest";
import type { Answer } from "./bill-venue.js";

const withoutReplayed = ({ status, json }: Answer) => {
  const { replayed, ...rest } = json;
  return { replayed, answer: { status, json: rest } };
};

/** Expects `again` to say it repeated a press, and otherwise to be `first`'s whole answer. */
export function expectRepeated(again: Answer, first: Answer): void {
  const repeat = withoutReplayed(again);
  expect(repeat.replayed).toBe(true);
  expect(repeat.answer).toEqual(withoutReplayed(first).answer);
}
