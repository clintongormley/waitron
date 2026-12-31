import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { TillApp } from "./till-app.js";
import "./till-app.js";
import type { PartyBill } from "./api/floor-api.js";
import type { BillBalance, BillPaymentView } from "./api/payments-api.js";
import { cleanupWidgets, mountWidget, resizeTestWindow } from "./widgets/test-helpers.js";
import { pastFootChange, usePressClock } from "./widgets/early-press.test-helpers.js";
import { liveReadFixture } from "../test/live-connection.js";
import {
  balanceOf,
  billOf,
  cardPaymentOf,
  cash,
  choosePayWay,
  dialog,
  emit,
  flush,
  heldTable,
  inDialog,
  invoiceOf,
  openTable,
  orderTakingTill,
  paymentOf,
  resetBillPayDrafts,
  splitAmong,
  stubApi,
  tableOrder,
  takeBillPaymentFromDialog,
  takenOf,
  text,
  type,
  typeCash,
} from "../test/bill-pay-app.js";

usePressClock();
beforeEach(async () => {
  resetBillPayDrafts();
  await resizeTestWindow(1180, 820);
});

afterEach(cleanupWidgets);

type Refund = BillPaymentView["refunds"][number];
const refundOf = (state: Refund["state"]): Refund => ({
  id: "refund-1",
  paymentId: "pay-1",
  submissionId: "refund-submission",
  appliedAmount: "5.00",
  tipAmount: "0.00",
  reason: "Cold",
  state,
  createdAt: "2026-09-30T20:10:00.000Z",
  completedAt: state === "completed" ? "2026-09-30T20:11:00.000Z" : null,
});
const refunded = (state: Refund["state"]) =>
  balanceOf({
    status: "settled",
    saleId: "sale-1",
    received: "115.00",
    outstanding: "5.00",
    payments: [cardPaymentOf({ applied: "120.00", refunds: [refundOf(state)] })],
  });

const ACME = {
  invoiceType: "F1",
  recipient: {
    taxId: "12345678Z",
    legalName: "Example Guest",
    address: "1 Main Street, 28013 Madrid, Madrid",
    countryCode: "ES",
  },
} satisfies Partial<PartyBill>;

/** A closed bill of €120.00 whose late €5.00 refund left it owing. */
async function openClosed({
  bill = {},
  others = [],
  balance = refunded("completed"),
  api: over = {},
  unread = false,
}: {
  bill?: Partial<PartyBill>;
  others?: PartyBill[];
  balance?: BillBalance;
  api?: Record<string, unknown>;
  /** The bill's payments are not read, so no totals show. */
  unread?: boolean;
} = {}) {
  const box = billOf({
    status: "settled",
    outstanding: "5.00",
    hasPayments: true,
    receiptAvailable: true,
    invoiceNumber: "A/7",
    ...bill,
  });
  const read = { balance };
  const reopenBill = vi.fn();
  const splitAfterPrint = vi.fn();
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue({ ...orderTakingTill, fullInvoices: true }),
    getTablesState: vi.fn().mockResolvedValue([heldTable({ outstanding: "0.00" })]),
    getPartyBills: vi.fn(async () => [{ ...box }, ...others]),
    getBillBalance: vi.fn(async () => read.balance),
    readCurrentOrders: vi.fn().mockResolvedValue({
      revision: 3,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      reminder: null,
      groups: [],
      ungrouped: [],
    }),
    getTransactionReceipt: vi.fn().mockResolvedValue({ ...invoiceOf("120.00"), invoiceType: "F2" }),
    previewFullInvoice: vi.fn().mockResolvedValue({}),
    previewBillPayment: vi.fn().mockResolvedValue(cash("5.00", "0.00")),
    takeBillPayment: vi.fn(async () => {
      const payment = paymentOf({
        id: "pay-2",
        kind: "share",
        shareOf: 1,
        applied: "5.00",
        tendered: "5.00",
      });
      box.outstanding = "0.00";
      read.balance = {
        ...read.balance,
        received: "120.00",
        outstanding: "0.00",
        payments: [...read.balance.payments, payment],
      };
      return takenOf(payment, read.balance, {
        ...invoiceOf("120.00"),
        invoiceType: "F2",
      });
    }),
    finishTable: vi.fn().mockResolvedValue({ state: "closed" }),
    reopenBill,
    splitAfterPrint,
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  if (unread) return { el, api, read, reopenBill, splitAfterPrint };
  await expect
    .poll(() => text(tableOrder(el).shadowRoot!.querySelector("[data-bill-totals]")))
    .not.toBe("");
  return { el, api, read, reopenBill, splitAfterPrint };
}

