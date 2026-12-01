import { afterEach, describe, expect, it } from "vitest";
import type { WtInput } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import type { TakeawayVatChangeDialog } from "./takeaway-vat-change-dialog.js";
import "./takeaway-vat-change-dialog.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

describe.each(["light", "dark"] as const)("Change takeaway VAT (%s)", (theme) => {
  it("is accessible empty, filled, refused, too early, busy and with the day unknown", async () => {
    setLocale("en-GB");
    const { el, host } = await mountWidget<TakeawayVatChangeDialog>(
      "dashboard-takeaway-vat-change-dialog",
      {
        open: true,
        count: 3,
        rates: ["10", "21"],
        earliest: "2027-01-01",
        note: "A change already set for that day is replaced.",
      },
      theme,
    );
    const root = el.shadowRoot!;
    await root.querySelector("wt-dialog")!.updateComplete;
    expect(root.querySelector("wt-dialog")!.open).toBe(true);
    await expectNoA11yViolations(host);
    await chooseOption(root.querySelector("wt-combobox[name=takeawayVatRate]")!, "21");
    await el.updateComplete;
    await expectNoA11yViolations(host);
    el.refusal = { code: "product.invalid", params: { field: "takeawayVatFrom" } };
    await el.updateComplete;
    await expectNoA11yViolations(host);
    el.refusal = { code: "product.takeaway_vat_change_gone", params: { reason: "changed" } };
    await el.updateComplete;
    await expectNoA11yViolations(host);
    root.querySelector("wt-input[name=takeawayVatFrom]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "2026-12-31" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    root.querySelector<HTMLElement>("[data-test=takeaway-vat-save]")!.click();
    await el.updateComplete;
    expect(root.querySelector<WtInput>("wt-input[name=takeawayVatFrom]")!.error).not.toBe("");
    await expectNoA11yViolations(host);
    el.busy = true;
    await el.updateComplete;
    await expectNoA11yViolations(host);
    el.busy = false;
    el.earliest = null;
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("is accessible with a day before today chosen and its note shown", async () => {
    setLocale("en-GB");
    const { el, host } = await mountWidget<TakeawayVatChangeDialog>(
      "dashboard-takeaway-vat-change-dialog",
      {
        open: true,
        productName: "Bottle of house red",
        rates: ["10", "21"],
        today: "2026-11-29",
        earliest: "2026-11-30",
        until: "2027-01-01",
      },
      theme,
    );
    const root = el.shadowRoot!;
    await chooseOption(root.querySelector("wt-combobox[name=takeawayVatRate]")!, "21");
    root.querySelector("wt-input[name=takeawayVatFrom]")!.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "2026-09-15" },
        bubbles: true,
        composed: true,
      }),
    );
    await el.updateComplete;
    const banner = root.querySelector("wt-banner[data-test=takeaway-vat-past-note]")!;
    await expect.poll(() => banner.shadowRoot!.textContent).toContain("is before today");
    await expectNoA11yViolations(host);
  });
});
