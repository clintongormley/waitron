import { afterEach, beforeEach, vi, type MockInstance } from "vitest";
import { EARLY_PRESS_MS } from "./reason-steps.js";

let ahead = 0;
let clock: MockInstance<() => number> | undefined;

/** Lets each test in the calling file move `performance.now` on with {@link pastEarlyPress}; it
 * otherwise keeps real time, so a test's own fake timers are untouched. */
export function usePressClock(): void {
  beforeEach(() => {
    ahead = 0;
    const real = performance.now.bind(performance);
    clock = vi.spyOn(performance, "now").mockImplementation(() => real() + ahead);
  });
  afterEach(() => {
    clock?.mockRestore();
    clock = undefined;
  });
}

/** A person presses a sheet's last button well after it is drawn; a press begun sooner is ignored
 * (`goStep`). */
export function pastEarlyPress(): void {
  if (clock === undefined) throw new Error("call usePressClock() in the test file first");
  ahead += EARLY_PRESS_MS;
}
