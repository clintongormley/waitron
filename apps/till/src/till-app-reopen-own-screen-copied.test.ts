import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flush } from "../test/party-app-fixture.js";
import type { TillApp } from "./till-app.js";
import {
  ID,
  back,
  billsShown,
  box,
  card,
  inOwn,
  openFromBills,
  press,
  resetBox,
} from "./till-app-reopen-own-screen.test-helpers.js";
import { shownBill, type ShownBillReads } from "./state/copied-bill-question.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();
beforeEach(() => {
  vi.setSystemTime(new Date("2026-10-17T10:00:00Z"));
  resetBox();
});
afterEach(() => {
  vi.useRealTimers();
});

const PLACES = [
  { place: "finished table", info: "No. 17 · Table 12 · €40.00" },
  { place: "Counter order", info: "No. 17 · Counter · €40.00" },
];

/** A bill paid €60.00 and now worth €40.00, which came from the old box unless `fromCopy` is off. */
function overpaidAt(place: string, fromCopy: { fromCopy?: true } = { fromCopy: true }) {
  box.listed = { ...box.listed, orderNumber: 17 };
  if (place === "Counter order") box.listed = { ...box.listed, partyId: null, tables: [] };
  box.unchanged = false;
  const money = { total: "40.00", outstanding: "-20.00", overpaid: "20.00" };
  box.bill = { ...money, ...fromCopy };
  const shares = [{ paymentId: "pay-1", amount: "20.00" }];
  const cash = { method: "cash", maximum: "20.00", available: true, reason: null, shares } as const;
  box.balance = {
    ...money,
    received: "60.00",
    payments: [{ ...card, method: "card", entry: "reader" }],
    refundDestinations: {
      overpaid: [cash, { ...cash, method: "card", paymentId: "pay-1" }],
      keptTip: [],
    },
  };
}

const answered = () =>
  vi.fn(async () => {
    delete box.bill.fromCopy;
    box.bill.revision = 7;
    return { revision: 7 };
  });
const question = (el: TillApp) => el.shadowRoot!.querySelector("till-copied-bill-dialog");
const inQuestion = (el: TillApp, selector: string) =>
  question(el)!.shadowRoot!.querySelector<HTMLElement>(selector);
const refund = (el: TillApp) => el.shadowRoot!.querySelector("till-bill-refund-dialog");
const text = (node: Element | null) => node?.textContent.trim().replace(/\s+/g, " ");

async function pressRefund(el: TillApp) {
  await expect.poll(() => inOwn(el, '[data-foot="refund"]')).not.toBeNull();
  press(el, '[data-foot="refund"]');
  await flush(el);
}
async function asks(el: TillApp) {
  await expect.poll(() => question(el)).not.toBeNull();
  await question(el)!.updateComplete;
}

describe.each(PLACES)("a reopened $place copied from the old box", ({ place, info }) => {
  it("asks whether it was already refunded before Refund, then opens Refund", async () => {
    overpaidAt(place);
    const { el, api } = await openFromBills({ answerCopiedBill: answered() });
    const reads = api.getBillReopening!.mock.calls.length;

    await pressRefund(el);

    await asks(el);
    expect(text(inQuestion(el, "[data-copied-heading]"))).toBe("Already refunded?");
    expect(text(inQuestion(el, ".order-info"))).toBe(info);
    expect(text(inQuestion(el, "[data-copied-normal]"))).toBe("Go to Refund");
    expect(inQuestion(el, "[data-copied-paid]")).toBeNull();
    expect(refund(el)).toBeNull();

    inQuestion(el, "[data-copied-normal]")!.click();

    await expect.poll(() => refund(el)?.suggested).toBe("20.00");
    expect(question(el)).toBeNull();
    expect(api.getBillReopening!.mock.calls.length).toBeGreaterThan(reads);
    expect(api.answerCopiedBill!.mock.calls).toEqual([
      [
        ID,
        {
          expectedRevision: 6,
          expectedEdit: { billId: ID, editorVersion: 2, draftId: null, draftRevision: null },
          answer: "normal",
        },
      ],
    ]);
  });

  it("asks nothing once it is answered, or when it is no copy", async () => {
    overpaidAt(place, {});
    const { el } = await openFromBills({ answerCopiedBill: answered() });

    await pressRefund(el);

    await expect.poll(() => refund(el)?.suggested).toBe("20.00");
    expect(question(el)).toBeNull();
  });

  it("asks before the Refund of one payment in View payments", async () => {
    overpaidAt(place);
    Object.assign(box.balance, { outstanding: "0.00", overpaid: "0.00", total: "60.00" });
    Object.assign(box.bill, { outstanding: "0.00", overpaid: "0.00", total: "60.00" });
    box.balance.payments![0]!.refundNeeds = { toCard: "sale.refund", inCash: "sale.refund" };
    const { el } = await openFromBills({ answerCopiedBill: answered() });
    press(el, "[data-view-payments]");
    const payments = () => el.shadowRoot!.querySelector("till-bill-pay-dialog")?.shadowRoot;
    const one = () => payments()?.querySelector<HTMLElement>('[data-payment-refund="pay-1"]');
    await expect.poll(one).toBeTruthy();
    expect(question(el)).toBeNull();

    one()!.click();

    await asks(el);
    expect(text(inQuestion(el, "[data-copied-heading]"))).toBe("Already refunded?");
    expect(refund(el)).toBeNull();
    inQuestion(el, "[data-copied-normal]")!.click();
    await expect.poll(() => refund(el)).not.toBeNull();
  });
});

it("takes the question away with the bill's screen, and answers nothing", async () => {
  overpaidAt("finished table");
  const { el, api } = await openFromBills({ answerCopiedBill: answered() });
  await pressRefund(el);
  await asks(el);

  back(el);

  await expect.poll(() => billsShown(el)).toBe(true);
  await expect.poll(() => question(el)).toBeNull();
  expect(refund(el)).toBeNull();
  expect(api.answerCopiedBill).not.toHaveBeenCalled();
});

it("asks a Counter order's own question when Keep as tip is refused, offering no Paid on the old box", async () => {
  overpaidAt("Counter order");
  const { el } = await openFromBills({
    keepOverpaidAsTip: vi.fn().mockRejectedValue({ code: "copied_bill.unanswered", status: 409 }),
  });
  await expect.poll(() => inOwn(el, "[data-keep-as-tip]")).not.toBeNull();

  pastEarlyPress();
  press(el, "[data-keep-as-tip]");

  await asks(el);
  expect(text(inQuestion(el, "[data-copied-heading]"))).toBe("Has this order been paid?");
  expect(inQuestion(el, "[data-copied-paid]")).toBeNull();
});

it("says nothing of the bill on its own screen when asked about another", () => {
  const bill = { bill: { workingOrderId: ID, reopened: true, fromCopy: true } };
  const reads = {
    counter: null,
    waiting: [],
    partyBills: [],
    paying: null,
    tableTitle: () => "",
    found: null,
    knownBillEdit: () => null,
    own: { billId: ID, bill },
  } as unknown as ShownBillReads;
  expect(shownBill("wo-other", "table", reads)).toMatchObject({ fromCopy: false, reopened: false });
});
