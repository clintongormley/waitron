import { expect, it } from "vitest";
import { owing } from "../../test/find-bill-fixtures.js";
import type { BillPaying } from "../state/table-pay-quote.js";
import { directBillRefund } from "./till-bill-refund.js";

const overpaid = { ...owing, received: "60.00", outstanding: "0.00", overpaid: "8.00" };

it.each([
  ["a payment is unconfirmed", { refusal: { code: "network" } }, "bill_pay.unconfirmed"],
  ["a payment is going", { busy: true }, { code: "order.payment_in_flight" }],
  ["Pay was refused", { refusal: { code: "bill.changed" } }, "sale.error"],
  ["no payment can give it back", {}, "bill_refund.no_eligible_payment"],
])("opens no refund and says why when %s", (_, pay, error) => {
  const open = { refusal: null, balance: overpaid, busy: false, ...pay } as unknown as BillPaying;
  const order = { surface: "table", billId: "wo-52", visit: 1 } as const;
  expect(directBillRefund(1, open, order, () => true)).toEqual({ error });
});
