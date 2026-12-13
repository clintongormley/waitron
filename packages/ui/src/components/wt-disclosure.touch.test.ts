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
  ],
  ["a trailing chevron", '<wt-disclosure heading="Dishes"><p>body</p></wt-disclosure>'],
])("tapping a disclosure with %s leaves the header at its resting colour", async (_, markup) => {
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
  expect(matchMedia("(hover: none)").matches).toBe(true);
  const session = cdp();
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => button.getAttribute("aria-expanded")).toBe("true");
  expect(button.matches(":hover")).toBe(true);
  expect(getComputedStyle(button).backgroundColor).toBe(resting);
});
