import { expect, it } from "vitest";
import { NewPinStep } from "./till-new-pin-step.js";

it("asks for a fresh pair after the second PIN differs", () => {
  const step = new NewPinStep(() => {});

  expect(step.advance("0246")).toBeUndefined();
  expect(step.repeating).toBe(true);
  expect(step.advance("0247")).toEqual({ mismatch: true });
  expect(step.repeating).toBe(false);

  expect(step.advance("0247")).toBeUndefined();
  expect(step.advance("0247")).toEqual({ pin: "0247" });
});

it("requires a fresh pair when the person goes back", () => {
  const step = new NewPinStep(() => {});
  step.advance("0246");
  expect(step.repeating).toBe(true);
  step.reset();

  expect(step.repeating).toBe(false);
  expect(step.advance("0246")).toBeUndefined();
});
