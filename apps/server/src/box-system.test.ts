import { describe, expect, it } from "vitest";
import type { SystemReading } from "./box-host-client.js";
import { systemRow } from "./box-system.js";

const TESTED = "2026-12-25";
const NOW = "2026-12-29T12:00:00.000Z";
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
const LATER = "2027-01-20";
const AVAILABLE = { state: "available", date: TESTED };
const READY = { state: "ready", target: TESTED };
const RESULT = { reason: "network", wentBack: true };
const FAILED = { state: "failed", target: TESTED, ...RESULT };
// 04:30 in Madrid, before the 05:00 cutover: still the venue's 28 December.
const UPDATED = {
  state: "updated",
  date: TESTED,
  target: TESTED,
  at: "2026-12-29T03:30:00.000Z",
};
const LAST_MOMENT = "2026-12-30T03:59:59.999Z";
const OVER = "2026-12-30T04:00:00.000Z";

describe("systemRow", () => {
  it.each<[string, object, object | undefined, { now?: string; tested?: string }?]>([
    ["offers a day later than the system's", { date: "2026-12-24" }, AVAILABLE],
    ["offers nothing on the tested day", { date: TESTED }, undefined],
    ["offers nothing to a later system", { date: "2026-12-26" }, undefined],
    ...["copy", "fetch", "install", "key"].map((step, before): [string, object, object] => [
      `counts the step ${step}, for the day being prepared`,
      { state: "preparing", step, target: "2026-12-01" },
      { state: "preparing", date: "2026-12-01", step: before + 1 },
    ]),
    ...["restarting", "checking"].map((state): [string, object, object] => [
      `shows ${state} as it is`,
      { state, target: "2026-12-01" },
      { state, date: "2026-12-01" },
    ]),
    ["shows a ready copy", READY, { state: "ready", date: TESTED }],
    ["offers over a ready copy of an older day", { ...READY, target: "2026-12-01" }, AVAILABLE],
    ["drops a ready copy the system already has", { ...READY, date: TESTED }, undefined],
    [
      "keeps a failed trial's reason for months",
      FAILED,
      { state: "failed", date: TESTED, ...RESULT },
      { now: "2027-06-01T12:00:00.000Z" },
    ],
    ["drops a failure for a newer day", FAILED, { ...AVAILABLE, date: LATER }, { tested: LATER }],
    ["drops a failure the system got over", { ...FAILED, date: TESTED }, undefined],
    [
      "shows updated to the end of the next venue day, over a newer day too",
      UPDATED,
      { state: "updated", date: TESTED },
      { now: LAST_MOMENT, tested: LATER },
    ],
    [
      "shows updated on the tested day itself",
      UPDATED,
      { state: "updated", date: TESTED },
      { now: LAST_MOMENT },
    ],
    ["then ends updated", UPDATED, undefined, { now: OVER }],
    [
      "then offers a newer day",
      UPDATED,
      { ...AVAILABLE, date: LATER },
      { now: OVER, tested: LATER },
    ],
    ["offers when the record names another system", { ...UPDATED, date: IDLE.date }, AVAILABLE],
  ])("%s", (_name, reading, expected, { now = NOW, tested = TESTED } = {}) => {
    const full = { ...IDLE, at: NOW, ...reading } as object as SystemReading;
    expect(systemRow(full, tested, new Date(now), CLOCK)).toEqual(expected);
  });
});
