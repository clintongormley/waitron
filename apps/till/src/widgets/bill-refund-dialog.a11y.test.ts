import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { formatMoney } from "@waitron/shared";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  segmentedButton,
} from "./test-helpers.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import "./bill-refund-dialog.js";
import type { TillBillRefundDialog } from "./bill-refund-dialog.js";
import type { AdjustmentReason, BillPaymentView } from "../api/payments-api.js";
import { devicesWith, noPrinter } from "../../test/pay-equipment-fixtures.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("es-ES"));

const card: BillPaymentView = {
  id: "pay-1",
  submissionId: "sub-1",
  kind: "contribution",
  shareOf: null,
  method: "card",
  entry: "manual",
  applied: "40.00",
  tip: "5.00",
  tendered: null,
  change: null,
  state: "received",
  createdAt: "2026-09-30T20:00:00.000Z",
  receivedAt: "2026-09-30T20:00:00.000Z",
  refunds: [],
};

const reasons = [
  { id: "twice", name: "Charged twice", noteRequired: false },
  { id: "other", name: "Other", noteRequired: true },
].map(
  (reason) =>
    ({
      ...reason,
      kind: "void",
      actions: ["cancel"],
      maxPercentBp: null,
      maxAmount: null,
    }) as AdjustmentReason,
);

const pressed = async (el: TillBillRefundDialog, selector: string) => {
  el.shadowRoot!.querySelector<HTMLElement>(selector)!.click();
  await el.updateComplete;
};

describe.each(["light", "dark"] as const)("till-bill-refund-dialog a11y (%s theme)", (theme) => {
  const mount = (over: Partial<TillBillRefundDialog> = {}) =>
    mountWidget<TillBillRefundDialog>(
      "till-bill-refund-dialog",
      { payment: card, reasons, ...over },
      theme,
    );

  it("has no violations giving back the whole payment", async () => {
    const { host } = await mount({ devices: devicesWith(noPrinter) });
    await expectNoA11yViolations(host);
  });

  it("has no violations with every field marked", async () => {
    const { el, host } = await mount({ payment: { ...card, tip: "0.00" } });
    const input = el
      .shadowRoot!.querySelector("wt-price-input[name=amount]")!
      .shadowRoot!.querySelector("input")!;
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await pressed(el, "[data-refund-continue]");
    await expectNoA11yViolations(host);
  });

  it("has no violations with neither part chosen, marked", async () => {
    const { el, host } = await mount();
    await pressed(el, "[data-refund-continue]");
    await expectNoA11yViolations(host);
  });

  it("has no violations with the reason drop-down and Other's note marked", async () => {
    const { el, host } = await mount();
    el.shadowRoot!.querySelector("wt-combobox[name=reason]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "other" }, bubbles: true, composed: true }),
    );
    await el.updateComplete;
    await pressed(el, "[data-refund-continue]");
    await expectNoA11yViolations(host);
  });

  it("has no violations once the tip is chosen", async () => {
    const { el, host } = await mount();
    segmentedButton(el.shadowRoot!, "[name=part]", "tip")!.click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("has no violations when the reasons could not be read", async () => {
    const { host } = await mount({ reasons: null });
    await expectNoA11yViolations(host);
  });

  it("has no violations opening on a suggested part of a card taken at a reader", async () => {
    const { host } = await mount({ payment: { ...card, entry: "reader" }, suggested: "20.00" });
    await expectNoA11yViolations(host);
  });

  it("has no violations on the Spanish overpaid sheet", async () => {
    const last4 = "0817";
    const excess = "10.00";
    const first = { ...card, entry: "reader" as const, cardLast4: last4 };
    const bill = fill(t("bill_refund.table_bill"), {
      bill: fill(t("floor.unsent_bill"), { n: "1" }),
    });
    const { host } = await mount({
      payment: first,
      devices: devicesWith(noPrinter),
      suggested: excess,
      overpaid: { bill, excess, payments: [first, { ...card, id: "pay-2" }] },
    });
    if (theme === "light") {
      const heading = fill(t("bill_refund.overpaid_title"), {
        amount: formatMoney(excess, currentLocale()),
        bill,
      });
      const payment = fill(t("bill_refund.card_digits"), { last4 });
      await expect.element(page.getByRole("dialog", { name: heading })).toBeVisible();
      await expect
        .element(page.getByRole("button", { name: t("bill_refund.close") }))
        .toBeVisible();
      await expect.element(page.getByRole("button", { name: payment }).first()).toBeVisible();
    }
    await expectNoA11yViolations(host);
  });

  it("has no violations giving a contribution back, with a refusal above the action", async () => {
    const { host } = await mount({
      payment: { ...card, method: "cash", tip: "0.00" },
      refusal: { code: "bill.refund_in_progress" },
    });
    await expectNoA11yViolations(host);
  });

  it("has no violations asking to give a card back on its terminal, while it is sent", async () => {
    const { el, host } = await mount();
    segmentedButton(el.shadowRoot!, "[name=part]", "tip")!.click();
    await el.updateComplete;
    el.terminal = true;
    el.busy = true;
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });
});
