import { afterEach, describe, expect, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import "./seat-dialog.js";
import type { TillSeatDialog } from "./seat-dialog.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

describe.each(["light", "dark"] as const)("till-seat-dialog a11y (%s theme)", (theme) => {
  it("has no violations when it opens", async () => {
    setLocale("es-ES");
    const { host } = await mountWidget<TillSeatDialog>(
      "till-seat-dialog",
      { tableLabel: "4" },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("has no violations with a selected count and a refused name shown", async () => {
    setLocale("es-ES");
    const { el, host } = await mountWidget<TillSeatDialog>(
      "till-seat-dialog",
      { tableLabel: "4" },
      theme,
    );
    const input = el.shadowRoot!.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
    el.renderRoot.querySelector('[data-count="3"]')!.shadowRoot!.querySelector("button")!.click();
    await el.updateComplete;
    input.value = "a".repeat(41);
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-seat-confirm]")!.click();
    await el.updateComplete;
    expect(input.getAttribute("aria-invalid")).toBe("true");
    await expectNoA11yViolations(host);
  });

  it("has no violations on the guest keypad", async () => {
    const { el, host } = await mountWidget<TillSeatDialog>(
      "till-seat-dialog",
      { tableLabel: "4" },
      theme,
    );
    el.renderRoot
      .querySelector('[data-count="more"]')!
      .shadowRoot!.querySelector("button")!
      .click();
    await el.updateComplete;
    expect(el.renderRoot.querySelector("till-numeric-pad")).not.toBeNull();
    await expectNoA11yViolations(host);
  });
});