const foot = (el: TillApp) =>
  [
    ...tableOrder(el).shadowRoot!.querySelectorAll<HTMLElement>(
      "[data-order-foot-bar] [data-foot]",
    ),
  ].map(text);
const pays = (el: TillApp) => foot(el).filter((label) => label.startsWith("Pay"));
const paid = (el: TillApp) =>
  el
    .shadowRoot!.querySelector("till-settlement-document-dialog")
    ?.shadowRoot?.querySelector("till-paid-screen");
const cancelWindow = (el: TillApp) => el.shadowRoot!.querySelector("till-cancel-credit-dialog");

async function openPay(el: TillApp) {
  await expect.poll(() => foot(el)).toEqual(["Pay €5.00"]);
  pastFootChange();
  tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await expect.poll(() => dialog(el)).toBeTruthy();
  await flush(el);
}

describe("Pay on a closed table bill that still owes money", () => {
  it("takes what is owed on the closed bill, shows Paid, then finishes the table", async () => {
    const { el, api, reopenBill, splitAfterPrint } = await openClosed();
    await openPay(el);
    await typeCash(el, "5");
    await takeBillPaymentFromDialog(el);
    await expect
      .poll(() => vi.mocked(api.takeBillPayment).mock.calls)
      .toEqual([
        ["wo-4", expect.objectContaining({ applied: "5.00", method: "cash" }), expect.anything()],
      ]);
    await expect.poll(() => paid(el)?.sentence).toBe("€120.00");
    paid(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!.click();
    await expect.poll(() => paid(el)).toBeFalsy();
    await expect.poll(() => foot(el)).toEqual(["Finish table"]);
    pastFootChange();
    tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-foot='finish']")!.click();
    await expect.poll(() => vi.mocked(api.finishTable).mock.calls.length).toBe(1);
    expect(reopenBill).not.toHaveBeenCalled();
    expect(splitAfterPrint).not.toHaveBeenCalled();
  });

  it.each([
    ["part of it", "contribution", "2.00", "117.00", "3.00", "[data-part-paid]", {}],
    ["one guest's share", "share", "2.50", "117.50", "2.50", "[data-share-paid]", {}],
    ["part of a full invoice", "contribution", "2.00", "117.00", "3.00", "[data-part-paid]", ACME],
  ] as const)(
    "says nothing of a receipt on Paid after %s is taken",
    async (_, way, applied, received, left, shown, bill) => {
      const payment = paymentOf({
        id: "pay-2",
        kind: way,
        shareOf: way === "share" ? 2 : null,
        applied,
        tendered: applied,
      });
      const owing = refunded("completed");
      const { el } = await openClosed({
        bill,
        api: {
          previewBillPayment: vi.fn().mockResolvedValue(cash(applied, "0.00")),
          takeBillPayment: vi.fn().mockResolvedValue(
            takenOf(payment, {
              ...owing,
              received,
              outstanding: left,
              payments: [...owing.payments, payment],
            }),
          ),
        },
      });
      await openPay(el);
      await choosePayWay(el, way);
      if (way === "share") await splitAmong(el, 2);
      else await type(el, "amount", applied);
      await typeCash(el, applied);
      await takeBillPaymentFromDialog(el);
      const screen = () =>
        dialog(el)?.shadowRoot!.querySelector<HTMLElementTagNameMap["till-paid-screen"]>(
          `till-paid-screen${shown}`,
        );
      await expect.poll(() => screen()?.sentence).toBe(`€${applied} in cash`);
      expect(screen()!.receiptLine).toBe("");
    },
  );

  it("sends nothing when staff leave Pay", async () => {
    const { el, api, reopenBill, splitAfterPrint } = await openClosed();
    await openPay(el);
    emit(dialog(el)!, "bill-pay-close");
    await expect.poll(() => dialog(el)).toBeNull();
    expect(foot(el)).toEqual(["Pay €5.00"]);
    for (const call of [api.takeBillPayment, reopenBill, splitAfterPrint])
      expect(call).not.toHaveBeenCalled();
  });

  it.each([
    ["share", "till-split-equally"],
    ["contribution", "[data-amount-pay]"],
  ] as const)("goes straight to %s, without cancelling the receipt", async (way, shown) => {
    const { el } = await openClosed();
    await openPay(el);
    await choosePayWay(el, way);
    await expect.poll(() => inDialog(el, shown)).not.toBeNull();
    expect(cancelWindow(el)).toBeNull();
  });

  it("greys Items and says why", async () => {
    const { el } = await openClosed();
    await openPay(el);
    expect(inDialog(el, '[data-quiet-pay-way="items"]')!.disabled).toBe(true);
    expect(text(inDialog(el, "[data-pay-items-reason]"))).toBe(
      "Items is not available on a closed bill.",
    );
  });

  it("opens the receipt to make it a full invoice", async () => {
    const { el } = await openClosed();
    await openPay(el);
    inDialog(el, "[data-pay-invoice]")!
      .shadowRoot!.querySelector<HTMLElement>("[data-full-invoice-instead]")!
      .click();
    await expect
      .poll(() => el.shadowRoot!.querySelector("till-ticket-view")?.saleId)
      .toBe("sale-1");
    const ticket = el.shadowRoot!.querySelector("till-ticket-view")!.shadowRoot!;
    const offer = () => ticket.querySelector("till-receipt-full-invoice")?.shadowRoot;
    await expect.poll(() => offer()?.querySelector("[data-full-invoice-make]")).toBeTruthy();
  });

  it.each<[string, Refund["state"], string[]]>([
    ["a refund waits", "pending", []],
    ["no refund waits", "completed", ["Pay €5.00"]],
  ])(
    "does not offer Pay until the payments are read, then only if none does (%s)",
    async (_, state, shown) => {
      let answer!: (balance: BillBalance) => void;
      const getBillBalance = vi.fn(() => new Promise<BillBalance>((resolve) => (answer = resolve)));
      const { el } = await openClosed({ api: { getBillBalance }, unread: true });
      await expect.poll(() => getBillBalance).toHaveBeenCalled();
      await flush(el, 6);
      expect(tableOrder(el).orderId).toBe("wo-4");
      expect(pays(el)).toEqual([]);
      answer(refunded(state));
      await flush(el, 6);
      expect(tableOrder(el).billBalance).not.toBeNull();
      expect(pays(el)).toEqual(shown);
    },
  );

  it("keeps offering Pay while the payments cannot be read, and while they are read again", async () => {
    const stream = liveReadFixture();
    const getBillBalance = vi.fn<() => Promise<BillBalance>>().mockRejectedValue(new Error("down"));
    const { el } = await openClosed({
      api: { getBillBalance, readLiveEvents: stream.read },
      unread: true,
    });
    stream.event("ready");
    await expect.poll(() => foot(el)).toEqual(["Pay €5.00"]);
    let answer!: (balance: BillBalance) => void;
    getBillBalance.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const sent = getBillBalance.mock.calls.length;
    stream.event("change", '[{"type":"bill_payments"}]');
    await expect.poll(() => getBillBalance.mock.calls.length).toBeGreaterThan(sent);
    await flush(el, 6);
    expect(foot(el)).toEqual(["Pay €5.00"]);
    answer(refunded("pending"));
    await expect.poll(() => foot(el)).not.toContain("Pay €5.00");
  });

  it("still offers Pay when a refused payment and a failed reread end with staff leaving Pay", async () => {
    const getBillBalance = vi.fn<() => Promise<BillBalance>>().mockRejectedValue(new Error("down"));
    const previewBillPayment = vi.fn().mockRejectedValue({ code: "bill.refund_in_progress" });
    const { el, api } = await openClosed({
      api: { getBillBalance, previewBillPayment },
      unread: true,
    });
    await openPay(el);
    const bills = vi.mocked(api.getPartyBills);
    const sent = bills.mock.calls.length;
    await typeCash(el, "5", false);
    await expect.poll(() => previewBillPayment).toHaveBeenCalled();
    await expect.poll(() => bills.mock.calls.length).toBeGreaterThan(sent);
    await flush(el, 6);
    expect(dialog(el)).toBeTruthy();
    emit(dialog(el)!, "bill-pay-close");
    await expect.poll(() => dialog(el)).toBeNull();
    expect(foot(el)).toEqual(["Pay €5.00"]);
  });

  it("offers Pay on a bill whose payments are never read", async () => {
    const { el, api } = await openClosed({ bill: { hasPayments: false }, unread: true });
    await expect.poll(() => foot(el)).toEqual(["Pay €5.00"]);
    expect(api.getBillBalance).not.toHaveBeenCalled();
  });

  it("keeps Pay's window and the foot while the payments are read again", async () => {
    const stream = liveReadFixture();
    const { el, api } = await openClosed({ api: { readLiveEvents: stream.read } });
    stream.event("ready");
    await openPay(el);
    const getBillBalance = vi.mocked(api.getBillBalance);
    getBillBalance.mockReturnValue(new Promise(() => {}));
    const sent = getBillBalance.mock.calls.length;
    stream.event("change", '[{"type":"bill_payments"}]');
    await expect.poll(() => getBillBalance.mock.calls.length).toBeGreaterThan(sent);
    await flush(el, 6);
    expect(dialog(el)).toBeTruthy();
    expect(foot(el)).toEqual(["Pay €5.00"]);
  });

  it("waits for a card refund to finish", async () => {
    const stream = liveReadFixture();
    const { el, read } = await openClosed({
      balance: refunded("pending"),
      api: { readLiveEvents: stream.read },
    });
    stream.event("ready");
    await flush(el, 6);
    expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-totals]"))).toContain(
      "Card refund in progress",
    );
    expect(foot(el)).not.toContain("Pay €5.00");
    read.balance = refunded("completed");
    stream.event("change", '[{"type":"bill_payments"}]');
    await expect.poll(() => foot(el)).toEqual(["Pay €5.00"]);
  });

  it("still opens Pay to choose another way after a card gave no answer", async () => {
    const card = cardPaymentOf({ id: "pay-2", applied: "5.00", state: "pending", canChoose: true });
    const { el } = await openClosed({
      bill: { reserved: "5.00" },
      balance: {
        ...refunded("completed"),
        outstanding: "0.00",
        reserved: "5.00",
        payments: [card],
      },
    });
    await expect.poll(() => foot(el)).toHaveLength(1);
    expect(foot(el)[0]).toContain("Pay");
    pastFootChange();
    tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
    await expect.poll(() => dialog(el)).toBeTruthy();
  });

  it.each<[string, Partial<PartyBill>]>([
    ["paid", { outstanding: "0.00" }],
    ["closed as a deferred payment", { deferred: true }],
    ["left unpaid", { leftUnpaid: true }],
  ])("is not offered on a bill %s", async (_, bill) => {
    // An unpaid bill keeps Finish table away, which would stand in Pay's place.
    const others = [billOf({ workingOrderId: "wo-5", billNumber: 2 })];
    const { el } = await openClosed({ bill, others });
    await flush(el, 6);
    expect(tableOrder(el).orderId).toBe("wo-4");
    expect(foot(el).join()).not.toContain("Pay");
  });
});

