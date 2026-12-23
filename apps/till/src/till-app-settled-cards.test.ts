import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import {
  balanceOf,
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
import { equipmentItem } from "../test/pay-equipment-fixtures.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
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

it("a table's bill offers Defer payment again once the card for chosen dishes, listed on their own bill, has failed", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => void vi.useRealTimers());
  const dishes = { workingOrderId: "wo-9", total: "30.00", outstanding: "30.00" };
  let id = "";
  const onDishes = (state: BillPaymentView["state"]) =>
    balanceOf({
      ...dishes,
      ...(state === "pending" ? { reserved: "30.00", outstanding: "0.00" } : {}),
      payments: [cardPaymentOf({ submissionId: id, applied: "30.00", state, receivedAt: null })],
    });
  let state: BillPaymentView["state"] = "pending";
  const { el } = await phonePay({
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
      const balance = onDishes("pending");
      return {
        billId: "wo-9",
        payment: { outcome: "timeout", payment: balance.payments[0], balance },
        sourceBalance: balanceOf(),
      };
    }),
    getBillBalance: vi.fn(async (bill: string) =>
      bill === "wo-9" ? onDishes(state) : balanceOf(),
    ),
  });
  await choosePayWay(el, "items");
  for (const lineNo of [4, 5]) await pressPayDish(el, lineNo);
  await takeBillPaymentFromDialog(el);
  await expect.poll(() => id).not.toBe("");
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  await expect.poll(() => dialog(el)?.taken?.pending).toBe("30.00");

  state = "failed";
  await vi.advanceTimersByTimeAsync(5000);
  await expect.poll(() => dialog(el)?.refusal?.code).toBe("payment_failed");
  await closeBillPay(el);
  await openDialog(el, "rest");

  expect(inDialog(el, "[data-pay-deferred]")!.disabled).toBe(false);
  expect(deferredReason(el)).toBe("");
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

async function openFound(el: TillApp) {
  emit(el.shadowRoot!.querySelector("till-find-bill-screen")!, "find-bill-open", { row: found });
  await expect.poll(() => windowOf(el)?.bill?.workingOrderId).toBe("wo-52");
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
