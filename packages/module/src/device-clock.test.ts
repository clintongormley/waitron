import { expect, it } from "vitest";
import {
  AGREEMENT_MS,
  deviceClockSetRequest,
  keptInstantMs,
  measureDeviceReading,
} from "./index.js";

const issued = { wall: 1_000_000, monotonic: 500 };

it("agrees within thirty seconds", () => {
  expect(AGREEMENT_MS).toBe(30_000);
});

it("measures a device's time against the challenge it answers", () => {
  expect(
    measureDeviceReading(issued, 1_000_900, { wall: 1_001_200, monotonic: 1700 }, false),
  ).toEqual({
    result: "usable",
    instantMs: 1_000_900,
    uncertaintyMs: 600,
    wallStartedMs: 1_000_000,
    wallFinishedMs: 1_001_200,
    monotonicStartedMs: 500,
    monotonicFinishedMs: 1700,
  });
});

it("accepts an answer at the five-second and one-second edges", () => {
  expect(
    measureDeviceReading(issued, 1, { wall: 1_006_000, monotonic: 5500 }, false),
  ).toMatchObject({ result: "usable", uncertaintyMs: 2500 });
  expect(
    measureDeviceReading(issued, 1, { wall: 1_000_000, monotonic: 1500 }, false),
  ).toMatchObject({ result: "usable" });
  expect(
    measureDeviceReading(issued, 1, { wall: 1_002_000, monotonic: 1500 }, false),
  ).toMatchObject({ result: "usable" });
});

it("does not count a device on the box's own screen", () => {
  expect(
    measureDeviceReading(issued, 1_000_900, { wall: 1_001_200, monotonic: 1700 }, true),
  ).toEqual({ result: "unavailable", reason: "same_machine" });
  expect(measureDeviceReading(undefined, 0.5, { wall: 0, monotonic: 0 }, true)).toEqual({
    result: "unavailable",
    reason: "same_machine",
  });
});

it.each([
  ["no challenge", undefined, 1, { wall: 1_000_100, monotonic: 600 }],
  ["a fractional time", issued, 1.5, { wall: 1_000_100, monotonic: 600 }],
  ["an unsafe time", issued, 2 ** 53, { wall: 1_000_100, monotonic: 600 }],
  ["a steady clock that ran backwards", issued, 1, { wall: 1_000_000, monotonic: 499 }],
  ["an answer after five seconds", issued, 1, { wall: 1_005_001, monotonic: 5501 }],
  ["a steady clock that is not a number", issued, 1, { wall: 1_000_000, monotonic: NaN }],
  ["a wall clock stepped forwards", issued, 1, { wall: 1_002_001, monotonic: 1500 }],
  ["a wall clock stepped backwards", issued, 1, { wall: 999_999, monotonic: 1500 }],
])("refuses %s as an unanswered challenge", (_name, challenge, instantMs, received) => {
  expect(measureDeviceReading(challenge, instantMs, received, false)).toEqual({
    result: "unavailable",
    reason: "challenge",
  });
});

const kept = { bootId: "boot-1", uptimeMs: 10_000, wallMs: 1_000_000 };
const later = { bootId: "boot-1", uptimeMs: 70_000 };

it("carries a kept time forward by the uptime while the wall clock is within a second", () => {
  for (const wallMs of [1_059_000, 1_060_000, 1_061_000])
    expect(keptInstantMs(kept, later, wallMs)).toBe(1_060_000);
});

it.each([
  ["nothing was kept", undefined, 1_060_000],
  ["the box has restarted", { ...kept, bootId: "boot-0" }, 1_060_000],
  ["the kept uptime is negative", { ...kept, uptimeMs: -1 }, 1_070_001],
  ["the wall clock was put back", kept, 1_058_999],
  ["the wall clock was put forward", kept, 1_061_001],
])("carries no time forward when %s", (_, before, wallMs) => {
  expect(keptInstantMs(before, later, wallMs)).toBeUndefined();
});

it("asks to move the box's clock by its difference from the device half way through the round trip", () => {
  const boxAt = Date.parse("2026-10-20T08:00:00.000Z");
  const reading = measureDeviceReading(
    { wall: boxAt, monotonic: 500 },
    boxAt + 120_000,
    { wall: boxAt + 401, monotonic: 901 },
    false,
  );
  if (reading.result !== "usable") throw new Error(reading.reason);
  expect(deviceClockSetRequest(reading)).toEqual({
    offsetMs: 119_800,
    agreesWithinMs: AGREEMENT_MS,
    measuredAt: { wallMs: boxAt + 200.5, monoMs: 700.5 },
    reading: {
      boxAt: "2026-10-20T08:00:00.201Z",
      witnessAt: "2026-10-20T08:02:00.000Z",
      uncertaintyMs: 201,
    },
  });
});
