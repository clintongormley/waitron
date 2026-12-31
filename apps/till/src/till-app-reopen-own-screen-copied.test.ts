import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cash, choosePayWay, dialog, inDialog, takenOf, till } from "../test/bill-pay-app.js";
import { takeCash } from "../test/cash-pay.js";
import { banner, emit, flush, mountApp, shell } from "../test/party-app-fixture.js";
import { coffee, toCounter } from "../test/till-app-fixture.js";
import type { TillApp } from "./till-app.js";
import {
  CLOSE,
  ID,
  back,
  balance,
  billRowOf,
  billsShown,
  box,
  boxApi,
  card,
  closeChanged,
  closePage,
  foot,
  inOwn,
  openFromBills,
  own,
  press,
  pressClose,
  receipt,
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
  { place: "finished table", at: "Table 12", asked: "Has this table paid?" },
  { place: "Counter order", at: "Counter", asked: "Has this order been paid?" },
];

const listedAt = (place: string) => {
  box.listed = { ...box.listed, orderNumber: 17 };
  if (place === "Counter order") box.listed = { ...box.listed, partyId: null, tables: [] };
};

/** A bill paid €60.00 and now worth €40.00, which came from the old box unless `fromCopy` is off. */
function overpaidAt(place: string, fromCopy: { fromCopy?: true } = { fromCopy: true }) {
  listedAt(place);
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

describe.each(PLACES)("a reopened $place copied from the old box", ({ place, at, asked }) => {
  it("asks whether it was already refunded before Refund, then opens Refund", async () => {
    overpaidAt(place);
    const { el, api } = await openFromBills({ answerCopiedBill: answered() });
    const reads = api.getBillReopening!.mock.calls.length;

    await pressRefund(el);

    await asks(el);
    expect(text(inQuestion(el, "[data-copied-heading]"))).toBe("Already refunded?");
    expect(text(inQuestion(el, ".order-info"))).toBe(`No. 17 · ${at} · €40.00`);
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

  it("asks whether it was already refunded when Keep as tip is refused, and keeps it only when pressed again", async () => {
    overpaidAt(place);
    const { el, api } = await openFromBills({
      answerCopiedBill: answered(),
      keepOverpaidAsTip: vi.fn(async () => {
        if (box.bill.fromCopy) throw { code: "copied_bill.unanswered", status: 409 };
        return balance;
      }),
    });
    const keep = async () => {
      await expect
        .poll(() => inOwn(el, "[data-keep-as-tip]")?.hasAttribute("disabled"))
        .toBe(false);
      pastEarlyPress();
      press(el, "[data-keep-as-tip]");
    };
    await keep();
    await asks(el);
    expect(text(inQuestion(el, "[data-copied-heading]"))).toBe("Already refunded?");
    expect(text(inQuestion(el, "[data-copied-normal]"))).toBe("Not refunded");
    inQuestion(el, "[data-copied-back]")!.click();
    await expect.poll(() => question(el)).toBeNull();
    expect(api.answerCopiedBill).not.toHaveBeenCalled();

    await keep();
    await asks(el);
    inQuestion(el, "[data-copied-normal]")!.click();
    await expect.poll(() => question(el)).toBeNull();
    await flush(el);
    expect(api.keepOverpaidAsTip).toHaveBeenCalledTimes(2);

    await keep();
    await expect.poll(() => api.keepOverpaidAsTip!.mock.calls.length).toBe(3);
    await flush(el);
    expect(question(el)).toBeNull();
    expect(api.answerCopiedBill).toHaveBeenCalledOnce();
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

  it("asks before Pay, keeps the Counter's unsaved order, and then takes the payment", async () => {
    listedAt(place);
    box.unchanged = false;
    box.bill = { outstanding: "20.00", fromCopy: true };
    box.balance = { received: "40.00", outstanding: "20.00" };
    Object.assign(box.listed, { state: "part-paid", paid: "40.00", stillOwed: "20.00" });
    const api = boxApi({
      answerCopiedBill: answered(),
      getTill: vi.fn().mockResolvedValue({
        ...till,
        capabilities: ["print-receipt", "take-cash", "take-orders"],
      }),
      retrieveWorkingOrder: vi.fn(async () => ({
        zoneId: null,
        kitchenNote: {
          scope: { workingOrderId: ID },
          note: null,
          revision: 0,
          ownerRevision: 7,
        },
        id: ID,
        orderNumber: 17,
        label: null,
        revision: 7,
        discounts: [],
        lines: [{ menuItemId: "menu-item-cafe-0", productId: "cafe", quantity: "5.000" }],
      })),
      takeBillPayment: vi.fn(async () => {
        box.bill.outstanding = "0.00";
        box.balance = { received: "60.00", outstanding: "0.00" };
        return takenOf(
          { id: "cash-2", applied: "20.00", tendered: "20.00", change: "0.00" },
          { ...balance, ...box.balance },
        );
      }),
      previewBillPayment: vi.fn().mockResolvedValue(cash("20.00", "0.00")),
    });
    const { el } = await mountApp(api);
    const { store } = await toCounter(el, true, ["payment.take"]);
    store.addProduct({ ...coffee, unitPrice: "2.50" }, "1");
    const basket = store.id;
    emit(shell(el), "find-bill");
    await expect.poll(() => billRowOf(el)).not.toBeNull();
    billRowOf(el)!.click();
    await expect.poll(() => own(el) && inOwn(el, '[data-foot="pay"]')).toBeTruthy();
    const reads = api.getBillReopening!.mock.calls.length;

    press(el, '[data-foot="pay"]');

    await asks(el);
    expect(text(inQuestion(el, "[data-copied-heading]"))).toBe(asked);
    expect(text(inQuestion(el, ".order-info"))).toBe(`No. 17 · ${at} · €60.00`);
    inQuestion(el, "[data-copied-normal]")!.click();
    await expect.poll(() => dialog(el)).toBeTruthy();
    expect.soft(store.id).toBe(basket);
    expect
      .soft(store.lines.map(({ product, quantity }) => [product.id, quantity]))
      .toEqual([["cafe", "1"]]);
    expect(api.getBillReopening!.mock.calls.length).toBeGreaterThan(reads);

    await expect.poll(() => inDialog(el, '[data-quiet-pay-way="whole"]')).toBeTruthy();
    await choosePayWay(el, "whole");
    await takeCash(el, { tendered: "20" });
    await expect.poll(() => api.takeBillPayment!.mock.calls.length).toBe(1);
    expect(api.takeBillPayment!.mock.calls[0]![0]).toBe(ID);
    await expect.poll(() => foot(el)).toEqual(CLOSE);
  });

  it("asks when Close is refused, and closes once it is answered", async () => {
    listedAt(place);
    box.bill = { fromCopy: true };
    const close = boxApi().closeReopenedBill!;
    const { el, api } = await openFromBills({
      answerCopiedBill: answered(),
      closeReopenedBill: vi.fn(async (...args: unknown[]) => {
        if (box.bill.fromCopy) throw { code: "copied_bill.unanswered", status: 409 };
        return close(...args);
      }),
    });
    await expect.poll(() => inOwn(el, '[data-foot="reopened-close"]')).not.toBeNull();

    pastEarlyPress();
    pressClose(el);

    await asks(el);
    expect(text(inQuestion(el, "[data-copied-heading]"))).toBe(asked);
    expect(inQuestion(el, "[data-copied-paid]")).toBeNull();
    expect(banner(el)).toBeNull();
    inQuestion(el, "[data-copied-normal]")!.click();
    await expect.poll(() => question(el)).toBeNull();
    await expect.poll(() => api.getBillReopening!.mock.calls.length).toBeGreaterThan(2);
    await flush(el);

    pastEarlyPress();
    pressClose(el);

    await expect.poll(() => receipt(el)).not.toBeNull();
    expect(api.closeReopenedBill!.mock.calls.map((call) => call[1])).toEqual([
      { how: "unchanged", expectedRevision: 6 },
      { how: "unchanged", expectedRevision: 7 },
    ]);
  });

  it("asks when Close on its page is refused, offering no Paid on the old box", async () => {
    listedAt(place);
    box.unchanged = false;
    const cause = { code: "copied_bill.unanswered", status: 409 };
    const { el } = await openFromBills({ closeReopenedBill: vi.fn().mockRejectedValue(cause) });
    await expect.poll(() => foot(el)).toEqual(CLOSE);

    await closeChanged(el);

    await asks(el);
    expect(closePage(el)).toBeNull();
    expect(text(inQuestion(el, "[data-copied-heading]"))).toBe(asked);
    expect(inQuestion(el, "[data-copied-paid]")).toBeNull();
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

it("asks nothing over Bills when Close is refused after staff left", async () => {
  let refuse!: () => void;
  const answer = new Promise<never>((_, reject) => {
    refuse = () => reject({ code: "copied_bill.unanswered", status: 409 });
  });
  const { el, api } = await openFromBills({ closeReopenedBill: vi.fn(() => answer) });
  await expect.poll(() => inOwn(el, '[data-foot="reopened-close"]')).not.toBeNull();
  pressClose(el);
  expect(api.closeReopenedBill).toHaveBeenCalledOnce();
  back(el);
  await expect.poll(() => billsShown(el)).toBe(true);

  refuse();
  await flush(el);
  await flush(el);

  expect(question(el)).toBeNull();
  expect(banner(el)).toBeNull();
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
