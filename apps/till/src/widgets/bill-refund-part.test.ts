import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { EMPTY_REQUIRED, LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget, segmentedButton, segmentedButtons } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import type { AdjustmentReason, BillPaymentView } from "../api/payments-api.js";
import type { RefundAsk } from "../state/bill-payment.js";
import "./bill-refund-dialog.js";
import type { TillBillRefundDialog } from "./bill-refund-dialog.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

/** A 20.00 meal whose 3.00 tip was typed as 30.00. */
const mistyped: BillPaymentView = {
  id: "pay-1",
  submissionId: "sub-1",
  kind: "contribution",
  shareOf: null,
  method: "card",
  entry: "reader",
  applied: "20.00",
  tip: "30.00",
  tendered: null,
  change: null,
  state: "received",
  createdAt: "2026-09-30T20:00:00.000Z",
  receivedAt: "2026-09-30T20:00:00.000Z",
  refunds: [],
};
const returned = (appliedAmount: string, tipAmount: string) =>
  [
    {
      id: "r-1",
      paymentId: "pay-1",
      submissionId: "s-1",
      appliedAmount,
      tipAmount,
      reason: "Entry error",
      state: "completed",
      createdAt: "2026-09-30T20:10:00.000Z",
      completedAt: "2026-09-30T20:10:00.000Z",
    },
  ] as BillPaymentView["refunds"];
const reasons = [
  {
    id: "error",
    name: "Entry error",
    kind: "void",
    actions: ["cancel"],
    noteRequired: false,
    maxPercentBp: null,
    maxAmount: null,
  } as AdjustmentReason,
];

async function mount(over: Partial<TillBillRefundDialog> = {}) {
  const { el } = await mountWidget<TillBillRefundDialog>("till-bill-refund-dialog", {
    payment: mistyped,
    reasons,
    takesCash: true,
    ...over,
  });
  return el;
}

const root = (el: TillBillRefundDialog) => el.shadowRoot!;
const PART = "wt-segmented-control[name=part]";
const choice = (el: TillBillRefundDialog) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-segmented-control"]>(PART);
const amount = (el: TillBillRefundDialog) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-price-input"]>("[name=amount]")!;
const refund = (el: TillBillRefundDialog) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-refund-continue]")!;
const text = (node: Element | null) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const summary = (el: TillBillRefundDialog) => text(root(el).querySelector("[data-refund-payment]"));
const upTo = (el: TillBillRefundDialog) =>
  [...root(el).querySelectorAll("wt-choice-tile")].map(({ hint }) => hint);
const notice = (el: TillBillRefundDialog) => text(root(el).querySelector("[data-refund-limit]"));

async function pick(el: TillBillRefundDialog, part: "bill" | "tip") {
  segmentedButton(root(el), PART, part)!.click();
  await el.updateComplete;
}
async function keys(el: TillBillRefundDialog, typed: string) {
  for (const key of typed) {
    root(el)
      .querySelector("till-numeric-pad")!
      .shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!
      .click();
    await el.updateComplete;
  }
}
async function giveReason(el: TillBillRefundDialog) {
  root(el)
    .querySelector("[name=reason]")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "error" }, bubbles: true, composed: true }),
    );
  await el.updateComplete;
}
async function press(el: TillBillRefundDialog, selector: string) {
  root(el).querySelector<HTMLElement>(selector)!.click();
  await el.updateComplete;
}
function sent(el: TillBillRefundDialog) {
  const asks: RefundAsk[] = [];
  el.addEventListener("bill-refund-continue", (e) => asks.push((e as CustomEvent).detail));
  return asks;
}

