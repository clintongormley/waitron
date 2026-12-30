import { expect, it, onTestFinished, vi } from "vitest";
import { createTurnMemory, readableTurn, type PairTurn } from "./pair-turn.js";

const turn: PairTurn = {
  kind: "waitron",
  version: "1.2.3",
  trialPassed: true,
  spareStep: "waiting",
};

it.each(["waiting", "installing", "finished", "went-back"])("reads a turn at %s", (spareStep) => {
  expect(readableTurn({ ...turn, spareStep, later: "fact" })).toEqual({ ...turn, spareStep });
});

it.each([
  undefined,
  null,
  "waitron",
  [turn],
  { ...turn, kind: "system" },
  { ...turn, version: "main" },
  { ...turn, version: `1.2.${"3".repeat(60)}` },
  { ...turn, version: 1 },
  { ...turn, trialPassed: "yes" },
  { ...turn, spareStep: "resting" },
  { ...turn, spareStep: undefined },
])("reads no turn from %j", (value) => {
  expect(readableTurn(value)).toBeNull();
});

it("forgets a turn it has not heard again in time, and holds none after a restart", () => {
  let now = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  onTestFinished(() => clock.mockRestore());
  const own = createTurnMemory();
  const heard = createTurnMemory(10_000);
  expect(heard.current()).toBeNull();
  own.set(turn);
  heard.set(turn);
  now = 10_000;
  expect(heard.current()).toEqual(turn);
  now = 10_001;
  expect(heard.current()).toBeNull();
  expect(own.current()).toEqual(turn);
  own.set(null);
  expect(own.current()).toBeNull();
  own.set(turn);
  expect(createTurnMemory().current()).toBeNull();
});
