import { render } from "lit";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import { setLocale } from "../i18n/t.js";
import { balanceOf, paymentOf } from "../../test/bill-pay-app.js";
import { paymentsList } from "./bill-payments-list.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

const booking = (over: Partial<BillPaymentView> = {}): BillPaymentView => ({
  ...paymentOf({ id: "booking", applied: "10.00", tendered: null, change: null }),
  method: "cash",
  booking: true,
  hasTicket: true,
  left: "10.00",
  tipLeft: "0.00",
  refundable: { applied: "10.00", tip: "0.00" },
  refundableWithoutOwing: "8.00",
  ...over,
});
const cash = (applied: string, over: Partial<BillPaymentView> = {}): BillPaymentView =>
  paymentOf({
    id: "cash",
    applied,
    tendered: applied,
    refundable: { applied, tip: "0.00" },
    ...over,
  });

/** Each payment's "up to" line, then the amount its Refund button is named with. */
async function shown(payments: BillPaymentView[], over: Partial<BillBalance>) {
  const { el } = await mountWidget<HTMLDivElement>("div", {});
  const balance = balanceOf({ payments, ...over });
  const host = { balance, busy: false, showHeading: true, refunded: null, emit: () => {} };
  render(paymentsList(host), el);
  return payments.map(({ id }) => {
    const row = el.querySelector(`[data-payment="${id}"]`)!;
    return [
      row.querySelector("[data-refund-limit]")?.textContent?.trim() ?? null,
      row.querySelector("[data-payment-refund]")!.getAttribute("aria-label")!.split(", ")[1],
    ];
  });
}

const over = (overpaid: string) => ({ saleId: "sale-1", overpaid, outstanding: `-${overpaid}` });

const tipped = cash("5.00", {
  tip: "3.00",
  refundable: { applied: "5.00", tip: "3.00" },
  refundableWithoutOwing: "8.00",
});
const undecided = { ...tipped, refundableWithoutOwing: "3.00" };

it.each<[string, BillPaymentView[], Partial<BillBalance>, [string | null, string][]]>([
  [
    "no more than the bill is overpaid",
    [booking(), cash("2.00", { refundableWithoutOwing: "2.00" })],
    over("8.00"),
    [
      ["up to €8.00", "€8.00"],
      ["up to €2.00", "€2.00"],
    ],
  ],
  [
    "the box's own figure where that is less",
    [
      cash("25.00", { refundableWithoutOwing: "5.00" }),
      cash("30.00", { id: "second", refundableWithoutOwing: "7.00" }),
    ],
    over("12.00"),
    [
      ["up to €5.00", "€5.00"],
      ["up to €7.00", "€7.00"],
    ],
  ],
  ["a lone payment, which has no limit line", [booking()], over("8.00"), [[null, "€8.00"]]],
  ["no tip on an issued bill", [tipped], over("6.00"), [[null, "€5.00"]]],
  [
    "the tip too on a bill not issued",
    [tipped],
    { overpaid: "6.00", outstanding: "-6.00" },
    [[null, "€6.00"]],
  ],
  [
    "the whole payment on a bill not overpaid",
    [undecided],
    { overpaid: "0.00", outstanding: "20.00" },
    [[null, "€8.00"]],
  ],
  [
    "the whole payment on a cancelled bill",
    [undecided],
    { ...over("5.00"), cancelled: true },
    [[null, "€8.00"]],
  ],
])("offers %s, in sight and in the button's name", async (_, payments, bill, offered) => {
  expect(await shown(payments, bill)).toEqual(offered);
});

it("Refund on a used tip names the payment that can give the money back", async () => {
  const { el } = await mountWidget<HTMLDivElement>("div", {});
  const payment = cash("1.00", { fromTip: true, submissionId: "use", id: "transfer" });
  const balance = balanceOf({
    payments: [payment],
    tipsUsed: [{ id: "use", at: payment.createdAt, by: "Alex", amount: "1.00" }],
  });
  const events: unknown[] = [];
  render(
    paymentsList({
      balance,
      busy: false,
      showHeading: true,
      refunded: null,
      emit: (name, detail) => events.push([name, detail]),
    }),
    el,
  );
  const row = el.querySelector("li")!;
  expect(row.querySelector<HTMLElement & { label: string }>("[data-history]")?.label).toBe(
    "€1.00 of the tip used for the bill",
  );
  row.querySelector<HTMLElement>("[data-payment-refund]")!.click();
  expect(events).toEqual([["bill-refund", { paymentId: "transfer" }]]);
});
