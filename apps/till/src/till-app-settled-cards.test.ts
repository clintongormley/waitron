import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import {
  balanceOf,
  bill120,
  billOf,
  cardPaymentOf,
  choosePayWay,
  closeBillPay,
  dialog,
  emit,
  equipmentWith,
  flush,
  inDialog,
  openCollectionPay,
  openDialog,
  openTable,
  paymentOf,
  press,
  pressPayDish,
  resetBillPayDrafts,
  shell,
  stubApi,
  takeBillPaymentFromDialog,
  tarta,
  text,
  till,
  vino,
  wholeCard,
} from "../test/bill-pay-app.js";
import { billOptions, leftUnpaid, listPage, owing } from "../test/find-bill-fixtures.js";
import { liveReadFixture } from "../test/live-connection.js";
import { openPhoneTable, pressPaySheet } from "../test/handheld-pay-app.js";
import { appRefusal } from "../test/order-refusal.js";
import { equipmentItem } from "../test/pay-equipment-fixtures.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { codeMessage } from "./i18n/codes.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import type { BillBalance, BillPaymentRequest, BillPaymentView } from "./api/payments-api.js";
import type { CapabilityFlag } from "./layout.js";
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

const readerTill = {
  ...till,
  tipsEnabled: false,
  cardProvider: "sumup_cloud",
  capabilities: [
    ...till.capabilities,
    "take-orders",
    "take-cash",
    "integrated-card-payment",
    "close-deferred",
  ] as CapabilityFlag[],
  activeReaders: [{ id: "r-1", name: "Reader 2", provider: "sumup_cloud" }],
  defaultReaderId: "r-1",
};

/** The box: `balance` holds what it says of the bill, and each card sent is left unanswered there. */
function readerApi(balance: BillBalance, over: Record<string, unknown> = {}) {
  const sent: string[] = [];
  const listed = (state: BillPaymentView["state"], id = sent.at(-1)!) =>
    cardPaymentOf({
      id: `pay-${id}`,
      submissionId: id,
      applied: balance.total,
      state,
      receivedAt: state === "received" ? "2026-12-23T12:00:00.000Z" : null,
    });
  const before = { ...balance };
  const waiting = () =>
    Object.assign(balance, {
      reserved: before.total,
      outstanding: "0.00",
      payments: [listed("pending")],
    });
  const ends = (state: "failed" | "declined") =>
    Object.assign(balance, before, { payments: [listed(state)] });
  const getBillBalance = vi.fn(async () => structuredClone(balance));
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue(readerTill),
    getDeviceEquipment: vi
      .fn()
      .mockResolvedValue(equipmentWith(equipmentItem("r-1", "Reader 2", { provider: "sumup" }))),
    previewBillPayment: vi
      .fn()
      .mockResolvedValue({ ...wholeCard, applied: balance.total, charged: balance.total }),
    takeBillPayment: vi.fn(async (_id: string, request: BillPaymentRequest) => {
      sent.push(request.submissionId);
      waiting();
      return { outcome: "timeout", payment: listed("pending"), balance: structuredClone(balance) };
    }),
    getBillBalance,
    ...over,
  });
  return { api, sent, listed, ends, getBillBalance };
}

const deferredReason = (el: TillApp) => text(inDialog(el, "[data-pay-deferred-reason]"));

/** Pay on the table's bill, on a wide till. */
async function widePay(over: Record<string, unknown> = {}) {
  const box = readerApi(balanceOf(), over);
  const { el } = await mountWidget<TillApp>("till-app", { api: box.api });
  await openTable(el);
  await openDialog(el, "rest");
  return { ...box, el };
}

/** Pay on the table's bill, on a phone. */
async function phonePay(over: Record<string, unknown> = {}) {
  const box = readerApi(balanceOf(), {
    getTill: vi.fn().mockResolvedValue({ ...readerTill, formFactor: "pos" }),
    getDeviceIdentity: vi
      .fn()
      .mockResolvedValue({ deviceId: "d1", name: "Phone 1", formFactor: "pos" }),
    ...over,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api: box.api, smallScreen: true });
  await pressPaySheet(el, await openPhoneTable(el));
  return { ...box, el };
}

/** That Pay, its card for the whole bill left unanswered by the reader. */
async function phoneUnanswered() {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const { el, ...box } = await phonePay();
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => box.sent).toHaveLength(1);
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  return { ...box, el };
}