describe("refunding a payment that holds the bill's money and a tip", () => {
  it("opens with neither part chosen, no amount and no limit on any way", async () => {
    const el = await mount();
    expect(segmentedButtons(root(el), PART).map(text)).toEqual(["Bill €20.00", "Tip €30.00"]);
    expect(choice(el)).toMatchObject({
      label: "What is the refund for?",
      hideLabel: true,
      fill: true,
      equalWidth: true,
      required: true,
      value: "",
      invalid: false,
    });
    expect(summary(el)).toBe("Paid by Card");
    expect(amount(el).value).toBe("");
    expect(upTo(el)).toEqual(["", "", ""]);
    expect(text(refund(el))).toBe("Refund");
  });

  it("marks the choice alone on Refund, with no sentence, and sends nothing until one is chosen", async () => {
    const el = await mount();
    const asks = sent(el);
    await keys(el, "27");
    await giveReason(el);
    expect(refund(el).variant).toBe("secondary");
    expect(text(refund(el))).toBe("Refund");
    await press(el, "[data-refund-continue]");
    expect(asks).toEqual([]);
    expect(choice(el)).toMatchObject({ invalid: true, error: "" });
    await expect.poll(() => root(el).activeElement).toBe(choice(el));
    expect(amount(el)).toMatchObject({ value: "27", error: "" });
    expect(refund(el).disabled).toBe(true);
    await pick(el, "tip");
    expect(choice(el)!.invalid).toBe(false);
    expect(refund(el)).toMatchObject({ disabled: false, variant: "primary" });
    await press(el, "[data-refund-continue]");
    expect(asks).toMatchObject([{ appliedAmount: "0.00", tipAmount: "27.00" }]);
  });

  it("marks the choice and the missing reason together", async () => {
    const el = await mount();
    await press(el, "[data-refund-continue]");
    expect(choice(el)!.invalid).toBe(true);
    expect(root(el).querySelector("[name=reason]")).toMatchObject({ error: EMPTY_REQUIRED });
    expect(amount(el)).toMatchObject({ error: "", invalid: false });
  });

  it("gives 27.00 of the tip back as tip alone", async () => {
    const el = await mount();
    const asks = sent(el);
    await pick(el, "tip");
    expect(amount(el).value).toBe("30.00");
    expect(upTo(el)).toEqual(Array(3).fill("up to €30.00"));
    await giveReason(el);
    await press(el, '[data-way="pay-1"]');
    await keys(el, "27");
    expect(upTo(el)).toEqual(Array(3).fill("up to €27.00"));
    expect(text(refund(el))).toBe("Refund €27.00");
    await press(el, "[data-refund-continue]");
    expect(asks).toEqual([{ appliedAmount: "0.00", tipAmount: "27.00", reason: "Entry error" }]);
  });

  it("gives the bill's whole part back with none of the tip", async () => {
    const el = await mount();
    const asks = sent(el);
    await pick(el, "bill");
    expect(amount(el).value).toBe("20.00");
    await giveReason(el);
    await press(el, '[data-way="pay-1"]');
    await press(el, "[data-refund-continue]");
    expect(asks).toEqual([{ appliedAmount: "20.00", tipAmount: "0.00", reason: "Entry error" }]);
  });

  it.each([
    ["bill", "20.01", "€20.00"],
    ["tip", "30.01", "€30.00"],
  ] as const)("refuses more than is left of the %s", async (part, typed, most) => {
    const el = await mount();
    const asks = sent(el);
    await pick(el, part);
    await giveReason(el);
    await keys(el, typed);
    await press(el, "[data-refund-continue]");
    expect(amount(el).error).toBe(`The amount must be over 0 and up to ${most}.`);
    expect(asks).toEqual([]);
  });

  it("keeps a typed amount, and gives no notice, when staff change from Tip to Bill", async () => {
    const el = await mount();
    await pick(el, "tip");
    await pick(el, "bill");
    expect(amount(el).value).toBe("20.00");
    expect(notice(el)).toBe("");
    await keys(el, "25");
    expect(notice(el)).toBe("");
    expect(amount(el)).toMatchObject({ value: "25", error: "" });
    await pick(el, "tip");
    expect(amount(el)).toMatchObject({ value: "25", error: "" });
    await pick(el, "bill");
    expect(notice(el)).toBe("");
    expect(amount(el)).toMatchObject({ value: "25", error: "" });
  });

  it("says when another till refunds from the chosen part, and marks an amount now too much", async () => {
    const el = await mount();
    await pick(el, "tip");
    el.payment = { ...mistyped, refunds: returned("0.00", "3.00") };
    await el.updateComplete;
    expect(segmentedButtons(root(el), PART).map(text)).toEqual(["Bill €20.00", "Tip €27.00"]);
    expect(amount(el).value).toBe("27.00");
    expect(notice(el)).toBe("up to €27.00");
    await keys(el, "25");
    el.payment = { ...mistyped, refunds: returned("0.00", "10.00") };
    await el.updateComplete;
    expect(amount(el).error).toBe("The amount must be over 0 and up to €20.00.");
    expect(notice(el)).toBe("The amount must be over 0 and up to €20.00.");
    await pick(el, "bill");
    expect(notice(el)).toBe("");
  });

  it("gives no notice of a limit while nothing is chosen", async () => {
    const el = await mount();
    await keys(el, "25");
    el.payment = { ...mistyped, refunds: returned("0.00", "15.00") };
    await el.updateComplete;
    expect(notice(el)).toBe("");
    expect(amount(el)).toMatchObject({ value: "25", error: "" });
  });

  it("marks an amount typed before choosing when only a smaller part is left", async () => {
    const el = await mount();
    await keys(el, "25");
    el.payment = { ...mistyped, refunds: returned("0.00", "30.00") };
    await el.updateComplete;
    expect(choice(el)).toBeNull();
    expect(summary(el)).toBe("Paid by Card Bill €20.00");
    expect(amount(el).error).toBe("The amount must be over 0 and up to €20.00.");
  });

  it.each([
    ["tip", returned("20.00", "0.00"), "Tip €30.00", ["0.00", "30.00"]],
    ["bill", returned("0.00", "30.00"), "Bill €20.00", ["20.00", "0.00"]],
  ] as const)(
    "shows one line when only the %s is left",
    async (_, refunds, line, [applied, tip]) => {
      const el = await mount({ payment: { ...mistyped, refunds: [...refunds] } });
      const asks = sent(el);
      expect(choice(el)).toBeNull();
      expect(summary(el)).toBe(`Paid by Card ${line}`);
      await giveReason(el);
      await press(el, "[data-refund-continue]");
      expect(asks).toMatchObject([{ appliedAmount: applied, tipAmount: tip }]);
    },
  );

  it("offers only the tip of a payment whose receipt the bill's receipt took off", async () => {
    const el = await mount({
      payment: { ...mistyped, takenOffBy: { saleId: "table-sale", invoiceNumber: "A/45" } },
    });
    expect(choice(el)).toBeNull();
    expect(summary(el)).toBe("Paid by Card Tip €30.00");
    expect(amount(el).value).toBe("30.00");
  });

  it("keeps what was paid for a payment that never had a tip", async () => {
    const el = await mount({
      payment: { ...mistyped, tip: "0.00", refunds: returned("5.00", "0.00") },
    });
    expect(choice(el)).toBeNull();
    expect(summary(el)).toBe("Paid by Card Paid €20.00");
    expect(amount(el).value).toBe("15.00");
  });

  it("offers a suggested part of the bill's money under Bill, never under Tip", async () => {
    const el = await mount({ suggested: "12.50" });
    expect(amount(el).value).toBe("");
    await pick(el, "bill");
    expect(amount(el).value).toBe("12.50");
    await pick(el, "tip");
    expect(amount(el).value).toBe("30.00");
  });

  it.each([
    ["bill", "Bill €20.00", "€20.00"],
    ["tip", "Tip €30.00", "€30.00"],
  ] as const)("names the %s alone on the separate terminal's step", async (part, line, most) => {
    const el = await mount({ payment: { ...mistyped, entry: "manual" } });
    await pick(el, part);
    await giveReason(el);
    await press(el, '[data-way="pay-1"]');
    el.terminal = true;
    await el.updateComplete;
    expect(choice(el)).toBeNull();
    expect(summary(el)).toBe(`Paid by Card ${line}`);
    expect(text(root(el).querySelector("[data-refund-terminal]"))).toContain(`Refund ${most} on`);
  });

  it("asks for the right a cash tip needs only once Tip is chosen", async () => {
    const el = await mount({
      payment: { ...mistyped, method: "cash", entry: null },
      needsApproval: { card: false, cash: false, tipInCash: true },
      terminal: true,
    });
    const step = () => text(root(el).querySelector("[data-refund-terminal]"));
    const without = async (part: "bill" | "tip") => {
      el.terminal = false;
      await el.updateComplete;
      await pick(el, part);
      el.terminal = true;
      await el.updateComplete;
      return step();
    };
    expect(await without("bill")).not.toContain("PIN");
    expect(await without("tip")).toContain("PIN");
  });

  it("clears the choice when the window moves to another payment", async () => {
    const el = await mount();
    await pick(el, "tip");
    el.payment = { ...mistyped, id: "pay-2" };
    await el.updateComplete;
    expect(choice(el)!.value).toBe("");
    expect(amount(el).value).toBe("");
  });
});

class PartLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  closes = 0;
  override render() {
    return html`<till-bill-refund-dialog
        .payment=${mistyped}
        .takesCash=${true}
        .reasons=${reasons}
        @bill-refund-close=${() => this.closes++}
      ></till-bill-refund-dialog>
      ${this.leave.render({ heading: "h", message: "m", keepLabel: "k", discardLabel: "d" })}`;
  }
}
customElements.define("part-leave-test-app", PartLeaveApp);

it("counts a chosen part as unsaved, and keeps it on coming back to the window", async () => {
  const { el: app } = await mountWidget<PartLeaveApp>("part-leave-test-app", {});
  const el = app.shadowRoot!.querySelector("till-bill-refund-dialog")!;
  await el.updateComplete;
  const unload = () => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };
  expect(unload()).toBe(false);
  await userEvent.click(page.elementLocator(segmentedButton(root(el), PART, "tip")!));
  await el.updateComplete;
  expect(unload()).toBe(true);
  const ask = async (answer: "keep" | "discard") => {
    await userEvent.keyboard("{Escape}");
    const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await expect.poll(() => q.open).toBe(true);
    await q.updateComplete;
    q.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${answer}]`)!.click();
  };
  await ask("keep");
  await expect.poll(() => app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(choice(el)!.value).toBe("tip");
  expect(amount(el).value).toBe("30.00");

  el.terminal = true;
  await el.updateComplete;
  el.terminal = false;
  await el.updateComplete;
  expect(choice(el)!.value).toBe("tip");
  expect(app.closes).toBe(0);

  await ask("discard");
  await expect.poll(() => app.closes).toBe(1);
  await el.updateComplete;
  expect(choice(el)!.value).toBe("");
  expect(unload()).toBe(false);
});
