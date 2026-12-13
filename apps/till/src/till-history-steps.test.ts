import { describe, expect, it } from "vitest";
import {
  retireDocumentStep,
  backTarget,
  replaceTableStep,
  retiredStepTarget,
  type HistoryStep,
} from "./till-history-steps.js";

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

describe("retiredStepTarget", () => {
  const at = { epoch: "e1", index: 3 };

  it("skips the copies under a rewritten step, stopping at a step at another address", () => {
    const counter = step({ pathname: "/pos/tabs/counter/zone/c", parent: 0 });
    const floor = step({ pathname: "/pos/tabs/floor", parent: 1 });
    const rewritten = step({ pathname: "/pos/tabs/floor", parent: 2, retiredParent: 2 });
    const steps = new Map([
      [1, counter],
      [2, floor],
      [3, rewritten],
    ]);
    expect(retiredStepTarget(steps, { ...at, route: "" }, { epoch: "e1", index: 2 })).toBe(1);
    steps.set(1, { ...counter, pathname: "/pos/tabs/floor" });
    expect(retiredStepTarget(steps, { ...at, route: "" }, { epoch: "e1", index: 2 })).toBe(0);
  });
});

describe("replaceTableStep", () => {
  const at = { epoch: "e1", index: 3 };

  it("records the screen there, opened over and going back to the bill's opening step", () => {
    const steps = new Map<number, HistoryStep>();
    replaceTableStep(steps, step({ route: "bill", parent: 2, opening: 1 }), at, "");
    expect(steps.get(3)).toEqual({
      epoch: "e1",
      route: "",
      pathname: location.pathname,
      parent: 1,
      retiredParent: 1,
    });
    expect(retiredStepTarget(steps, { ...at, route: "" }, { epoch: "e1", index: 2 })).toBe(1);
  });

  it("takes the parent of a bill with no opening step", () => {
    const steps = new Map<number, HistoryStep>();
    replaceTableStep(steps, step({ route: "bill", parent: 2 }), at, "");
    expect(steps.get(3)).toMatchObject({ parent: 2, retiredParent: 2 });
    expect(steps.get(3)).not.toHaveProperty("opening");
  });

  it("records nothing without a bill step or from another history", () => {
    const steps = new Map<number, HistoryStep>();
    replaceTableStep(steps, undefined, at, "");
    replaceTableStep(steps, step({ route: "bill", opening: 1 }), undefined, "");
    replaceTableStep(steps, step({ epoch: "e0", route: "bill", opening: 1 }), at, "");
    expect(steps.size).toBe(0);
  });
});

it("detached retirement removes a found document and its window address", () => {
  const original = location.href;
  try {
    history.replaceState(
      history.state,
      "",
      "/pos/tabs/floor/view/find-bill/document/open/window/1",
    );
    retireDocumentStep(step({ parent: 4 }), false, () => {
      throw new Error("detached");
    });
    expect(location.pathname).toBe("/pos/tabs/floor/view/find-bill");
  } finally {
    history.replaceState(history.state, "", original);
  }
});
