import { describe, expect, it } from "vitest";

import { signInClockAction } from "./attendance-contract.js";

describe("signInClockAction", () => {
  it("offers clocking in to a person clocked out with no clock-in this business day", () => {
    expect(signInClockAction({ state: "out", firstClockIn: true })).toBe("in");
  });

  it("offers nothing to a person clocked out after an earlier clock-in this business day", () => {
    expect(signInClockAction({ state: "out", firstClockIn: false })).toBe(false);
  });

  it("offers ending the break to a person on a break, whatever the day holds", () => {
    expect(signInClockAction({ state: "on_break", firstClockIn: true })).toBe("break-end");
    expect(signInClockAction({ state: "on_break", firstClockIn: false })).toBe("break-end");
  });

  it("offers nothing to a person working", () => {
    expect(signInClockAction({ state: "working", firstClockIn: true })).toBe(false);
    expect(signInClockAction({ state: "working", firstClockIn: false })).toBe(false);
  });
});
