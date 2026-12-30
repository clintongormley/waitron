import { expectRefusal } from "../test/order-refusal.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import {
  balanceOf,
  billOf,
  cardPaymentOf,
  emit,
  flush,
  invoiceOf,
  lock,
  money,
  openTable,
  paymentOf,
  resetBillPayDrafts,
  shell,
  showBillFooter,
  stubApi,
  till,
  wholeCard,
} from "../test/bill-pay-app.js";
import {
  deepActive,
  openOtherCard,
  operationField,
  payMessage,
  recordOtherCard,
} from "../test/cash-pay.js";
import { json } from "../test/find-bill-fixtures.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { TillApi } from "./api/client.js";
import type { PartyBill } from "./api/floor-api.js";
import type { BillBalance } from "./api/payments-api.js";
import type { TillApp } from "./till-app.js";
import "./till-app.js";

const originalLocale = currentLocale();
beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const placed = billOf({ status: "placed" });
const partPaid: BillBalance = balanceOf({
  status: "placed",
  received: "40.00",
  outstanding: "80.00",
});
const settled: BillBalance = balanceOf({
  status: "settled",
  received: "120.00",
  outstanding: "0.00",
});

const settledBill = billOf({ status: "settled", outstanding: "0.00", hasPayments: true });

const cashTaken = () =>
  json({
    outcome: "received",
    payment: paymentOf({ applied: "80.00", tendered: "120.00", change: "40.00" }),
    balance: settled,
    invoice: invoiceOf("120.00"),
  });
const cardTaken = () =>
  json({
    outcome: "received",
    payment: cardPaymentOf({ applied: "80.00", entry: "manual" }),
    balance: settled,
    invoice: invoiceOf("120.00"),
  });

const ways = [
  ["Cash", { method: "cash", tendered: "120.00" }, cashTaken, "tender.owed_changed"],
  [
    "Other card machine",
    { method: "manual", otherCardMachineId: "m-1", externalRef: "op-7" },
    cardTaken,
    "tender.owed_changed_manual_card",
  ],
] as const;

const owing: BillBalance = balanceOf({ status: "placed" });
const noLongerOpen = () =>
  json({ error: { code: "working_order.not_open", params: { workingOrderId: "wo-4" } } }, 409);

/**
 * Table 4's placed bill, read as owing €120, behind a real client whose box reads the bill as
 * `balance` once Pay has opened, its first read getting no answer with `unreadOnce`. Every payment
 * POST is kept in `posts`.
 */
async function tablePay(
  balance: BillBalance,
  answer: () => Response,
  afterBills: PartyBill[],
  { smallScreen = false, unreadOnce = false } = {},
) {
  const posts: unknown[] = [];
  let unread = unreadOnce;
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    if ((init?.method ?? "GET") === "GET") {
      if (!unread) return json(balance);
      unread = false;
      throw new TypeError("Failed to fetch");
    }
    posts.push(init?.body ? JSON.parse(String(init.body)) : undefined);
    return answer();
  });
  const box = new TillApi("", fetcher);
  let bills = [placed];
  const api = stubApi({
    getPartyBills: vi.fn(async () => bills),
    getBillBalance: box.getBillBalance.bind(box),
    collectOrder: box.collectOrder.bind(box),
    getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("120.00")),
    getTill: vi.fn().mockResolvedValue({
      ...till,
      capabilities: [...till.capabilities, "hand-keyed-card-payment"],
      otherCardMachines: [{ id: "m-1", name: "Bar terminal", paysInto: "other" }],
    }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen });
  const order = await openTable(el);
  await showBillFooter(order);
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  await vi.waitFor(() => expect(sheet(el)).not.toBeNull());
  expect(amountOn(sheet(el)!)).toBe(money("120.00"));
  bills = afterBills;
  return { el, order, posts, shown: sheet(el)! };
}

const sheet = (el: TillApp) => el.shadowRoot!.querySelector("till-presented-pay-dialog");
const ticket = (el: TillApp) => el.shadowRoot!.querySelector("till-settlement-document-dialog");
const amountOn = (shown: Element) =>
  shown.shadowRoot!.querySelector("[data-quiet-pay-amount]")?.textContent;

