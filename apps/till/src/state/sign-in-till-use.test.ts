import { expect, it, vi } from "vitest";
import type { SignInClockAction } from "@waitron/workforce/attendance-contract";
import type { TillClockState } from "../api/attendance-api.js";
import { diag } from "../diagnostics.js";
import { IDLE_CLOCK, type ClockingSnapshot } from "./clocking.js";
import { SignInTillUse } from "./sign-in-till-use.js";

const failed = (fields: Record<string, string>) =>
  expect.objectContaining({ level: "warn", event: "till_use.request_failed", fields });

it.each<[unknown, Record<string, string>]>([
  [{ code: "session.required", status: 401 }, { code: "session.required" }],
  [new TypeError("Failed to fetch"), { errorType: "TypeError" }],
  [null, { errorType: "Unknown" }],
])("logs a refused till-use request (%o) and throws nothing", async (refusal, fields) => {
  const noteTillUse = vi.fn().mockRejectedValue(refusal);
  new SignInTillUse(() => ({ noteTillUse })).record();
  expect(noteTillUse).toHaveBeenCalledTimes(1);
  await vi.waitFor(() => expect(diag.snapshot()).toContainEqual(failed(fields)));
});

const setup = () => {
  const noteTillUse = vi.fn().mockResolvedValue(undefined);
  return { noteTillUse, tillUse: new SignInTillUse(() => ({ noteTillUse })) };
};

it("records a held-back sign-in once, and nothing once dropped", () => {
  const { noteTillUse, tillUse } = setup();
  tillUse.release();
  expect(noteTillUse).not.toHaveBeenCalled();
  tillUse.begin(true);
  tillUse.release();
  tillUse.release();
  expect(noteTillUse).toHaveBeenCalledTimes(1);
  tillUse.begin(true);
  tillUse.drop();
  tillUse.release();
  tillUse.notNow();
  expect(noteTillUse).toHaveBeenCalledTimes(1);
});

it.each<[string, boolean | undefined, boolean, number, number, number]>([
  ["held back", true, true, 1, 1, 1],
  ["recorded by the login", false, false, 0, 0, 0],
  ["unknown", undefined, true, 1, 0, 1],
])(
  "a sign-in the login %s: skippable %s; Not now sends %i, release %i, release then Not now %i",
  (_, deferred, skippable, notNow, release, releaseThenNotNow) => {
    const pressed = setup();
    pressed.tillUse.begin(deferred);
    expect(pressed.tillUse.skippable).toBe(skippable);
    pressed.tillUse.notNow();
    pressed.tillUse.notNow();
    expect(pressed.noteTillUse).toHaveBeenCalledTimes(notNow);
    const released = setup();
    released.tillUse.begin(deferred);
    released.tillUse.release();
    expect(released.noteTillUse).toHaveBeenCalledTimes(release);
    released.tillUse.notNow();
    expect(released.noteTillUse).toHaveBeenCalledTimes(releaseThenNotNow);
  },
);

const snapshot = (state: TillClockState["state"] | null, reading = false): ClockingSnapshot => ({
  ...IDLE_CLOCK,
  reading,
  state:
    state === null
      ? null
      : {
          personId: "p1",
          businessDay: "2026-10-14",
          state,
          lastEntryId: null,
          firstClockIn: true,
          shiftStart: null,
          breakStart: null,
        },
});

it.each<[string, SignInClockAction | false, ClockingSnapshot, number]>([
  ["the state is unknown", "in", snapshot(null), 0],
  ["a read is pending", "in", snapshot("working", true), 0],
  ["the prompt still asks to clock in", "in", snapshot("out"), 0],
  ["the person is now working", "in", snapshot("working"), 1],
  ["the person is on a break", "in", snapshot("on_break"), 1],
  ["the prompt shows End break", "break-end", snapshot("on_break"), 1],
  ["no prompt shows", false, snapshot("out"), 1],
])("follow sends a held-back record when %s: %i request(s)", (_, page, clock, calls) => {
  const { noteTillUse, tillUse } = setup();
  tillUse.begin(true);
  tillUse.follow(page, clock);
  tillUse.follow(page, clock);
  expect(noteTillUse).toHaveBeenCalledTimes(calls);
});

it.each<[string, boolean, number]>([
  ["is made", true, 0],
  ["is refused or lost", false, 1],
])(
  "a held-back sign-in whose clock-in %s: follow waits for it, then Not now sends %i",
  (_, made, calls) => {
    const { noteTillUse, tillUse } = setup();
    tillUse.begin(true);
    tillUse.clockingIn();
    tillUse.follow("in", snapshot("working"));
    expect(noteTillUse).not.toHaveBeenCalled();
    tillUse.clockInSettled(made);
    expect(tillUse.skippable).toBe(!made);
    tillUse.notNow();
    expect(noteTillUse).toHaveBeenCalledTimes(calls);
  },
);

it.each<[string, boolean | undefined, (tillUse: SignInTillUse) => void, boolean | undefined]>([
  ["held back", true, () => {}, true],
  ["recorded by the login", false, () => {}, false],
  ["unknown", undefined, () => {}, undefined],
  ["held back, then recorded", true, (tillUse) => tillUse.notNow(), false],
  ["held back, then dropped", true, (tillUse) => tillUse.drop(), false],
])("deferred carries a sign-in %s into a restart", (_, deferred, then, restarted) => {
  const { tillUse } = setup();
  tillUse.begin(deferred);
  then(tillUse);
  expect(tillUse.deferred).toBe(restarted);
});
