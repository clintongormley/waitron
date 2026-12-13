/// <reference types="@vitest/browser-playwright" />
import { afterEach, expect, test } from "vitest";
import { cdp, commands } from "vitest/browser";
import { cleanup, mount } from "../test-helpers.js";
import "./wt-disclosure.js";

afterEach(async () => {
  cleanup();
  await commands.parkPointer();
});

test.each([
  [
    "a leading triangle",
    '<wt-disclosure heading="Done" leading-marker><p>body</p></wt-disclosure>',
    "rgba(0, 0, 0, 0)",
  ],
  [
    "a trailing chevron",
    '<wt-disclosure heading="Dishes"><p>body</p></wt-disclosure>',
    "rgba(0, 0, 0, 0)",
  ],
  [
    "a white header on the page background",
    '<wt-disclosure heading="Tables" style="--wt-disclosure-header-bg: white"><p>body</p></wt-disclosure>',
    "rgb(255, 255, 255)",
  ],
])("tapping a disclosure with %s keeps its resting colour", async (_, markup, colour) => {
  const el = await mount(markup);
  const button = el.shadowRoot!.querySelector("button")!;
  const resting = getComputedStyle(button).backgroundColor;
  const frame = window.frameElement!.getBoundingClientRect();
  const rect = button.getBoundingClientRect();
  const scale = frame.width / innerWidth;
  const point = {
    x: frame.left + (rect.left + rect.width / 2) * scale,
    y: frame.top + (rect.top + rect.height / 2) * scale,
  };
  const session = cdp();
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => button.getAttribute("aria-expanded")).toBe("true");
  await expect.poll(() => button.matches(":active")).toBe(false);
  // Keep the touch context hovered even when Chromium clears hover after opening the section.
  await session.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  expect(matchMedia("(hover: none)").matches).toBe(true);
  await expect.poll(() => button.matches(":hover")).toBe(true);
  expect(getComputedStyle(button).backgroundColor).toBe(colour);
  expect(resting).toBe(colour);
});
