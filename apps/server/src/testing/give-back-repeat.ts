import { expect } from "vitest";

interface GiveBackAnswer {
  status: number;
  json: object;
}

const withoutReplayed = ({ status, json }: GiveBackAnswer) => {
  const { replayed, ...rest } = json as { replayed?: unknown };
  return { replayed, answer: { status, json: rest } };
};

/** Expects `again` to say it repeated a press, and otherwise to be `first`'s whole answer. */
export function expectRepeated(again: GiveBackAnswer, first: GiveBackAnswer): void {
  const repeat = withoutReplayed(again);
  expect(repeat.replayed).toBe(true);
  expect(repeat.answer).toEqual(withoutReplayed(first).answer);
}
