import { afterEach, expect, it } from "vitest";
import { commands } from "vitest/browser";
import type { TillNumericPad } from "./numeric-pad.js";
import "./numeric-pad.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

afterEach(async () => {
  await commands.parkTouch();
  cleanupWidgets();
});

it("enters a digit without leaving a hover accent on the tapped key", async () => {
  const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", {});
  const keySelector = '[data-key="9"]';
  const key = el.shadowRoot!.querySelector(keySelector)!.shadowRoot!.querySelector("button")!;
  const restingBorder = getComputedStyle(key).borderColor;
  el.addEventListener("wt-change", (event) => {
    el.value = (event as CustomEvent<{ value: string }>).detail.value;
  });
  expect(matchMedia("(hover: none)").matches).toBe(true);

  await commands.touchGesture({ at: keySelector });

  await expect.poll(() => el.value).toBe("9");
  expect(getComputedStyle(key).borderColor).toBe(restingBorder);
});