it.each(["failed", "declined"] as const)(
  "a table's bill offers Defer payment again as soon as its waiting card is read as %s",
  async (state) => {
    const { el, ends } = await phoneUnanswered();

    ends(state);
    await vi.advanceTimersByTimeAsync(5000);

    await expect
      .poll(() => inDialog(el, "wt-form-actions")?.error)
      .toBe(t(state === "failed" ? "bill_pay.payment_failed" : "bill_pay.card_declined"));
    expect(deferredReason(el)).toBe("");
    expect(inDialog(el, "[data-pay-deferred]")!.disabled).toBe(false);
  },
);

it("a table's bill offers Defer payment again when Check again answers that the lost card was not taken", async () => {
  const sent: string[] = [];
  const lost = () => cardPaymentOf({ submissionId: sent[0], state: "failed", receivedAt: null });
  const { api } = readerApi(balanceOf(), {
    takeBillPayment: vi.fn(async (_id: string, request: BillPaymentRequest) => {
      sent.push(request.submissionId);
      throw { code: "server.internal", status: 502 };
    }),
    checkBillReaderPayment: vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal", status: 502 })
      .mockImplementation(async () => ({
        outcome: "failed",
        payment: lost(),
        balance: balanceOf(),
      })),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => sent).toHaveLength(1);
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  await press(el, "[data-pay-confirm]");
  await expect.poll(() => vi.mocked(api.checkBillReaderPayment).mock.calls.length).toBe(1);
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  await press(el, "[data-pay-confirm]");
  await expect.poll(() => dialog(el)?.refusal?.code).toBe("payment_failed");

  expect(deferredReason(el)).toBe("");
  expect(inDialog(el, "[data-pay-deferred]")!.disabled).toBe(false);
});

it("a table's bill keeps Defer payment off while its card is still waiting", async () => {
  const { el, listed, getBillBalance } = await phoneUnanswered();

  // Another card on the bill is refused while this one waits.
  getBillBalance.mockResolvedValue(
    balanceOf({ payments: [listed("failed", "another"), listed("pending")] }),
  );
  const reads = getBillBalance.mock.calls.length;
  await vi.advanceTimersByTimeAsync(5000);

  await expect.poll(() => getBillBalance.mock.calls.length).toBeGreaterThan(reads);
  await flush(el);
  expect(deferredReason(el)).toBe(t("deferred_close.payment_unconfirmed"));
});

/** The box's new bill for chosen dishes, their card waiting there with Pay still open. `ends` settles
 * the card; the table's bill owes 90.00 without the dishes and 120.00 once they are back on it. */
async function dishesWaiting(
  over: Record<string, unknown> = {},
  { pay = phonePay, outcome = "timeout" }: { pay?: typeof phonePay; outcome?: string } = {},
) {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  let id = "";
  let state: BillPaymentView["state"] = "pending";
  const onDishes = () =>
    balanceOf({
      workingOrderId: "wo-9",
      total: "30.00",
      outstanding: "30.00",
      ...(state === "pending" ? { reserved: "30.00", outstanding: "0.00" } : {}),
      payments: [cardPaymentOf({ submissionId: id, applied: "30.00", state, receivedAt: null })],
    });
  const back = () => id === "" || state === "failed" || state === "declined";
  const onTable = () =>
    back() ? balanceOf() : balanceOf({ total: "90.00", outstanding: "90.00" });
  const getBillBalance = vi.fn(async (bill: string) => (bill === "wo-9" ? onDishes() : onTable()));
  const { el, api } = await pay({
    getTabLines: vi.fn(async () => ({
      lines: back() ? bill120 : bill120.filter((line) => line !== tarta && line !== vino),
      revision: 0,
    })),
    previewItemPayment: vi.fn().mockResolvedValue({
      total: "30.00",
      applied: "30.00",
      tip: "0.00",
      change: null,
      bill: {
        lines: [tarta, vino],
        setMenus: { copies: [], recorded: {}, exact: true, setMenus: [], dishes: [] },
        discounts: [],
      },
    }),
    payForItems: vi.fn(async (_bill: string, request: { submissionId: string }) => {
      id = request.submissionId;
      const balance = onDishes();
      return {
        billId: "wo-9",
        payment: { outcome, payment: balance.payments[0], balance },
        sourceBalance: onTable(),
      };
    }),
    getBillBalance,
    ...over,
  });
  await choosePayWay(el, "items");
  for (const lineNo of [4, 5]) await pressPayDish(el, lineNo);
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => id).not.toBe("");
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  await expect.poll(() => dialog(el)?.taken?.pending).toBe("30.00");
  return {
    el,
    api,
    getBillBalance,
    onTable,
    onDishes,
    ends: (as: BillPaymentView["state"]) => void (state = as),
    dishesReads: () => getBillBalance.mock.calls.filter(([bill]) => bill === "wo-9").length,
  };
}

