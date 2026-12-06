import { afterEach, describe, expect, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import "./today-seats-dialog.js";
import { offerCount, stepCountTo } from "./count-row.test-helpers.js";
import type { TillTodaySeatsDialog } from "./today-seats-dialog.js";

afterEach(cleanupWidgets);
afterEach(() => setLocale("en"));

describe.each(["light", "dark"] as const)("till-today-seats-dialog a11y (%s theme)", (theme) => {
  it("has no violations opened empty by a merge, and once a number is set", async () => {
    setLocale("es-ES");
    const { el, host } = await mountWidget<TillTodaySeatsDialog>(
      "till-today-seats-dialog",
      { heading: "Plazas para 4+5", seats: null, action: "join" },
      theme,
    );
    await expectNoA11yViolations(host);
    await stepCountTo(el.shadowRoot!.querySelector("wt-count-row")!, 6);
    await el.updateComplete;
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-seats-action]")!
        .disabled,
    ).toBe(false);
    await expectNoA11yViolations(host);
  });

  it("has no violations with a refused number", async () => {
    setLocale("es-ES");
    const { el, host } = await mountWidget<TillTodaySeatsDialog>(
      "till-today-seats-dialog",
      { heading: "Plazas para 4+5", seats: 6, action: "save" },
      theme,
    );
    await offerCount(el.shadowRoot!.querySelector("wt-count-row")!, 0);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-seats-action]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-count-row")!.error).not.toBe("");
    await expectNoA11yViolations(host);
  });
});
