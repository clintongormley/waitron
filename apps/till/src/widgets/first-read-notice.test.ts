import type { LitElement } from "lit";
import { afterEach, expect, it } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { TillFloorScreen } from "../screens/till-floor-screen.js";
import "../screens/till-floor-screen.js";

afterEach(cleanupWidgets);

it("draws a failed first read on the till as the danger panel, Try again under the words", async () => {
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    firstRead: { failed: "floor.read_failed" },
    handheld: true,
  });
  el.style.setProperty("--wt-color-notice-danger-tint", "rgb(31, 32, 33)");
  el.style.setProperty("--wt-shadow-2", "rgb(41, 42, 43) 0px 8px 24px 0px");
  const notice = el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-failed]")!;
  const painted = getComputedStyle(notice);
  expect(painted.backgroundColor).toBe("rgb(31, 32, 33)");
  expect(painted.boxShadow).toBe("rgb(41, 42, 43) 0px 8px 24px 0px");
  expect(painted.borderTopWidth).toBe("0px");
  expect(painted.borderTopLeftRadius).toBe("10px");
  const title = notice.querySelector<HTMLElement>("[role=alert]")!;
  expect(getComputedStyle(title).fontWeight).toBe("600");
  expect(getComputedStyle(title).fontSize).toBe("15px");
  const words = title.getBoundingClientRect();
  const icon = notice.querySelector("svg")!.getBoundingClientRect();
  expect(icon.width).toBe(22);
  expect(icon.right).toBeLessThan(words.left);
  const retry = notice.querySelector<LitElement>("[data-floor-retry]")!;
  await retry.updateComplete;
  const button = retry.shadowRoot!.querySelector("button")!.getBoundingClientRect();
  expect(button.height).toBe(40);
  expect(button.top).toBeGreaterThanOrEqual(words.bottom);
  expect(button.left).toBeCloseTo(words.left, 0);
});