it("a table's bill offers Defer payment again once the card for chosen dishes, listed on their own bill, has failed", async () => {
  const { el, ends } = await dishesWaiting();

  ends("failed");
  await vi.advanceTimersByTimeAsync(5000);
  await expect.poll(() => dialog(el)?.refusal?.code).toBe("payment_failed");
  await closeBillPay(el);
  await openDialog(el, "rest");

  expect(inDialog(el, "[data-pay-deferred]")!.disabled).toBe(false);
  expect(deferredReason(el)).toBe("");
});

it.each([
  ["failed", "120.00"],
  ["declined", "120.00"],
  ["received", "90.00"],
] as const)(
  "Pay opened again after the card for chosen dishes ended %s with Pay closed offers Defer payment for %s",
  async (state, owed) => {
    const { el, ends } = await dishesWaiting();
    await closeBillPay(el);
    ends(state);

    await openDialog(el, "rest");

    await expect.poll(() => deferredReason(el)).toBe("");
    expect(inDialog(el, "[data-pay-deferred]")!.disabled).toBe(false);
    await expect.poll(() => dialog(el)?.balance?.outstanding).toBe(owed);
    expect(dialog(el)?.balance?.workingOrderId).toBe("wo-4");
  },
);

it("Pay shows the dishes back on the table's bill when their card fails after that bill was read", async () => {
  const { el, ends, getBillBalance, onDishes, onTable } = await dishesWaiting();
  await closeBillPay(el);
  let tableRead = false;
  getBillBalance.mockImplementation(async (bill) => {
    if (bill !== "wo-9") {
      const now = onTable();
      tableRead = true;
      return now;
    }
    await expect.poll(() => tableRead).toBe(true);
    ends("failed");
    return onDishes();
  });

  await openDialog(el, "rest");

  await expect.poll(() => deferredReason(el)).toBe("");
  await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("120.00");
  await expect
    .poll(() => dialog(el)?.lines.map((line) => line.lineNo))
    .toEqual(bill120.map((line) => line.lineNo));
});

it("a card for chosen dishes the box answered as still pending is settled from their own bill", async () => {
  const { el, ends } = await dishesWaiting({}, { outcome: "pending" });
  await closeBillPay(el);
  ends("failed");

  await openDialog(el, "rest");

  await expect.poll(() => deferredReason(el)).toBe("");
});

/** Holds back every read of the dishes' own bill until the function answered is called. */
function holdDishes({
  getBillBalance,
  onDishes,
  onTable,
}: Pick<Awaited<ReturnType<typeof dishesWaiting>>, "getBillBalance" | "onDishes" | "onTable">) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  getBillBalance.mockImplementation(async (bill) => {
    if (bill !== "wo-9") return onTable();
    await held;
    return onDishes();
  });
  return () => release();
}

it("Pay open on a wide till offers Defer payment as soon as a later read settles the card for chosen dishes", async () => {
  const stream = liveReadFixture();
  const box = await dishesWaiting({ readLiveEvents: stream.read }, { pay: widePay });
  const { el, ends, dishesReads } = box;
  stream.event("ready");
  await flush(el);
  await closeBillPay(el);
  await openDialog(el, "rest");
  await flush(el, 6);
  const release = holdDishes(box);
  const before = dishesReads();
  ends("failed");
  stream.event("change", '[{"type":"bill_payments"}]');
  await expect.poll(dishesReads).toBeGreaterThan(before);
  await flush(el, 6);
  expect(deferredReason(el)).toBe(t("deferred_close.payment_unconfirmed"));

  release();

  await expect.poll(() => deferredReason(el)).toBe("");
});

