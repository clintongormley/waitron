import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "../i18n/t.js";
import { noPrinter, receiptPrinterEquipment } from "../../test/pay-equipment-fixtures.js";
import { text } from "../../test/bill-pay-app.js";
import "./close-bill-dialog.js";
import type { CloseBillStep, TillCloseBillDialog } from "./close-bill-dialog.js";
import { holdPressClock, pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

usePressClock();
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const ANA = "ana@example.com";
const EVA = "eva@example.com";
type Offer = NonNullable<CloseBillStep["offer"]>;
const offerOf = (over: Partial<Offer> = {}): Offer => ({
  extra: "0.00",
  mayPrint: true,
  emailAvailable: true,
  equipment: receiptPrinterEquipment() as Offer["equipment"],
  correctionDue: { fullInvoice: false, emailedTo: ANA },
  ...over,
});
const acme = (receiptAllowed: boolean) => ({ name: "Acme SL", delivery: null, receiptAllowed });

async function open(over: Partial<CloseBillStep> = {}) {
  const step: CloseBillStep = {
    billName: "Bill 1",
    amount: "52.00",
    overpaid: false,
    busy: false,
    waiting: false,
    offer: offerOf(),
    invoice: null,
    customer: null,
    invoiceOffered: true,
    readOnly: false,
    send: vi.fn(),
    cancel: vi.fn(),
    onChange: vi.fn(),
    onReceipt: vi.fn(),
    ...over,
  };
  const { el } = await mountWidget<TillCloseBillDialog>("till-close-bill-dialog", {
    step,
    tableName: "Table 7",
  });
  await el.updateComplete;
  pastEarlyPress();
  return { el, step };
}
const root = (el: TillCloseBillDialog) => el.shadowRoot!;
const ways = (el: TillCloseBillDialog) => {
  const control =
    root(el).querySelector<HTMLElementTagNameMap["wt-segmented-control"]>("wt-segmented-control");
  return control && [control.options.map(({ label }) => label), control.value];
};
const field = (el: TillCloseBillDialog) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-input"]>(".receipt-way wt-input");
const close = (el: TillCloseBillDialog) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-close-bill]")!;
async function choose(el: TillCloseBillDialog, value: "print" | "email") {
  root(el)
    .querySelector("wt-segmented-control")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await el.updateComplete;
}
async function type(el: TillCloseBillDialog, value: string) {
  field(el)!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await el.updateComplete;
}
const lineRoot = (el: TillCloseBillDialog) =>
  root(el).querySelector("till-pay-invoice-line")?.shadowRoot;