it.each(ways)(
  "%s on the table's Pay after another till has part paid the bill sends no payment, says the bill changed and shows what it owes now, and the next one sends that",
  async (_way, detail, answer) => {
    const { el, posts, shown } = await tablePay(partPaid, answer, [
      billOf({ status: "placed", outstanding: "80.00", hasPayments: true }),
    ]);

    emit(shown, "presented-pay", detail);

    await vi.waitFor(() => expect(shown.refusal?.code).toBe("bill.allocation_changed"));
    await vi.waitFor(() => expect(amountOn(shown)).toBe(money("80.00")));
    expect(posts).toEqual([]);
    expect(ticket(el)).toBeNull();
    expect(sheet(el)).toBe(shown);

    emit(shown, "presented-pay", detail);

    await vi.waitFor(() => expect(ticket(el)).not.toBeNull());
    expect(posts).toEqual([expect.objectContaining({ applied: "80.00" })]);
  },
);

it.each(ways)(
  "%s on the table's Pay after another till has settled the bill sends no payment, shows no Paid and says the payment was not recorded",
  async (_way, detail, answer, words) => {
    const { el, posts, shown } = await tablePay(settled, answer, [settledBill]);

    emit(shown, "presented-pay", detail);

    await expectRefusal(el, t(words));
    expect(posts).toEqual([]);
    expect(ticket(el)).toBeNull();
  },
);

it("says the payment was not recorded when reading the bills again moves the till to the table's other bill", async () => {
  const { el, posts, shown } = await tablePay(settled, cashTaken, [
    billOf({ workingOrderId: "wo-9", billNumber: 2 }),
  ]);

  emit(shown, "presented-pay", { method: "cash", tendered: "120.00" });

  await expectRefusal(el, t("tender.owed_changed"));
  expect(sheet(el)).toBeNull();
  expect(posts).toEqual([]);
});

it("does not say so to the next person when the first signs out while the bills are read again", async () => {
  const { el, shown } = await tablePay(settled, cashTaken, [settledBill]);
  let answer!: (bills: PartyBill[]) => void;
  const read = vi.mocked(el.api.getPartyBills);
  read.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const reads = read.mock.calls.length;

  emit(shown, "presented-pay", { method: "cash", tendered: "120.00" });
  await vi.waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(reads));
  emit(shell(el), "logout");
  await vi.waitFor(() => expect(lock(el)).not.toBeNull());
  emit(lock(el), "logged-in", { personId: "p2", displayName: "Berto", permissions: ["sale.take"] });
  await vi.waitFor(() => expect(lock(el)).toBeNull());
  answer([settledBill]);
  await flush(el, 10);

  expect(sheet(el)).toBeNull();
  expect(page.getByText(t("tender.owed_changed")).query()).toBeNull();
});

it.each(ways.flatMap((way) => [["a phone", ...way] as const, ["a wide till", ...way] as const]))(
  "on %s, %s sent again after no answer, on a bill another till has since settled, shows no Paid and says the payment was not recorded",
  async (where, _way, detail, answer, words) => {
    const smallScreen = where === "a phone";
    const { el, order, posts, shown } = await tablePay(settled, answer, [settledBill], {
      smallScreen,
      unreadOnce: true,
    });
    emit(shown, "presented-pay", detail);
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await flush(el);

    if (smallScreen) {
      order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
      await vi.waitFor(() => expect(sheet(el)?.confirmation).toBeDefined());
      emit(sheet(el)!, "presented-pay-resend");
    } else emit(order, "pay-tab", order.paymentConfirmation!.tender);

    await expectRefusal(el, t(words));
    await vi.waitFor(() => expect(order.paymentConfirmation).toBeUndefined());
    expect(sheet(el)).toBeNull();
    expect(posts).toEqual([]);
    expect(ticket(el)).toBeNull();
  },
);