it("the card for chosen dishes settling while Pay sends another payment reads nothing over it", async () => {
  const takeBillPayment = vi.fn(() => new Promise<never>(() => {}));
  const box = await dishesWaiting({ takeBillPayment }, { pay: widePay });
  const { el, ends, getBillBalance } = box;
  await closeBillPay(el);
  const release = holdDishes(box);
  ends("failed");
  await openDialog(el, "rest");
  await flush(el, 6);
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => takeBillPayment.mock.calls.length).toBe(1);
  await flush(el, 6);
  getBillBalance.mockClear();

  release();

  await expect.poll(() => deferredReason(el)).toBe("");
  await flush(el, 6);
  expect(dialog(el)?.busy).toBe(true);
  expect(getBillBalance).not.toHaveBeenCalled();
});

/** A second card for a chosen dish, on `wo-8`, left waiting beside the one on `wo-9`, with Pay closed. */
async function twoDishesWaiting(over: Record<string, unknown> = {}) {
  const box = await dishesWaiting(over, { pay: widePay });
  const { el, api } = box;
  let id = "";
  vi.mocked(api.payForItems).mockImplementation(async (_bill, request) => {
    id = request.submissionId;
    const balance = second("pending");
    return {
      billId: "wo-8",
      payment: { outcome: "timeout", payment: balance.payments[0]!, balance },
      sourceBalance: box.onTable(),
    };
  });
  const second = (state: BillPaymentView["state"]) =>
    balanceOf({
      workingOrderId: "wo-8",
      ...(state === "pending" ? { reserved: "30.00", outstanding: "0.00" } : {}),
      payments: [cardPaymentOf({ submissionId: id, applied: "30.00", state, receivedAt: null })],
    });
  await closeBillPay(el);
  await openDialog(el, "rest");
  await flush(el, 6);
  await choosePayWay(el, "items");
  await pressPayDish(el, 1);
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => id).not.toBe("");
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  await closeBillPay(el);
  return { ...box, second };
}

it("Pay shows one card's dishes back while the read of another card's bill hangs", async () => {
  const { el, ends, getBillBalance, onDishes, onTable } = await twoDishesWaiting();
  let tableRead = false;
  getBillBalance.mockImplementation(async (bill) => {
    if (bill === "wo-8") return new Promise<never>(() => {});
    if (bill === "wo-9") {
      await expect.poll(() => tableRead).toBe(true);
      ends("failed");
      return onDishes();
    }
    const now = onTable();
    tableRead = true;
    return now;
  });

  await openDialog(el, "rest");

  await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("120.00");
  expect(deferredReason(el)).toBe(t("deferred_close.payment_unconfirmed"));
});

it("Pay keeps the newer amount when two cards settle and the first one's read of the bill is slow", async () => {
  const { el, getBillBalance, ends, onDishes, second } = await twoDishesWaiting();
  const owing = (outstanding: string) => balanceOf({ total: outstanding, outstanding });
  let releaseSecond = () => {};
  const heldSecond = new Promise<void>((resolve) => (releaseSecond = resolve));
  let releaseTable = () => {};
  const heldTable = new Promise<void>((resolve) => (releaseTable = resolve));
  let tableReads = 0;
  ends("failed");
  getBillBalance.mockImplementation(async (bill) => {
    if (bill === "wo-9") return onDishes();
    if (bill === "wo-8") {
      await heldSecond;
      return second("failed");
    }
    tableReads += 1;
    if (tableReads === 1) return owing("60.00");
    if (tableReads > 2) return owing("120.00");
    await heldTable;
    return owing("90.00");
  });
  await openDialog(el, "rest");
  await expect.poll(() => tableReads).toBe(2);

  releaseSecond();
  await expect.poll(() => deferredReason(el)).toBe("");
  await flush(el, 6);
  releaseTable();

  await expect.poll(() => tableReads).toBe(3);
  await flush(el, 6);
  expect(dialog(el)?.balance?.outstanding).toBe("120.00");
});

it.each([
  ["is still waiting", null],
  ["cannot be read", new TypeError("Failed to fetch")],
])(
  "Pay opened again keeps Defer payment off while the card for chosen dishes %s",
  async (_, error) => {
    const { el, getBillBalance, onTable, dishesReads } = await dishesWaiting();
    await closeBillPay(el);
    if (error)
      getBillBalance.mockImplementation(async (bill) => {
        if (bill === "wo-9") throw error;
        return onTable();
      });
    const before = dishesReads();

    await openDialog(el, "rest");

    await expect.poll(dishesReads).toBeGreaterThan(before);
    await flush(el, 6);
    expect(deferredReason(el)).toBe(t("deferred_close.payment_unconfirmed"));
    expect(inDialog(el, "[data-pay-deferred]")!.disabled).toBe(true);
  },
);

