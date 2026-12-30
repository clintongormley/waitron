import { afterEach, beforeEach, vi, type MockInstance } from "vitest";
import { EARLY_PRESS_MS } from "./reason-steps.js";

let ahead = 0;
let held: number | undefined;
let clock: MockInstance<() => number> | undefined;

/** Lets each test in the calling file move `performance.now` on with {@link pastEarlyPress}; it
 * otherwise keeps real time, so a test's own fake timers are untouched. */
export function usePressClock(): void {
  beforeEach(() => {
    ahead = 0;
    held = undefined;
    const real = performance.now.bind(performance);
    clock = vi.spyOn(performance, "now").mockImplementation(() => (held ?? real()) + ahead);
  });
  afterEach(() => {
    clock?.mockRestore();
    clock = undefined;
  });
}

/** Stops `performance.now` for the rest of the test, so only {@link pastEarlyPress} moves it: a
 * press meant to land inside the first half second stays inside it however slowly the test runs. */
export function holdPressClock(): void {
  if (clock === undefined) throw new Error("call usePressClock() in the test file first");
  // Whole milliseconds keep a 500 ms step from rounding below the early press cutoff.
  held = Math.ceil(performance.now() - ahead);
}

/** A person presses a newly drawn button well after it appears; a press begun sooner is ignored
 * (`ignoreEarlyPress`). Pass `ms` to move the clock on by another time. */
export function pastEarlyPress(ms = EARLY_PRESS_MS): void {
  if (clock === undefined) throw new Error("call usePressClock() in the test file first");
  ahead += ms;
}

/** Shared selection and view helpers also serve suites that use the real clock. */
export function pastFootChange(): void {
  if (clock !== undefined) pastEarlyPress();
}

/** Switching to fake timers after a selection must not rewind the footer clock to zero. */
export function fakeTimersFromNow(): void {
  const elapsed = Math.ceil(performance.now());
  vi.useFakeTimers();
  vi.advanceTimersByTime(elapsed);
}
