import type { LitElement } from "lit";
import { afterEach, expect, it } from "vitest";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import type { TillFloorScreen } from "../screens/till-floor-screen.js";
import "../screens/till-floor-screen.js";

afterEach(async () => {
  cleanupWidgets();
  setLocale("en-GB");
  await resetPage();
});

it.each([
  [320, "under the words", "ca-ES", 130],
  [390, "at the end of the words' line", "en-GB", 100],
  [820, "at the end of the words' line", "en-GB", 100],
] as const)(
  "draws a failed first read %i px wide as the danger panel, Try again %s (%s, %i%% text)",
  async (width, place, locale, scale) => {
    setLocale(locale);
    await pageAt(width, 844, scale);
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
    const words = title.getBoundingClientRect();
    const icon = notice.querySelector("svg")!.getBoundingClientRect();
    expect(icon.width).toBe(22);
    expect(icon.right).toBeLessThan(words.left);
    const retry = notice.querySelector<LitElement>("[data-floor-retry]")!;
    await retry.updateComplete;
    const button = retry.shadowRoot!.querySelector("button")!.getBoundingClientRect();
    expect(button.height).toBe(44);
    expect(notice.getBoundingClientRect().right - button.right).toBeCloseTo(14, 0);
    if (place === "under the words") {
      expect(button.top).toBeGreaterThanOrEqual(words.bottom);
    } else {
      expect(button.left).toBeGreaterThanOrEqual(words.right);
      expect(button.top + button.height / 2).toBeCloseTo(words.top + words.height / 2, 0);
    }
  },
);