describe("Paid while another bill of the table is closed and owes money", () => {
  function startOn(start: "floor" | "menu") {
    const key = "waitron.orderStart." + JSON.stringify([location.origin, "till-dev"]);
    localStorage.setItem(key, JSON.stringify({ start }));
    onTestFinished(() => localStorage.removeItem(key));
  }

  /** Bill 1 paid in full, with Bill 2, €20.00 in all, closed and owing €5.00. */
  async function payBill1(over: Partial<PartyBill> = {}) {
    const bill2 = billOf({
      workingOrderId: "wo-5",
      billNumber: 2,
      status: "settled",
      total: "20.00",
      outstanding: "5.00",
      hasPayments: true,
      receiptAvailable: true,
      invoiceNumber: "A/8",
      ...over,
    });
    const owing = refunded("completed");
    const balances: Record<string, BillBalance> = {
      "wo-4": owing,
      "wo-5": { ...owing, workingOrderId: "wo-5", total: "20.00", received: "15.00" },
    };
    const bill1 = billOf({ status: "settled", outstanding: "5.00", hasPayments: true });
    const { el, api } = await openClosed({
      api: {
        getPartyBills: vi.fn(async () => [{ ...bill1 }, { ...bill2 }]),
        getBillBalance: vi.fn(async (id: string) => balances[id]!),
        getTabLines: vi.fn(async () => ({ lines: [], revision: 1, settled: true })),
        takeBillPayment: vi.fn(async (id: string) => {
          (id === "wo-4" ? bill1 : bill2).outstanding = "0.00";
          const before = balances[id]!;
          const payment = paymentOf({ id: `pay-${id}`, applied: "5.00", tendered: "5.00" });
          balances[id] = {
            ...before,
            received: before.total,
            outstanding: "0.00",
            payments: [...before.payments, payment],
          };
          return takenOf(payment, balances[id], {
            ...invoiceOf(before.total),
            invoiceType: "F2",
          });
        }),
      },
    });
    await openPay(el);
    await typeCash(el, "5");
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => paid(el)?.next || paid(el)?.backToTable).toBeTruthy();
    return { el, api };
  }

  it.each(["floor", "menu"] as const)(
    "offers it next on a till that starts on the %s, and opens Pay on it",
    async (start) => {
      startOn(start);
      const { el, api } = await payBill1();
      await expect.poll(() => paid(el)?.next).toBe("Pay Bill 2");
      expect(text(paid(el)!)).toContain("Bill 2 €5.00");
      paid(el)!.shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!.click();
      await expect.poll(() => dialog(el)).toBeTruthy();
      expect(tableOrder(el).orderId).toBe("wo-5");
      await flush(el);
      await typeCash(el, "5");
      await takeBillPaymentFromDialog(el);
      await expect
        .poll(() => vi.mocked(api.takeBillPayment).mock.calls.map(([id]) => id))
        .toEqual(["wo-4", "wo-5"]);
      const last = start === "floor" ? "Back to 4" : "New sale";
      await expect.poll(() => paid(el)?.next || paid(el)?.backToTable).toBe(last);
    },
  );

  it.each<[string, Partial<PartyBill>]>([
    ["closed as a deferred payment", { deferred: true }],
    ["left unpaid", { leftUnpaid: true }],
  ])("does not offer one %s", async (_, over) => {
    startOn("floor");
    const { el } = await payBill1(over);
    await flush(el, 6);
    expect(text(paid(el)!)).not.toContain("Bill 2");
    expect(paid(el)!.next || paid(el)!.backToTable).toBe("Back to 4");
  });
});
