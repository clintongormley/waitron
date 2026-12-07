import { afterEach, expect, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { TillFloorScreen } from "../screens/till-floor-screen.js";
import "../screens/till-floor-screen.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

it.each(["light", "dark"] as const)(
  "announces the Floor wait and keeps Try again separate in %s",
  async (theme) => {
    setLocale("en-GB");
    const { el, host } = await mountWidget<TillFloorScreen & { firstRead: string }>(
      "till-floor-screen",
      { firstRead: "waiting", handheld: true },
      theme,
    );
    const root = el.shadowRoot!;
    expect(root.querySelector("[role=status][data-first-read-status]")?.textContent).toContain(
      "Still waiting for the box",
    );
    expect(root.querySelector("[data-floor-retry]")).toBeNull();
    await expectNoA11yViolations(host);

    el.firstRead = "unreachable";
    await el.updateComplete;
    const message = root.querySelector("[role=status][data-first-read-status]");
    const retry = root.querySelector("[data-floor-retry]");
    expect(root.querySelector("[role=alert][data-first-read-status]")).toBeNull();
    expect(root.querySelector(".first-read-notice wt-spinner")).not.toBeNull();
    expect(message?.textContent?.replace(/\s+/g, " ").trim()).toBe("Still waiting for the box…");
    expect(message?.textContent).not.toContain("Try again");
    expect(retry?.textContent).toContain("Try again");
    expect(message?.contains(retry)).toBe(false);
    await expectNoA11yViolations(host);
  },
);

it("names the unreachable box on the shared no-box notice for a wide device", async () => {
  setLocale("en-GB");
  const { el } = await mountWidget<TillFloorScreen>("till-floor-screen", {
    firstRead: "box-unreachable",
    handheld: false,
  });

  expect(el.shadowRoot!.querySelector("wt-banner[data-no-box]")?.getAttribute("message")).toBe(
    "Can't reach the box.",
  );
  expect(el.shadowRoot!.querySelector("[data-first-read-status]")).toBeNull();
  const banner = el.shadowRoot!.querySelector<HTMLElement>("wt-banner[data-no-box]")!;
  const card = el
    .shadowRoot!.querySelector(".first-floor-read > wt-placeholder")!
    .getBoundingClientRect();
  expect(banner.getBoundingClientRect().width).toBeCloseTo(card.width - 24, 0);
});
