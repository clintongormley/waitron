import { describe, expect, it } from "vitest";
import { backTarget, type HistoryStep } from "./till-history-steps.js";

const step = (over: Partial<HistoryStep>): HistoryStep => ({
  epoch: "e1",
  route: "",
  pathname: "/pos/",
  parent: 0,
  ...over,
});

describe("backTarget", () => {
  const bill = step({ route: "bill", parent: 2, opening: 1 });
  const at = { epoch: "e1", index: 3 };

  it("reaches the parent, or the opening step when asked", () => {
    expect(backTarget(new Map(), bill, at, false)).toBe(2);
    expect(backTarget(new Map(), bill, at, true)).toBe(1);
    expect(backTarget(new Map(), step({ parent: 4 }), at, true)).toBe(4);
  });

  it("reaches nothing without a step or a position", () => {
    expect(backTarget(new Map(), undefined, at, true)).toBeUndefined();
    expect(backTarget(new Map(), bill, undefined, true)).toBeUndefined();
  });

  it("with a route, reaches a step it did not record, or one showing that route", () => {
    expect(backTarget(new Map(), bill, at, true, "")).toBe(1);
    expect(backTarget(new Map([[1, step({ route: "" })]]), bill, at, true, "")).toBe(1);
    expect(
      backTarget(new Map([[1, step({ epoch: "e0", route: "find-bill" })]]), bill, at, true, ""),
    ).toBe(1);
  });

  it("with a route, reaches nothing when the step there shows another route", () => {
    expect(
      backTarget(new Map([[1, step({ route: "find-bill" })]]), bill, at, true, ""),
    ).toBeUndefined();
  });
});