it("cash sent again from a phone after no answer, on a bill another till has since part paid, unlocks Pay on what it owes now and says the bill changed", async () => {
  const { el, order, posts, shown } = await tablePay(
    partPaid,
    cashTaken,
    [billOf({ status: "placed", outstanding: "80.00", hasPayments: true })],
    { smallScreen: true, unreadOnce: true },
  );
  emit(shown, "presented-pay", { method: "cash", tendered: "120.00" });
  await vi.waitFor(() => expect(sheet(el)).toBeNull());
  await flush(el);
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await vi.waitFor(() => expect(sheet(el)?.confirmation).toBeDefined());

  emit(sheet(el)!, "presented-pay-resend");

  await vi.waitFor(() => expect(sheet(el)!.refusal?.code).toBe("bill.allocation_changed"));
  await vi.waitFor(() => expect(amountOn(sheet(el)!)).toBe(money("80.00")));
  expect(sheet(el)!.confirmation).toBeUndefined();
  expect(posts).toEqual([]);
  expect(ticket(el)).toBeNull();
});

it.each(ways)(
  "%s on the table's Pay that the box refuses because another till has just settled the bill closes Pay, shows no Paid and says the payment was not recorded",
  async (_way, detail, _answer, words) => {
    const { el, posts, shown } = await tablePay(owing, noLongerOpen, [settledBill]);

    emit(shown, "presented-pay", detail);

    await expectRefusal(el, t(words));
    expect(posts).toEqual([expect.objectContaining({ applied: "120.00" })]);
    expect(sheet(el)).toBeNull();
    expect(ticket(el)).toBeNull();
  },
);

it.each(ways)(
  "%s sent again from a phone after no answer, which the box refuses because another till has settled the bill, closes Pay, unlocks the bill and says the payment was not recorded",
  async (_way, detail, _answer, words) => {
    let lost = true;
    const { el, order, posts, shown } = await tablePay(
      owing,
      () => {
        if (!lost) return noLongerOpen();
        lost = false;
        throw new TypeError("Failed to fetch");
      },
      [settledBill],
      { smallScreen: true },
    );
    emit(shown, "presented-pay", detail);
    await vi.waitFor(() => expect(sheet(el)).toBeNull());
    await flush(el);
    order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await vi.waitFor(() => expect(sheet(el)?.confirmation).toBeDefined());

    sheet(el)!.shadowRoot!.querySelector<HTMLElement>("[data-presented-pay-resend]")!.click();

    await expectRefusal(el, t(words));
    await vi.waitFor(() => expect(order.paymentConfirmation).toBeUndefined());
    expect(sheet(el)).toBeNull();
    expect(posts).toHaveLength(2);
    expect(posts[1]).toEqual(posts[0]);
    expect(ticket(el)).toBeNull();
  },
);

it("Other card machine pressed for an amount the bill no longer owes returns to Pay's ways, says a charge on the terminal still stands, and forgets the operation number", async () => {
  const { el, posts, shown } = await tablePay(partPaid, cardTaken, [
    billOf({ status: "placed", outstanding: "80.00", hasPayments: true }),
  ]);

  vi.mocked(el.api.previewBillPayment)
    .mockResolvedValueOnce(wholeCard)
    .mockResolvedValueOnce({ ...wholeCard, applied: "80.00", charged: "80.00" });
  await recordOtherCard(shown, "op-7");

  await vi.waitFor(() => expect(amountOn(shown)).toBe(money("80.00")));
  expect(sheet(el)).toBe(shown);
  expect(posts).toEqual([]);
  const manual = shown.shadowRoot!.querySelector("[data-quiet-pay-manual]")!;
  expect(operationField(shown)).toBeNull();
  expect(payMessage(shown)).toBe(t("tender.owed_changed_manual_card"));
  await expect.poll(deepActive).toBe(manual.shadowRoot!.querySelector("button"));

  await openOtherCard(shown);
  expect(operationField(shown)!.value).toBe("");
});

it("closes Pay and says the payment was not recorded when the table's bills cannot be read again", async () => {
  const { el, posts, shown } = await tablePay(partPaid, cashTaken, []);
  vi.mocked(el.api.getPartyBills).mockRejectedValue(new TypeError("Failed to fetch"));

  emit(shown, "presented-pay", { method: "cash", tendered: "120.00" });

  await expectRefusal(el, t("tender.owed_changed"));
  expect(sheet(el)).toBeNull();
  expect(posts).toEqual([]);
});