it("with Pay closed, the next read of the table's bill settles the card for chosen dishes", async () => {
  const stream = liveReadFixture();
  const { el, ends, getBillBalance, dishesReads } = await dishesWaiting({
    readLiveEvents: stream.read,
  });
  stream.event("ready");
  await flush(el);
  await closeBillPay(el);
  ends("failed");
  const before = dishesReads();

  stream.event("change", '[{"type":"bill_payments"}]');
  await expect.poll(dishesReads).toBeGreaterThan(before);
  await flush(el, 6);
  // Pay's own reads as it opens cannot be what settles the card.
  getBillBalance.mockRejectedValue(new TypeError("Failed to fetch"));
  await openDialog(el, "rest");

  expect(deferredReason(el)).toBe("");
  expect(inDialog(el, "[data-pay-deferred]")!.disabled).toBe(false);
});

it("Pay opened again on a table's bill whose card failed meanwhile offers Defer payment", async () => {
  const { api, ends, sent } = readerApi(balanceOf(), {
    getPartyBills: vi.fn().mockResolvedValue([billOf()]),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => sent).toHaveLength(1);
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  await closeBillPay(el);
  ends("failed");

  await openDialog(el, "rest");
  await expect.poll(() => dialog(el)?.balance?.payments[0]?.state).toBe("failed");

  await expect.poll(() => deferredReason(el)).toBe("");
});

it.each([
  ["lists the failed card alone, so holds no payment", false],
  ["holds another payment", true],
])(
  "with Pay closed, the next read of a table's bill that %s settles its card",
  async (_, hasPayments) => {
    const stream = liveReadFixture();
    const { api, ends, sent, getBillBalance } = readerApi(balanceOf(), {
      getPartyBills: vi.fn().mockResolvedValue([billOf({ hasPayments })]),
      readLiveEvents: stream.read,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    stream.event("ready");
    await openDialog(el, "rest");
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => sent).toHaveLength(1);
    await expect.poll(() => dialog(el)?.busy).toBe(false);
    await closeBillPay(el);
    ends("failed");
    getBillBalance.mockClear();

    stream.event("change", '[{"type":"bill_payments"}]');
    await expect.poll(() => getBillBalance.mock.calls.length).toBeGreaterThan(0);
    await flush(el, 6);
    // Pay's own read as it opens cannot be what settles the card.
    getBillBalance.mockRejectedValue(new TypeError("Failed to fetch"));
    await openDialog(el, "rest");

    expect(inDialog(el, "[data-pay-deferred]")!.disabled).toBe(false);
    expect(deferredReason(el)).toBe("");
  },
);

const windowOf = (el: TillApp) => el.shadowRoot!.querySelector("till-find-bill-dialog");
const tile = (el: TillApp, name: string) =>
  windowOf(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(`[${name}]`);
const said = (el: TillApp) =>
  windowOf(el)!.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!
    .error;

const found = {
  ...leftUnpaid,
  partyClosed: true as const,
  close: {
    revision: 0,
    total: "52.00",
    invoiceType: "F2",
    recipient: null,
    receiptLanguage: "es",
    invoiceDelivery: null,
  },
};

async function openFound(el: TillApp, row = found) {
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row });
  await expect.poll(() => windowOf(el)?.bill?.workingOrderId).toBe(row.workingOrderId);
  await flush(el);
}

/** S/101 in Find a bill's window, its card left unanswered by the reader and Pay closed again. */
async function findUnanswered() {
  const getFindBill = vi.fn().mockResolvedValue(found);
  const box = readerApi(
    { ...owing },
    {
      getFindBill,
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listBills: vi.fn().mockResolvedValue(listPage([found])),
    },
  );
  const { sent } = box;
  const { el } = await mountWidget<TillApp>("till-app", { api: box.api });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  await openFound(el);
  await openCollectionPay(el);
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => sent).toHaveLength(1);
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  await closeBillPay(el);
  await expect.poll(() => said(el)).toBe(t("find_bill.reader_unanswered"));
  expect(tile(el, "data-close-deferred")!.disabled).toBe(true);
  expect(tile(el, "data-reopen-bill")!.disabled).toBe(true);
  const again = async () => {
    emit(windowOf(el)!, "find-bill-close", null);
    await expect.poll(() => windowOf(el)).toBeNull();
    await openFound(el);
  };
  return { ...box, el, getFindBill, again };
}

