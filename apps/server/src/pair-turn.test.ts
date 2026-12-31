import { expect, it, onTestFinished, vi } from "vitest";
import { createTurnMemory, readableTurn, type PairTurn } from "./pair-turn.js";

const turn: PairTurn = { kind: "waitron", version: "1.2.3" };

it.each([
  [{ ...turn, later: "fact" }, turn],
  [undefined, null],
  [{ ...turn, version: 1 }, null],
  [{ ...turn, version: "main" }, null],
])("reads %j as %j", (value, read) => {
  expect(readableTurn(value)).toEqual(read);
});

it("forgets a turn it has not heard again in time", () => {
  let now = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  onTestFinished(() => clock.mockRestore());
  const heard = createTurnMemory(10_000);
  heard.set(turn);
  now = 10_000;
  expect(heard.current()).toEqual(turn);
  now = 10_001;
  expect(heard.current()).toBeNull();
  heard.set(turn);
  expect(heard.current()).toEqual(turn);
  heard.set(null);
  expect(heard.current()).toBeNull();
});
