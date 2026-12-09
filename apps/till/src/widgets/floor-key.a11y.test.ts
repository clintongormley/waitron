import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import type { TillFloorKey } from "./floor-key.js";
import "./floor-key.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

describe.each(["light", "dark"] as const)("the floor key's accessibility (%s)", (theme) => {
  it.each(["en", "es-ES"] as const)("has no violations closed or open (%s)", async (locale) => {
    setLocale(locale);
    const { el } = await mountWidget<TillFloorKey>("till-floor-key", {}, theme);
    await expectNoA11yViolations(el);
    const button = el.shadowRoot!.querySelector<HTMLElement>("[data-floor-key-button]")!;
    await userEvent.click(page.elementLocator(button));
    const sheet = el.shadowRoot!.querySelector("wt-step-sheet")!;
    await expect.poll(() => sheet.open).toBe(true);
    await sheet.updateComplete;
    await expectNoA11yViolations(el);
  });
});