it.each(["failed", "declined"] as const)(
  "Find a bill drops the warning, and gives back Defer payment and Reopen bill, once the card is %s",
  async (state) => {
    const { el, ends, again, getBillBalance, getFindBill } = await findUnanswered();
    ends(state);

    await again();

    // The amount shown is read after the outcome, so it counts it.
    expect(getFindBill.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
      getBillBalance.mock.invocationCallOrder.at(-1)!,
    );

    expect(dialog(el)).toBeNull();
    expect(said(el)).toBe("");
    expect(tile(el, "data-close-deferred")!.disabled).toBe(false);
    expect(tile(el, "data-reopen-bill")!.disabled).toBe(false);
  },
);

it("Find a bill drops the warning on Back from Pay when the box ended the card meanwhile", async () => {
  const { el, ends, getBillBalance } = await findUnanswered();
  await openCollectionPay(el);
  ends("failed");
  getBillBalance.mockClear();

  await closeBillPay(el);

  await expect.poll(() => said(el)).toBe("");
  expect(getBillBalance).toHaveBeenCalledOnce();
  expect(tile(el, "data-close-deferred")!.disabled).toBe(false);
});

it.each([
  ["the balance cannot be read", null],
  ["the balance does not list the card", []],
  [
    "another card on the bill was refused",
    [paymentOf({ submissionId: "another", state: "failed" })],
  ],
] as const)("Find a bill keeps the warning when %s", async (_, payments) => {
  const { el, getBillBalance, again } = await findUnanswered();
  if (payments === null) getBillBalance.mockRejectedValue(new TypeError("Failed to fetch"));
  else getBillBalance.mockResolvedValue({ ...owing, payments: [...payments] });
  getBillBalance.mockClear();

  await again();

  expect(getBillBalance).toHaveBeenCalledOnce();
  expect(said(el)).toBe(t("find_bill.reader_unanswered"));
  expect(tile(el, "data-close-deferred")!.disabled).toBe(true);
  expect(tile(el, "data-reopen-bill")!.disabled).toBe(true);
});

it("Find a bill keeps the warning when Pay opens on a balance that does not list the card", async () => {
  const { el, getBillBalance } = await findUnanswered();
  getBillBalance.mockResolvedValue(owing);

  await openCollectionPay(el);
  await expect.poll(() => dialog(el)?.balance?.payments).toEqual([]);
  await closeBillPay(el);

  await expect.poll(() => said(el)).toBe(t("find_bill.reader_unanswered"));
  expect(tile(el, "data-close-deferred")!.disabled).toBe(true);
});

it("Find a bill reads no balance for a bill with no card unanswered", async () => {
  const getBillBalance = vi.fn(async () => owing);
  const { api } = readerApi(
    { ...owing },
    {
      getBillBalance,
      getFindBill: vi.fn().mockResolvedValue(found),
      findBillOptions: vi.fn().mockResolvedValue(billOptions),
      listBills: vi.fn().mockResolvedValue(listPage([found])),
    },
  );
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  emit(shell(el), "find-bill");
  await flush(el);
  getBillBalance.mockClear();
  await openFound(el);
  expect(getBillBalance).not.toHaveBeenCalled();
});

it.each(["opened again", "read again on Back from Pay"])(
  "Find a bill shows a bill %s without waiting for a balance that never comes, its warning still there",
  async (how) => {
    const { el, getBillBalance, getFindBill, again } = await findUnanswered();
    const back = how !== "opened again";
    if (back) await openCollectionPay(el);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
    onTestFinished(() => void vi.useRealTimers());
    getBillBalance.mockImplementation(() => new Promise(() => {}));
    getBillBalance.mockClear();
    getFindBill.mockClear();

    const shown = back ? closeBillPay(el) : again();
    await expect.poll(() => getBillBalance.mock.calls.length).toBe(1);
    expect(getFindBill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5_000);

    await expect.poll(() => getFindBill.mock.calls.length).toBe(1);
    await shown;
    expect(said(el)).toBe(t("find_bill.reader_unanswered"));
    expect(tile(el, "data-close-deferred")!.disabled).toBe(true);
  },
);