describe("the page Close opens on a reopened bill", () => {
  it.each([
    [false, "52.00", ["Still to pay", "€52.00"]],
    [true, "9.50", ["Overpaid", "€9.50"]],
  ])("names the bill and its amount (overpaid %s)", async (overpaid, amount, said) => {
    const { el } = await open({ overpaid, amount });
    const bar = root(el).querySelector("wt-top-bar")!;
    expect([bar.heading, bar.subtitle, bar.backLabel]).toEqual(["Close", "Bill 1", "Table 7"]);
    const block = root(el).querySelector("wt-amount-block")!;
    expect([
      text(block.querySelector("[slot=label]")),
      text(block.querySelector("[data-quiet-pay-amount]")),
    ]).toEqual(said);
    expect(text(close(el))).toBe("Close");
  });

  it("shows no amount when nothing is left to pay or give back", async () => {
    const { el } = await open({ amount: "0.00" });
    expect(root(el).querySelector("wt-amount-block")!.checkVisibility()).toBe(false);
    expect(ways(el)).toEqual([["Print receipt", "Email receipt"], "print"]);
    expect(text(close(el))).toBe("Close");
  });

  it.each([
    ["is assigned", receiptPrinterEquipment()],
    ["is not assigned", noPrinter],
  ])("asks how the receipt goes, on Print, where a printer %s", async (_, equipment) => {
    const { el, step } = await open({ offer: offerOf({ equipment: equipment as never }) });
    expect(ways(el)).toEqual([["Print receipt", "Email receipt"], "print"]);
    close(el).click();
    expect(vi.mocked(step.send).mock.calls).toEqual([[""]]);
  });

  it("emails to the last address, or to the one typed", async () => {
    const { el, step } = await open();
    await choose(el, "email");
    expect([field(el)!.value, field(el)!.required]).toEqual([ANA, true]);
    close(el).click();
    await type(el, EVA);
    close(el).click();
    expect(vi.mocked(step.send).mock.calls).toEqual([[ANA], [EVA]]);
  });

  it("marks an address that is no address, and sends nothing", async () => {
    const { el, step } = await open();
    await choose(el, "email");
    await type(el, "eva");
    close(el).click();
    await el.updateComplete;
    expect(step.send).not.toHaveBeenCalled();
    expect([field(el)!.error !== "", close(el).disabled]).toEqual([true, true]);
  });

  it.each([
    ["new", { fullInvoice: false, files: "new" as const, emailedTo: EVA }, "email", "Invoice"],
    ["new, to print", { fullInvoice: false, files: "new" as const }, "print", "Invoice"],
    ["corrected", { fullInvoice: true, emailedTo: EVA }, "print", "Invoice correction"],
  ])(
    "starts a full invoice on the way saved for it: %s",
    async (_, correctionDue, way, heading) => {
      const { el } = await open({ offer: offerOf({ correctionDue }), invoice: acme(false) });
      expect(ways(el)).toEqual([["Print invoice", "Email invoice"], way]);
      expect(root(el).querySelector("wt-segmented-control")!.label).toBe(heading);
      expect(lineRoot(el)!.querySelector("[data-receipt-instead]")).toBeNull();
      expect(lineRoot(el)!.querySelector("[data-pay-invoice-delivery]")).toBeNull();
      expect(root(el).querySelector(".receipt-heading")).toBeNull();
    },
  );

  it("names a full invoice's customer with no Change and no Receipt instead where it is read only", async () => {
    const { el } = await open({ invoice: acme(true), readOnly: true });
    expect(text(lineRoot(el)!.querySelector("[data-pay-invoice-text]"))).toBe(
      "Full invoice · Acme SL",
    );
    expect(lineRoot(el)!.querySelector("wt-button")).toBeNull();
  });

  it("ignores a second press meant for Receipt instead that lands on Close, then takes the next", async () => {
    const offer = offerOf({ mayPrint: false, emailAvailable: false });
    const { el, step } = await open({ offer, invoice: acme(true), invoiceOffered: false });
    root(el).querySelector("till-pay-invoice-line")!.focus();
    holdPressClock();
    el.step = { ...step, invoice: null };
    await expect.poll(() => root(el).activeElement === close(el)).toBe(true);
    const press = () => {
      close(el).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      close(el).click();
    };
    press();
    expect(step.send).not.toHaveBeenCalled();
    pastEarlyPress();
    press();
    expect(vi.mocked(step.send).mock.calls).toEqual([[""]]);
  });

  it("leaves the focus where staff moved it while the customer was taken back", async () => {
    const { el } = await open({ invoice: acme(true) });
    const bar = root(el).querySelector("wt-top-bar")!;
    bar.shadowRoot!.querySelector<HTMLElement>("button, wt-button")!.focus();
    expect(root(el).activeElement).toBe(bar);
    await el.focusInvoice();
    expect(root(el).activeElement).toBe(bar);
  });

  it("asks nothing where the till prints and cannot email", async () => {
    const { el, step } = await open({ offer: offerOf({ emailAvailable: false }) });
    expect([ways(el), root(el).querySelector(".receipt-unavailable")]).toEqual([null, null]);
    close(el).click();
    expect(vi.mocked(step.send).mock.calls).toEqual([[""]]);
  });

  it("takes an empty address where the till may not print", async () => {
    const correctionDue = { fullInvoice: false };
    const { el, step } = await open({ offer: offerOf({ mayPrint: false, correctionDue }) });
    expect([ways(el), field(el)!.required]).toEqual([null, false]);
    close(el).click();
    await type(el, EVA);
    close(el).click();
    expect(vi.mocked(step.send).mock.calls).toEqual([[""], [EVA]]);
  });

  it.each([
    ["receipt", { fullInvoice: false }],
    ["invoice", { fullInvoice: false, files: "new" as const }],
    ["invoice", { fullInvoice: true, files: "new" as const }],
  ])("says the %s can go no way, and still closes (%o)", async (document, correctionDue) => {
    const offer = offerOf({ mayPrint: false, emailAvailable: false, correctionDue });
    const { el, step } = await open({ offer, invoiceOffered: false });
    expect(text(root(el).querySelector(".receipt-unavailable"))).toBe(
      `The ${document} cannot be printed or emailed.`,
    );
    expect(lineRoot(el)).toBeUndefined();
    close(el).click();
    expect(vi.mocked(step.send).mock.calls).toEqual([[""]]);
  });

  it("keeps the choice and the address under a refusal, and starts again for another document", async () => {
    const { el, step } = await open();
    await choose(el, "email");
    await type(el, EVA);
    el.step = { ...step, busy: true };
    await el.updateComplete;
    expect([close(el).loading, close(el).disabled]).toEqual([true, true]);
    el.step = { ...step, waiting: true, offer: null };
    await el.updateComplete;
    expect([close(el).loading, close(el).disabled]).toEqual([false, true]);
    el.step = { ...step, refusal: "The box did not answer." };
    await el.updateComplete;
    expect(root(el).querySelector("wt-form-actions")!.error).toBe("The box did not answer.");
    expect([ways(el)![1], field(el)!.value]).toEqual(["email", EVA]);

    const correctionDue = { fullInvoice: false, files: "new" as const };
    el.step = { ...step, offer: offerOf({ correctionDue }), invoice: acme(true) };
    await el.updateComplete;
    expect(ways(el)![1]).toBe("print");
  });

  it("ignores a second tap of the Close that opened it", async () => {
    const { el, step } = await open();
    el.remove();
    holdPressClock();
    const fresh = await mountWidget<TillCloseBillDialog>("till-close-bill-dialog", { step });
    await fresh.el.updateComplete;
    const tap = () => {
      const pointer = new PointerEvent("pointerdown", { bubbles: true, composed: true });
      close(fresh.el).dispatchEvent(pointer);
      close(fresh.el).click();
    };
    tap();
    expect(step.send).not.toHaveBeenCalled();
    pastEarlyPress();
    tap();
    expect(step.send).toHaveBeenCalledOnce();
  });

  it("raises the customer's choices, and goes back, only while the box is not answering", async () => {
    const { el, step } = await open({ invoice: acme(true) });
    const press = (name: string) =>
      lineRoot(el)!.querySelector<HTMLElement>(`[data-${name}]`)!.click();
    const back = () => {
      const bar = root(el).querySelector("wt-top-bar")!;
      bar.dispatchEvent(new CustomEvent("wt-back", { bubbles: true, composed: true }));
    };
    el.step = { ...step, waiting: true };
    await el.updateComplete;
    press("change-invoice");
    press("receipt-instead");
    expect([step.onChange, step.onReceipt].map((fn) => vi.mocked(fn).mock.calls.length)).toEqual([
      0, 0,
    ]);
    el.step = { ...step, busy: true };
    await el.updateComplete;
    back();
    await el.updateComplete;
    expect(step.cancel).not.toHaveBeenCalled();
    el.step = step;
    await el.updateComplete;
    press("change-invoice");
    press("receipt-instead");
    back();
    await expect.poll(() => vi.mocked(step.cancel).mock.calls.length).toBe(1);
    expect([step.onChange, step.onReceipt].map((fn) => vi.mocked(fn).mock.calls.length)).toEqual([
      1, 1,
    ]);
  });
});
