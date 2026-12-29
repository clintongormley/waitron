import { describe, expect, it } from "vitest";
import type { SystemReading } from "./box-host-client.js";
import { systemRow } from "./box-system.js";

const TESTED = "2026-12-25";
const NOW = new Date("2026-12-29T12:00:00.000Z");
const CLOCK = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
const IDLE: SystemReading = {
  date: "2026-11-30",
  state: "idle",
  step: null,
  target: null,
  reason: null,
  wentBack: false,
  at: null,
};
const row = (reading: object, now = NOW, tested = TESTED) =>
  systemRow(
    { ...IDLE, at: NOW.toISOString(), ...reading } as object as SystemReading,
    tested,
    now,
    CLOCK,
  );
const AVAILABLE = { state: "available", date: TESTED };

describe("systemRow", () => {
  it("offers an update only when the release's date is later than the system's", () => {
    expect(row({ date: "2026-12-24" })).toEqual(AVAILABLE);
    expect(row({ date: TESTED })).toBeUndefined();
    expect(row({ date: "2026-12-26" })).toBeUndefined();
  });

  it.each([
    ["copy", 1],
    ["fetch", 2],
    ["install", 3],
    ["key", 4],
  ] as const)("counts the step %s as %i, for the day being prepared", (step, number) => {
    expect(row({ state: "preparing", step, target: "2026-12-01" })).toEqual({
      state: "preparing",
      date: "2026-12-01",
      step: number,
    });
  });

  it.each(["restarting", "checking"] as const)("shows %s as it is", (state) => {
    expect(row({ state, target: "2026-12-01" })).toEqual({ state, date: "2026-12-01" });
  });

  it("a ready copy of an older date reads as available", () => {
    const ready = { state: "ready", target: TESTED } as const;
    expect(row(ready)).toEqual({ state: "ready", date: TESTED });
    expect(row({ ...ready, target: "2026-12-01" })).toEqual(AVAILABLE);
    expect(row({ ...ready, date: TESTED })).toBeUndefined();
  });

  it("a failed trial's reason stays until the next prepare or a newer date", () => {
    const failed = { state: "failed", target: TESTED, reason: "network", wentBack: true } as const;
    const shown = { state: "failed", date: TESTED, reason: "network", wentBack: true };
    expect(row(failed)).toEqual(shown);
    expect(row(failed, new Date("2027-06-01T12:00:00.000Z"))).toEqual(shown);
    expect(row({ ...failed, state: "preparing", step: "copy", reason: null })).toEqual({
      state: "preparing",
      date: TESTED,
      step: 1,
    });
    expect(row(failed, NOW, "2027-01-20")).toEqual({ state: "available", date: "2027-01-20" });
    expect(row({ ...failed, date: TESTED })).toBeUndefined();
  });

  it("updated ends with the next venue day", () => {
    // 04:30 in Madrid, before the 05:00 cutover: still the venue's 28 December.
    const at = "2026-12-29T03:30:00.000Z";
    const updated = { state: "updated", date: TESTED, target: TESTED, at } as const;
    const lastMoment = new Date("2026-12-30T03:59:59.999Z");
    const over = new Date("2026-12-30T04:00:00.000Z");
    expect(row(updated, lastMoment)).toEqual({ state: "updated", date: TESTED });
    expect(row(updated, over)).toBeUndefined();
    expect(row(updated, lastMoment, "2027-01-20")).toEqual({ state: "updated", date: TESTED });
    expect(row(updated, over, "2027-01-20")).toEqual({ state: "available", date: "2027-01-20" });
  });

  it("does not call a system updated that is not the one the record names", () => {
    expect(row({ state: "updated", target: TESTED, at: NOW.toISOString() })).toEqual(AVAILABLE);
  });
});
