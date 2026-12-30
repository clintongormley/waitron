import { expect, it, onTestFinished, vi } from "vitest";
import { createTurnMemory, readableTurn, type PairTurn } from "./pair-turn.js";

const turn: PairTurn = { kind: "waitron", version: "1.2.3" };

it.each([
  [{ ...turn, later: "fact" }, turn],
  [undefined, null],
  [{ ...turn, kind: "system" }, null],
  [{ ...turn, version: 1 }, null],
  [{ ...turn, version: "main" }, null],
])("reads %j as %j", (value, read) => {
  expect(readableTurn(value)).toEqual(read);
});

it("forgets a turn it has not heard again in time, and holds none after a restart", () => {
  let now = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  onTestFinished(() => clock.mockRestore());
  const own = createTurnMemory();
  const heard = createTurnMemory(10_000);
  own.set(turn);
  heard.set(turn);
  now = 10_000;
  expect(heard.current()).toEqual(turn);
  now = 10_001;
  expect(heard.current()).toBeNull();
  expect(own.current()).toEqual(turn);
  expect(createTurnMemory().current()).toBeNull();
  own.set(null);
  expect(own.current()).toBeNull();
});
