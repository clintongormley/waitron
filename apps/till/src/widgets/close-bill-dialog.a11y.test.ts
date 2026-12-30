import { afterEach, describe, expect, it } from "vitest";
import { noPrinter } from "../../test/pay-equipment-fixtures.js";
import { setLocale } from "../i18n/t.js";
import "./close-bill-dialog.js";
import type { CloseBillStep, TillCloseBillDialog } from "./close-bill-dialog.js";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";

usePressClock();
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

type Offer = NonNullable<CloseBillStep["offer"]>;
const offer: Offer = {
  extra: "0.00",
  mayPrint: true,
  emailAvailable: true,
  equipment: noPrinter,
  correctionDue: { fullInvoice: false },
};
const acme: Partial<CloseBillStep> = {
  invoice: { name: "Acme SL", delivery: null, receiptAllowed: true },
  customer: { taxId: "B12345674" },
  offer: { ...offer, correctionDue: { fullInvoice: false, files: "new" } },
};
const noWay = { mayPrint: false, emailAvailable: false };

describe.each(["light", "dark"] as const)("till-close-bill-dialog a11y (%s theme)", (theme) => {
  async function mount(over: Partial<CloseBillStep> = {}) {
    setLocale("es-ES");
    const step: CloseBillStep = {
      billName: "Bill 1",
      amount: "52.00",
      overpaid: false,
      busy: false,
      waiting: false,
      offer,
      invoice: null,
      customer: null,
      invoiceOffered: true,
      readOnly: false,
      send() {},
      cancel() {},
      onChange() {},
      onReceipt() {},
      ...over,
    };
    const mounted = await mountWidget<TillCloseBillDialog>(
      "till-close-bill-dialog",
      { step, tableName: "Table 7" },
      theme,
    );
    await mounted.el.updateComplete;
    return { ...mounted, root: mounted.el.shadowRoot! };
  }

  it.each<[string, Partial<CloseBillStep>, string]>([
    ["asking to print or email a receipt", {}, "wt-segmented-control"],
    ["asking to print or email a full invoice", acme, "till-pay-invoice-line .receipt-way"],
    [
      "with no way to send a receipt",
      { offer: { ...offer, ...noWay }, invoiceOffered: false },
      "wt-dialog .receipt-unavailable",
    ],
    [
      "with no way to send a full invoice",
      { ...acme, offer: { ...acme.offer!, ...noWay }, invoiceOffered: false },
      "till-pay-invoice-line .receipt-unavailable",
    ],
    ["refused", { refusal: "The box did not answer." }, "wt-form-actions"],
    ["busy", { busy: true }, "[data-close-bill][loading]"],
  ])("has no violations %s", async (_state, over, drawn) => {
    const { root, host } = await mount(over);
    expect(root.querySelector(drawn)).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("has no violations with the email address marked", async () => {
    const { el, host, root } = await mount();
    root
      .querySelector("wt-segmented-control")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "email" } }));
    await el.updateComplete;
    pastEarlyPress();
    root.querySelector<HTMLElement>("[data-close-bill]")!.click();
    await el.updateComplete;
    expect(root.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input")!.error).not.toBe("");
    await expectNoA11yViolations(host);
  });
});