/** The table's bill in Find a bill's list, the card for dishes chosen from it waiting on their own
 * bill. `owes` sets what the bill still owes. */
async function dishesFound() {
  let stillOwed = "90.00";
  const row = () => ({
    ...found,
    workingOrderId: "wo-4",
    total: stillOwed,
    stillOwed,
    edit: { ...found.edit, billId: "wo-4" },
  });
  const getFindBill = vi.fn(async () => row());
  const box = await dishesWaiting({
    getFindBill,
    findBillOptions: vi.fn().mockResolvedValue(billOptions),
    listBills: vi.fn(async () => listPage([row()])),
  });
  const { el } = box;
  await closeBillPay(el);
  emit(shell(el), "find-bill");
  await flush(el);
  return {
    ...box,
    getFindBill,
    owes: (amount: string) => void (stillOwed = amount),
    open: () => openFound(el, row()),
  };
}

const HELD_BACK = ["data-close-deferred", "data-reopen-bill"];
const heldBack = (el: TillApp) => HELD_BACK.map((name) => tile(el, name)!.disabled);

/** Find a bill's two reads of a bill: `read` makes the one under test, once `change` has run. */
const FOUND_READS = [
  [
    "opened",
    async (box: Awaited<ReturnType<typeof dishesFound>>, change: () => void) => {
      change();
      box.getBillBalance.mockClear();
      await box.open();
    },
  ],
  [
    "read again on Back from Pay",
    async (box: Awaited<ReturnType<typeof dishesFound>>, change: () => void) => {
      await box.open();
      await openCollectionPay(box.el);
      await flush(box.el, 6);
      change();
      box.getBillBalance.mockClear();
      await closeBillPay(box.el);
    },
  ],
] as const;

it.each(FOUND_READS)(
  "Find a bill, %s, drops the warning once the card for chosen dishes has failed on their own bill",
  async (how, read) => {
    const box = await dishesFound();
    const { el, ends, owes, getBillBalance, getFindBill } = box;

    await read(box, () => {
      ends("failed");
      owes("120.00");
    });

    // Back from Pay also says that the bill now owes more, with its dishes back on it.
    const now = how === "opened" ? "" : codeMessage("bill.allocation_changed");
    await expect.poll(() => said(el)).toBe(now);
    expect(heldBack(el)).toEqual([false, false]);
    expect(getBillBalance.mock.calls.map(([bill]) => bill).sort()).toEqual(["wo-4", "wo-9"]);
    expect(getFindBill.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
      getBillBalance.mock.invocationCallOrder.at(-1)!,
    );
  },
);

it.each(FOUND_READS)(
  "Find a bill, %s, drops the warning though the marked bill's own balance cannot be read",
  async (_, read) => {
    const box = await dishesFound();
    const { el, ends, getBillBalance, onDishes } = box;

    await read(box, () => {
      ends("failed");
      getBillBalance.mockImplementation(async (bill) => {
        if (bill !== "wo-9") throw new TypeError("Failed to fetch");
        return onDishes();
      });
    });

    await expect.poll(() => said(el)).toBe("");
    expect(heldBack(el)).toEqual([false, false]);
  },
);

it.each(FOUND_READS)(
  "Find a bill, %s, keeps the warning while the card for chosen dishes is still waiting",
  async (_, read) => {
    const box = await dishesFound();
    const { el, dishesReads } = box;

    await read(box, () => {});

    await expect.poll(dishesReads).toBeGreaterThan(0);
    await flush(el, 6);
    expect(said(el)).toBe(t("find_bill.reader_unanswered"));
    expect(heldBack(el)).toEqual([true, true]);
  },
);

it("Find a bill closes a bill that owes nothing once the card for chosen dishes is received", async () => {
  const box = await dishesFound();
  const { el, ends, owes, getBillBalance, onDishes } = box;

  await FOUND_READS[1][1](box, () => {
    ends("received");
    owes("0.00");
    getBillBalance.mockImplementation(async (bill) =>
      bill === "wo-9"
        ? onDishes()
        : balanceOf({ status: "settled", total: "0.00", outstanding: "0.00" }),
    );
  });

  await expect.poll(() => windowOf(el)).toBeNull();
  expect(appRefusal(el)?.textContent).toBe(t("tender.owed_changed_manual_card"));
});
