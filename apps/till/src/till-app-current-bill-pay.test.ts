import { TillTableReads } from "./state/till-table-reads.js";
import { page } from "vitest/browser";
import { deferred } from "../test/clock-app.js";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { cleanupWidgets, mountWidget, quantityButton } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { setLocale, t } from "./i18n/t.js";
import { liveReadFixture } from "../test/live-connection.js";
import type { TillApi } from "./api/client.js";
import {
  balanceOf,
  bill120,
  cardPaymentOf,
  billOf,
  dialog,
  flush,
  inDialog,
  money,
  openDialog,
  openTable,
  press,
  resetBillPayDrafts,
  reviewItems,
  stubApi,
  takeBillPaymentFromDialog,
  text,
  till,
  type,
  line,
  emit,
  tableOrder,
  heldTable,
  floor,
  shell,
  paymentOf,
  showBillFooter,
  equipmentWith,
  SECOND_READER,
  payDishStepper,
  pressPayDish,
  takenOf,
} from "../test/bill-pay-app.js";
import { pastEarlyPress, usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

const readerTill = {
  ...till,
  cardProvider: "simulator",
  capabilities: ["print-receipt", "take-cash", "integrated-card-payment"],
};

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  setLocale("en");
});

it.each(["30.00", "24.00"])(
  "Whole charges the checked %s instead of its opening 27.00",
  async (amount) => {
    const getBillBalance = vi
      .fn()
      .mockResolvedValue(balanceOf({ total: "27.00", outstanding: "27.00" }));
    const previewBillPayment = vi.fn().mockResolvedValue({
      kind: "allocated",
      applied: amount,
      tip: "0.00",
      charged: amount,
      change: null,
    });
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue(readerTill),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ total: "27.00", outstanding: "27.00" })]),
      getBillBalance,
      previewBillPayment,
      takeBillPayment,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    await openDialog(el, "rest");
    getBillBalance.mockImplementation(() => new Promise(() => {}));
    await type(el, "cardTip", "0");
    await vi.waitFor(() =>
      expect(previewBillPayment.mock.lastCall?.[1]).toMatchObject({
        kind: "share",
        shareOf: 1,
        addedTip: "0",
      }),
    );
    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-quiet-pay-card]"))).toBe(`Charge ${money(amount)}`),
    );
    expect(text(inDialog(el, "[data-quiet-pay-amount]"))).toBe(money(amount));
    expect(dialog(el)!.balance!.outstanding).toBe("27.00");
    expect(takeBillPayment).not.toHaveBeenCalled();
    await takeBillPaymentFromDialog(el);
    await press(el, "[data-demo-reader-captured]");
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalled());
    expect(takeBillPayment.mock.calls[0]?.[1]).toMatchObject({
      kind: "share",
      shareOf: 1,
      applied: amount,
      tip: "0.00",
      entry: "reader",
    });
  },
);

it("keeps an unanswered reader request reachable on its original moved bill without a second charge", async () => {
  const stream = liveReadFixture();
  const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
  const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  const getTablesState = vi.fn().mockResolvedValue([heldTable()]);
  const api = stubApi({
    readLiveEvents: stream.read,
    getPartyBills,
    getTablesState,
    takeBillPayment,
    getTill: vi.fn().mockResolvedValue(readerTill),
    previewBillPayment: vi.fn().mockResolvedValue({
      kind: "allocated",
      applied: "120.00",
      tip: "0.00",
      charged: "120.00",
      change: null,
    }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  stream.event("ready");
  await flush(el);
  await openDialog(el, "rest");
  await takeBillPaymentFromDialog(el);
  await press(el, "[data-demo-reader-captured]");
  await vi.waitFor(() => expect(dialog(el)!.confirmationLocked).toBe(true), { timeout: 10_000 });
  const original = takeBillPayment.mock.calls[0];
  const sends = takeBillPayment.mock.calls.length;
  expect(original?.[0]).toBe("wo-4");
  expect(original?.[1].entry).toBe("reader");
  getPartyBills.mockImplementation(async (partyId) =>
    partyId === "v2"
      ? [billOf({ partyId: "v2" })]
      : [billOf({ workingOrderId: "wo-9", billNumber: 2 })],
  );
  getTablesState.mockResolvedValue([
    heldTable({ openingBillId: "wo-9" }),
    { ...heldTable({ id: "v2", tableIds: ["t9"] }), id: "t9", label: "9", shortName: "9" },
  ]);
  stream.event("change", '[{"type":"working_orders"}]');
  await flush(el, 10);
  expect(tableOrder(el).orderId).toBe("wo-9");
  expect(dialog(el)!.confirmationLocked).toBe(true);
  emit(dialog(el)!, "bill-pay-close");
  await flush(el);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  emit(floor(el), "open-table", { tableId: "t9", seated: true });
  await flush(el);
  await openDialog(el, "rest");
  expect(dialog(el)!.confirmationLocked).toBe(true);
  expect(dialog(el)!.asked?.choice).toEqual({ kind: "whole" });
  expect(takeBillPayment).toHaveBeenCalledTimes(sends);
  expect(takeBillPayment.mock.calls.map((call) => call.slice(0, 2))).toEqual(
    Array.from({ length: sends }, () => original!.slice(0, 2)),
  );
});

it.each(["move", "merge"])("closes idle Pay when another till performs a %s", async (change) => {
  const stream = liveReadFixture();
  const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
  const api = stubApi({ getPartyBills, readLiveEvents: stream.read });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  stream.event("ready");
  await flush(el);
  await openDialog(el, "rest");
  getPartyBills.mockResolvedValue([
    ...(change === "merge" ? [billOf({ status: "abandoned", billNumber: null })] : []),
    billOf({ workingOrderId: "wo-9", billNumber: 2 }),
  ]);
  stream.event("change", '[{"type":"working_orders"}]');
  await flush(el, 10);
  expect(tableOrder(el).billGone).not.toBeNull();
  expect(dialog(el)).toBeNull();
  expect(text(tableOrder(el).shadowRoot!.querySelector("[data-bill-gone]"))).not.toBe("");
});

it.each(["live", "fallback"])(
  "Items keeps the remaining portion and asks for another review when a %s read sees a move",
  async (source) => {
    const timers = vi.spyOn(globalThis, "setTimeout");
    const stream = liveReadFixture();
    const portions = Array.from({ length: 12 }, (_, n) =>
      line({ lineNo: n + 1, name: "Dessert", portion: true, unitPriceGross: "3.00" }),
    );
    const getTabLines = vi.fn().mockResolvedValue({ lines: portions, revision: 0 });
    const getBillBalance = vi
      .fn()
      .mockResolvedValue(balanceOf({ total: "36.00", outstanding: "36.00" }));
    const previewItemPayment = vi.fn().mockResolvedValue({
      total: "3.00",
      applied: "3.00",
      tip: "0.00",
      change: "7.00",
    });
    const api = stubApi({
      getTabLines,
      getBillBalance,
      previewItemPayment,
      readLiveEvents: stream.read,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    if (source === "live") {
      stream.event("ready");
      await flush(el);
    }
    await openDialog(el, "items");
    expect(dialog(el)!.shadowRoot!.querySelectorAll("wt-dish-pick-row")).toHaveLength(1);
    await pressPayDish(el, 1);
    for (let count = 12; count > 2; count--) {
      quantityButton(payDishStepper(dialog(el)!, 1), -1).click();
      await flush(el);
    }
    await type(el, "tendered", "10");
    getTabLines.mockResolvedValue({ lines: portions.slice(1), revision: 1 });
    getBillBalance.mockResolvedValue(balanceOf({ total: "33.00", outstanding: "33.00" }));
    if (source === "live") {
      stream.event("change", '[{"type":"working_orders"}]');
      await flush(el, 8);
    } else {
      const ticks = timers.mock.calls.filter((call) => call[1] === 15_000);
      expect(ticks.length).toBeGreaterThan(0);
      for (const [tick] of ticks) (tick as () => void)();
      await flush(el, 8);
    }
    expect(dialog(el)!.lines.map((row) => row.lineNo)).toEqual([
      2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
    ]);
    expect(dialog(el)!.balance!.outstanding).toBe("33.00");
    expect(inDialog(el, "[data-cash-pay]")).toBeNull();
    expect(inDialog(el, "[data-items-continue]")).not.toBeNull();
    expect(payDishStepper(dialog(el)!, 2).value).toBe(1);
    await type(el, "tendered", "10");
    await press(el, "[data-pay-continue]");
    expect(previewItemPayment.mock.calls.at(-1)?.[1]).toMatchObject({
      picks: [{ lineId: "line-2" }],
      tendered: "10",
    });
  },
);

it.each(["en", "es"])(
  "a departed dish refusal in %s refreshes Pay without erasing its explanation",
  async (locale) => {
    setLocale(locale);
    const getTabLines = vi
      .fn()
      .mockResolvedValue({ lines: [line({ lineNo: 1, name: "Dessert" })], revision: 0 });
    const api = stubApi({
      getTabLines,
      previewBillPayment: vi.fn(async (_id, ask) => {
        if (ask.method === "cash") throw { code: "tab.line_not_found" };
        return { kind: "allocated", applied: "1.00", charged: "1.00", tip: "0.00", change: null };
      }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    await openDialog(el, "items");
    setLocale(locale);
    await pressPayDish(el, 1);
    await reviewItems(el);
    getTabLines.mockResolvedValue({ lines: [], revision: 1 });
    // One key: once its check is refused Pay leaves Cash, and a later press on the removed keypad
    // still reaches Pay and erases the explanation.
    await type(el, "tendered", "1");
    await expect.poll(() => dialog(el)!.lines).toEqual([]);
    expect(inDialog(el, "[data-items-continue]")!.disabled).toBe(true);
    expect(inDialog(el, "wt-form-actions")!.error).toContain(
      t("move_station.refused.tab.line_not_found"),
    );
  },
);

it("keeps a submitted preview intact, then shows refreshed items when staff go Back", async () => {
  const stream = liveReadFixture();
  const dishes = [line({ lineNo: 1, name: "Dessert" }), line({ lineNo: 2, name: "Coffee" })];
  const getTabLines = vi.fn().mockResolvedValue({ lines: dishes, revision: 0 });
  let cashQuoteUnavailable = true;
  const api = stubApi({
    readLiveEvents: stream.read,
    getTabLines,
    previewItemPayment: vi.fn<TillApi["previewItemPayment"]>(async (_id, ask) => {
      if (cashQuoteUnavailable && ask.tendered === "5") throw new TypeError("Failed to fetch");
      return {
        total: "1.00",
        applied: "1.00",
        tip: "0.00",
        change: "4.00",
        bill: {
          lines: [dishes[0]!],
          setMenus: { dishes: [], setMenus: [], copies: [], recorded: {}, exact: true },
          discounts: [],
        },
      };
    }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  stream.event("ready");
  await flush(el);
  await openDialog(el, "items");
  await pressPayDish(el, 1);
  await reviewItems(el);
  await expect.poll(() => inDialog(el, "[data-quiet-pay-cash]")?.disabled).toBe(false);
  await type(el, "tendered", "5");
  await expect.poll(() => text(inDialog(el, "[data-pay-continue]"))).toBe(t("bill_pay.continue"));
  cashQuoteUnavailable = false;
  await press(el, "[data-pay-continue]");
  await expect.poll(() => inDialog(el, "[data-pay-confirm]")).not.toBeNull();
  const asked = dialog(el)!.asked;
  const preview = dialog(el)!.preview;
  getTabLines.mockResolvedValue({ lines: dishes.slice(1), revision: 1 });
  stream.event("change", '[{"type":"working_orders"}]');
  await expect.poll(() => (el as unknown as { tabRevision: number }).tabRevision).toBe(1);
  expect(dialog(el)!.asked).toBe(asked);
  expect(dialog(el)!.preview).toBe(preview);
  expect(text(inDialog(el, "[data-pay-scope]"))).toContain("Dessert");
  await press(el, "[data-pay-back]");
  await expect.poll(() => inDialog(el, "[data-items-continue]")).not.toBeNull();
  expect(dialog(el)!.lines.map((row) => row.lineNo)).toEqual([2]);
  await press(el, "[data-items-continue]");
  expect(inDialog(el, "[data-pay-lines]")?.getAttribute("aria-invalid")).toBe("true");
  expect(inDialog(el, "[data-items-continue]")!.disabled).toBe(true);
});

it("does not resolve an unanswered card from a balance read started before the send ended", async () => {
  const stream = liveReadFixture();
  let endSend!: () => void;
  const sending = new Promise<void>((resolve) => {
    endSend = resolve;
  });
  const takeBillPayment = vi.fn<TillApi["takeBillPayment"]>(async () => {
    await sending;
    throw new TypeError("Failed to fetch");
  });
  const getBillBalance = vi.fn().mockResolvedValue(balanceOf());
  const api = stubApi({
    readLiveEvents: stream.read,
    getBillBalance,
    takeBillPayment,
    getTill: vi.fn().mockResolvedValue(readerTill),
    previewBillPayment: vi.fn().mockResolvedValue({
      kind: "allocated",
      applied: "120.00",
      tip: "0.00",
      charged: "120.00",
      change: null,
    }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  stream.event("ready");
  await flush(el);
  await openDialog(el, "rest");
  await takeBillPaymentFromDialog(el);
  await press(el, "[data-demo-reader-captured]");
  await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalled());
  const request = takeBillPayment.mock.calls[0]![1];
  let answerOld!: (balance: ReturnType<typeof balanceOf>) => void;
  const oldRead = new Promise<ReturnType<typeof balanceOf>>((resolve) => {
    answerOld = resolve;
  });
  getBillBalance.mockImplementationOnce(() => oldRead);
  const reads = getBillBalance.mock.calls.length;
  stream.event("change", '[{"type":"working_orders"}]');
  await vi.waitFor(() => expect(getBillBalance).toHaveBeenCalledTimes(reads + 1));
  let answerFresh!: (balance: ReturnType<typeof balanceOf>) => void;
  const freshRead = new Promise<ReturnType<typeof balanceOf>>((resolve) => {
    answerFresh = resolve;
  });
  getBillBalance.mockImplementationOnce(() => freshRead);
  endSend();
  await vi.waitFor(() => expect(dialog(el)!.busy).toBe(false), { timeout: 10_000 });
  expect(dialog(el)!.confirmationLocked).toBe(true);
  const pending = balanceOf({
    reserved: "120.00",
    outstanding: "0.00",
    payments: [
      paymentOf({
        method: "card",
        entry: "reader",
        state: "pending",
        submissionId: request.submissionId,
        applied: "120.00",
      }),
    ],
  });
  answerOld(pending);
  await flush(el, 10);
  expect(dialog(el)!.confirmationLocked).toBe(true);
  answerFresh(pending);
  await vi.waitFor(() => expect(dialog(el)!.confirmationLocked).toBe(false));
});

it("reopens a presented bill's unanswered whole-card confirmation at its new table", async () => {
  const getPartyBills = vi
    .fn()
    .mockResolvedValue([billOf({ status: "placed", receiptAvailable: true })]);
  const getTablesState = vi.fn().mockResolvedValue([heldTable()]);
  const collectOrder = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  const api = stubApi({
    getPartyBills,
    getTablesState,
    collectOrder,
    getTill: vi.fn().mockResolvedValue({
      ...till,
      formFactor: "pos",
      capabilities: ["take-cash", "hand-keyed-card-payment"],
    }),
    getDeviceIdentity: vi
      .fn()
      .mockResolvedValue({ deviceId: "phone", name: "Phone", formFactor: "pos" }),
    getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(SECOND_READER)),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true });
  const presented = () =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["till-presented-pay-dialog"]>(
      "till-presented-pay-dialog",
    );
  const order = await openTable(el);
  await showBillFooter(order);
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  emit(presented()!, "presented-pay", {
    method: "manual",
    externalRef: "operation-17",
    guestCount: 4,
  });
  await vi.waitFor(() => expect(collectOrder).toHaveBeenCalled());
  await flush(el);
  expect(presented()).toBeNull();
  order.shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  const original = presented()!.confirmation;
  expect(original!.tender).toEqual({
    method: "card",
    amount: "120.00",
    owed: "120.00",
    externalRef: "operation-17",
  });
  const sends = collectOrder.mock.calls.length;
  getPartyBills.mockImplementation(async (partyId) =>
    partyId === "v2"
      ? [billOf({ partyId: "v2", status: "placed", receiptAvailable: true })]
      : [billOf({ workingOrderId: "wo-9", billNumber: 2 })],
  );
  getTablesState.mockResolvedValue([
    heldTable({ openingBillId: "wo-9" }),
    { ...heldTable({ id: "v2", tableIds: ["t9"] }), id: "t9", label: "9", shortName: "9" },
  ]);
  window.dispatchEvent(new Event("focus"));
  await flush(el, 10);
  expect(tableOrder(el).orderId).toBe("wo-9");
  expect(presented()).toBeNull();
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  emit(floor(el), "open-table", { tableId: "t9", seated: true });
  await flush(el);
  await showBillFooter(tableOrder(el));
  tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-pay-sheet]")!.click();
  await flush(el);
  expect(presented()!.confirmation).toBe(original);
  expect(presented()!.shadowRoot!.querySelector("[data-presented-pay-resend]")).not.toBeNull();
  expect(collectOrder).toHaveBeenCalledTimes(sends);
  expect(collectOrder.mock.calls.every((call) => call[0] === "wo-4")).toBe(true);
});

it("keeps a reader's pending outcome visible when its bill moves", async () => {
  const stream = liveReadFixture();
  const getPartyBills = vi.fn().mockResolvedValue([billOf()]);
  const api = stubApi({
    readLiveEvents: stream.read,
    getPartyBills,
    getTill: vi.fn().mockResolvedValue(readerTill),
    previewBillPayment: vi.fn().mockResolvedValue({
      kind: "allocated",
      applied: "120.00",
      tip: "0.00",
      charged: "120.00",
      change: null,
    }),
    takeBillPayment: vi.fn().mockResolvedValue({
      ...takenOf(
        {
          method: "card",
          entry: "reader",
          state: "pending",
          applied: "120.00",
          tendered: null,
          change: null,
        },
        { reserved: "120.00", outstanding: "0.00" },
      ),
      outcome: "timeout",
    }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  stream.event("ready");
  await flush(el);
  await openDialog(el, "rest");
  await takeBillPaymentFromDialog(el);
  await press(el, "[data-demo-reader-attempting]");
  expect(dialog(el)!.taken?.pending).toBe("120.00");
  getPartyBills.mockResolvedValue([billOf({ workingOrderId: "wo-9", billNumber: 2 })]);
  stream.event("change", '[{"type":"working_orders"}]');
  await flush(el, 10);
  expect(tableOrder(el).orderId).toBe("wo-9");
  expect(dialog(el)?.taken?.pending).toBe("120.00");
});

it("keeps a refund being sent and shows its result after the bill moves", async () => {
  const stream = liveReadFixture();
  const payment = paymentOf();
  const getPartyBills = vi
    .fn()
    .mockResolvedValue([billOf({ outstanding: "70.00", hasPayments: true })]);
  const balance = balanceOf({ received: "50.00", outstanding: "70.00", payments: [payment] });
  let answer!: (result: Awaited<ReturnType<TillApi["refundBillPayment"]>>) => void;
  const refundBillPayment = vi.fn<TillApi["refundBillPayment"]>(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  const api = stubApi({
    readLiveEvents: stream.read,
    getPartyBills,
    getBillBalance: vi.fn().mockResolvedValue(balance),
    refundBillPayment,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const refund = () => el.shadowRoot!.querySelector("till-bill-refund-dialog");
  await openTable(el);
  stream.event("ready");
  await flush(el);
  await openDialog(el, "rest");
  emit(dialog(el)!, "bill-refund", { paymentId: payment.id });
  await flush(el);
  emit(refund()!, "bill-refund-continue", {
    appliedAmount: "50.00",
    tipAmount: "0.00",
    reason: "Charged twice",
  });
  await vi.waitFor(() => expect(refundBillPayment).toHaveBeenCalled());
  getPartyBills.mockResolvedValue([billOf({ workingOrderId: "wo-9", billNumber: 2 })]);
  stream.event("change", '[{"type":"working_orders"}]');
  await flush(el, 10);
  expect(tableOrder(el).orderId).toBe("wo-9");
  expect(refund() !== null).toBe(true);
  answer({
    replayed: false,
    refund: {
      id: "refund-1",
      paymentId: payment.id,
      submissionId: "refund-sub-1",
      appliedAmount: "50.00",
      tipAmount: "0.00",
      reason: "Charged twice",
      state: "completed",
      createdAt: "2026-09-30T20:10:00.000Z",
      completedAt: "2026-09-30T20:10:00.000Z",
    },
    balance,
  });
  await vi.waitFor(() =>
    expect(dialog(el)?.refunded).toMatchObject({
      state: "completed",
      amount: "50.00",
      method: "cash",
    }),
  );
});

it("keeps a handheld's earlier card watched after the next guest's preview and a bill move", async () => {
  const getPartyBills = vi.fn().mockResolvedValue([billOf({ hasPayments: true })]);
  const pending = paymentOf({
    method: "card",
    entry: "reader",
    state: "pending",
    applied: "40.00",
    tendered: null,
    change: null,
  });
  const waiting = balanceOf({ reserved: "40.00", outstanding: "80.00", payments: [pending] });
  const getBillBalance = vi.fn().mockResolvedValue(balanceOf());
  const previewBillPayment = vi.fn().mockResolvedValue({
    kind: "allocated",
    applied: "40.00",
    tip: "0.00",
    charged: "40.00",
    change: null,
  });
  const takeBillPayment = vi.fn().mockImplementation(async () => {
    getBillBalance.mockResolvedValue(waiting);
    return { ...takenOf(pending, waiting), outcome: "timeout" };
  });
  const api = stubApi({
    getPartyBills,
    getBillBalance,
    previewBillPayment,
    takeBillPayment,
    getTill: vi.fn().mockResolvedValue({
      ...readerTill,
      formFactor: "pos",
      cardProvider: "sumup_cloud",
      activeReaders: [{ id: "r2", name: "Reader", provider: "sumup_cloud" }],
      defaultReaderId: "r2",
    }),
    getDeviceIdentity: vi
      .fn()
      .mockResolvedValue({ deviceId: "phone", name: "Phone", formFactor: "pos" }),
    getDeviceEquipment: vi.fn().mockResolvedValue(equipmentWith(SECOND_READER)),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true });
  const order = await openTable(el);
  await showBillFooter(order);
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  await openDialog(el, "contribution");
  await type(el, "amount", "40");
  await takeBillPaymentFromDialog(el);
  expect(dialog(el)!.taken?.pending).toBe("40.00");
  await press(el, "[data-pay-next]");
  await type(el, "amount", "10");
  previewBillPayment.mockResolvedValue({
    kind: "allocated",
    applied: "10.00",
    tip: "0.00",
    charged: "10.00",
    change: null,
  });
  emit(dialog(el)!, "bill-pay-preview", {
    choice: { kind: "contribution", amount: "10" },
    pay: { method: "card" },
    card: { entry: "reader", readerId: "r2" },
  });
  await flush(el);
  expect(dialog(el)!.taken).toBeNull();
  getPartyBills.mockResolvedValue([billOf({ workingOrderId: "wo-9", billNumber: 2 })]);
  window.dispatchEvent(new Event("focus"));
  await flush(el, 10);
  expect(tableOrder(el).orderId).toBe("wo-9");
  expect(dialog(el) !== null).toBe(true);
  getBillBalance.mockResolvedValue(
    balanceOf({
      received: "40.00",
      outstanding: "80.00",
      payments: [{ ...pending, state: "received" }],
    }),
  );
  await vi.advanceTimersByTimeAsync(5_000);
  await flush(el);
  expect(text(inDialog(el, "[data-pay-notice]"))).toBe(
    t("bill_pay.late_received").replace("{amount}", money("40.00")),
  );
  expect(dialog(el)!.asked?.choice).toEqual({ kind: "contribution", amount: "10" });
  expect(takeBillPayment).toHaveBeenCalledOnce();
});

function waitingApi(overrides: Record<string, unknown> = {}) {
  return stubApi({
    readCurrentOrders: vi.fn().mockResolvedValue({
      revision: 3,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      reminder: null,
      groups: [],
      ungrouped: [],
      waitingForPayment: [
        {
          tableId: "t4",
          submissionId: "phone1",
          cents: 3450,
          lines: [
            {
              name: "Octopus",
              variant: "Large",
              quantity: 2,
              options: ["Grilled"],
              extras: [{ name: "Lemon", quantity: 1 }],
              allergens: {},
              price: "34.50",
            },
          ],
        },
      ],
    }),
    ...overrides,
  });
}

const dished = ["changed", "unread"];
it.each(["empty", "free", ...dished])("keeps waiting Pay beside the %s bill", async (kind) => {
  const unitPriceGross = dished.includes(kind) ? "12.00" : "0.00";
  const api = waitingApi({
    getPartyBills: async () => {
      if (kind === "unread") throw new TypeError("Failed to fetch");
      return [billOf({ total: "0.00", outstanding: "0.00" })];
    },
    getBillBalance: async () => balanceOf({ total: "0.00", outstanding: "0.00" }),
    getTabLines: async () => ({
      revision: dished.includes(kind) ? 1 : 0,
      lines: kind === "empty" ? [] : [line({ lineNo: 1, name: "Water", unitPriceGross })],
    }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const screen = await openTable(el);
  const root = screen.shadowRoot!;
  if (kind === "empty") {
    expect(root.querySelector("till-tender-pay")?.checkVisibility()).toBeFalsy();
    expect(root.querySelector('[data-foot="pay"]')?.textContent).toContain(money("34.50"));
  } else {
    const foot = dished.includes(kind) ? "pay" : "close-print";
    expect.soft(root.querySelector(`[data-foot="${foot}"]`)).toBeTruthy();
    expect(root.querySelector('[data-foot="pay"] .foot-amount')).toBeNull();
    expect(root.querySelector("[data-waiting-order] wt-button")?.textContent).toContain(
      money("34.50"),
    );
  }
});

it("uses the Valencian refusal for a withdrawn order", () => {
  expect(t("table.no_longer_awaiting_payment", "ca-ES-valencia")).not.toBe(
    t("table.no_longer_awaiting_payment", "ca-ES"),
  );
});

it("shows approved phone dishes only until Current orders replaces them with bill lines", async () => {
  const api = waitingApi();
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const screen = await openTable(el);
  expect(screen.currentOrders).toMatchObject({ revision: 3 });
  const waiting = () => screen.shadowRoot!.querySelector("[data-waiting-order]");
  expect(waiting()?.textContent).toContain("Waiting for payment");
  for (const word of ["2", "Octopus", "Large", "Grilled", "Lemon", money("34.50")])
    expect(waiting()?.textContent).toContain(word);
  expect(waiting()?.querySelector(".row-name")?.textContent).toContain(
    "Octopus (Large)\u00a0×\u00a02",
  );
  const heading = waiting()!.querySelector("wt-course-heading")!;
  for (const open of [false, true]) {
    emit(heading, "wt-toggle", { open });
    await screen.updateComplete;
    expect(!!waiting()?.querySelector(".sent-row")).toBe(open);
  }
  const root = screen.shadowRoot!;
  expect(root.querySelector("till-basket")?.checkVisibility()).toBeFalsy();
  const row = waiting()!.querySelector(".sent-row")!;
  const bounds = row.getBoundingClientRect();
  expect
    .soft(row.querySelector(".row-name")!.getBoundingClientRect().left - bounds.left)
    .toBeGreaterThan(30);
  expect
    .soft(bounds.right - row.querySelector(".row-price")!.getBoundingClientRect().right)
    .toBeGreaterThan(40);
  screen.lines = [];
  for (const status of ["open", "settled"] as const) {
    screen.bills = [
      billOf({ status, outstanding: "0.00", total: status === "open" ? "0.00" : "120.00" }),
    ];
    await screen.updateComplete;
    expect(waiting()?.querySelector("wt-button")).toBeNull();
    expect(root.querySelector('[data-foot="pay"]')?.textContent).toContain(money("34.50"));
    expect(root.querySelector('[data-foot="send"]')?.getAttribute("variant")).toBe("secondary");
  }
  const action = vi.fn((event: Event) => event.stopPropagation());
  screen.addEventListener("pay-guest-order", action);
  root.querySelector<HTMLElement>('[data-foot="pay"]')!.click();
  expect(action).toHaveBeenCalledWith(
    expect.objectContaining({ detail: screen.currentOrders!.waitingForPayment![0] }),
  );
  screen.currentOrders = { ...screen.currentOrders!, waitingForPayment: [] };
  await screen.updateComplete;
  expect(waiting()).toBeNull();
});

it.each(["same", "less", "none", "other"])("cancels the phone hold (%s)", async (food) => {
  const reads = vi.spyOn(TillTableReads.prototype, "loadPartyBills");
  const empty = food === "none" || food === "other";
  const reread = () => (reads.mock.contexts.at(-1) as TillTableReads).loadPartyBills();
  const guest = { workingOrderId: "wo-9", total: "34.50", outstanding: "34.50" };
  const withdrawn = deferred<never>();
  const payGuestOrder = vi
    .fn()
    .mockReturnValueOnce(withdrawn.promise)
    .mockResolvedValue({ billId: guest.workingOrderId });
  const cancelBillReaderPayment = vi.fn().mockResolvedValue({ outcome: "requested" });
  const held = balanceOf({
    ...guest,
    reserved: guest.total,
    outstanding: "0.00",
    payments: [
      cardPaymentOf({
        state: "pending",
        applied: guest.total,
        entry: "online",
        submissionId: "checkout",
      }),
    ],
  });
  const getBillBalance = vi.fn(async (id: string) => (id === "wo-9" ? held : balanceOf()));
  let removed = false;
  const api = stubApi({
    payGuestOrder,
    cancelBillReaderPayment,
    getBillBalance,
    getTabLines: async (id: string) => ({
      revision: 0,
      lines:
        id === "wo-9"
          ? [
              line({ lineNo: 1, name: "Octopus", quantity: "2.000", unitPriceGross: "12.25" }),
              line({ lineNo: 2, name: "Bread", unitPriceGross: "10.00" }),
            ].slice(removed ? 1 : 0)
          : bill120,
    }),
    getPartyBills: async () => {
      if (removed && empty) {
        const gone = billOf({ ...guest, status: "abandoned", billNumber: null });
        return food === "other" ? [billOf(), gone] : [gone];
      }
      return payGuestOrder.mock.calls.length > 1
        ? [billOf(), billOf({ ...guest, billNumber: 2 })]
        : [billOf()];
    },
    readCurrentOrders: async () => ({
      revision: 3,
      hasGroups: false,
      nextDisplayNumber: 1,
      retainedCourses: [],
      reminder: null,
      groups: [],
      ungrouped: [],
      waitingForPayment:
        payGuestOrder.mock.calls.length > 1
          ? []
          : [{ tableId: "t4", submissionId: "phone1", cents: 3450, lines: [] }],
    }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  const screen = await openTable(el);
  expect(screen.orderId).toBe("wo-4");
  const pay = screen.shadowRoot!.querySelector<HTMLElement>("[data-waiting-order] wt-button");
  expect(pay?.getAttribute("variant")).toBe("secondary");
  expect(pay?.textContent).toContain(money("34.50"));
  expect(screen.shadowRoot!.querySelector('[data-foot="pay"]')?.textContent).toContain(
    money("120.00"),
  );
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  pay!.click();
  await flush(el, 12);
  expect.soft(pay!.hasAttribute("loading")).toBe(true);
  withdrawn.reject({ code: "order.not_waiting" });
  await flush(el, 12);
  expect(screen.shadowRoot!.textContent).toContain("This order is no longer waiting for payment.");
  expect(dialog(el)).toBeNull();
  pay!.click();
  await flush(el, 12);
  expect(payGuestOrder).toHaveBeenCalledWith("t4", "phone1");
  expect(screen.orderId).toBe("wo-9");
  expect(screen.lines.map((item) => item.name)).toEqual(["Octopus", "Bread"]);
  expect(dialog(el)?.balance).toEqual(held);
  expect(cancelBillReaderPayment).not.toHaveBeenCalled();
  inDialog(el, "[data-quiet-pay-cash]")!.click();
  await flush(el);
  expect(dialog(el)?.shadowRoot?.querySelector("wt-form-actions")?.error).toContain(
    "This bill is being paid online.",
  );
  inDialog(el, "[data-cancel-online]")!.click();
  await flush(el);
  expect(cancelBillReaderPayment).toHaveBeenCalledWith(
    "wo-9",
    "checkout",
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  const cash = () =>
    dialog(el)?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-quiet-pay-cash]",
    );
  expect(cash()?.unavailable).toBe(true);
  expect(dialog(el)?.balance?.reserved).toBe("34.50");
  removed = food !== "same";
  if (food === "none") await reread();
  const total = food === "less" ? "10.00" : empty ? "0.00" : "34.50";
  const status = empty ? "abandoned" : "open";
  getBillBalance.mockResolvedValue(balanceOf({ ...guest, total, outstanding: total, status }));
  await vi.advanceTimersByTimeAsync(10_000);
  await flush(el);
  if (empty) {
    await reread();
    await flush(el);
    expect(dialog(el)).toBeNull();
    return expect(screen.shadowRoot!.textContent).toContain("No longer available");
  }
  expect(dialog(el)?.balance?.outstanding).toBe(total);
  expect(cash()?.unavailable).toBe(false);
  expect(inDialog(el, "[data-cancel-online]")).toBeNull();
  const credit = inDialog(el, "[data-pay-credited]");
  const notice = credit?.textContent;
  if (food === "same") return expect(notice).toBeUndefined();
  expect(notice).toContain("No longer available");
  expect(notice).toContain("Octopus\u00a0×\u00a02");
  expect(notice).not.toContain("Bread");
  expect(getComputedStyle(credit!).marginBottom).toBe("16px");
});

it("aligns the waiting heading with the wide order pane", async () => {
  const viewport = { width: innerWidth, height: innerHeight };
  onTestFinished(() => page.viewport(viewport.width, viewport.height));
  await page.viewport(1100, 900);
  const { el } = await mountWidget<TillApp>("till-app", { api: waitingApi() });
  const screen = await openTable(el);
  const pane = screen.shadowRoot!.querySelector<HTMLElement>(".columns .draft-pane")!;
  const heading = pane.querySelector("[data-waiting-order] wt-course-heading")!;
  expect(heading.getBoundingClientRect().left).toBeCloseTo(
    pane.getBoundingClientRect().left + pane.clientLeft,
    0,
  );
});

it.each(["review", "closed", "empty", "allergy", "price"])(
  "shows unavailable dishes after staff Pay (%s)",
  async (scenario) => {
    const reads = vi.spyOn(TillTableReads.prototype, "loadPartyBills");
    const getPartyBills = vi.fn(async () => (checked && scenario === "empty" ? [] : [billOf()]));
    const orders = await waitingApi().readCurrentOrders("party");
    if (scenario === "price")
      Object.assign(orders.waitingForPayment![0]!.lines[0]!, { quantity: 0.2, hardwareUnit: "kg" });
    let checked = false;
    const unavailable = [{ name: "Hake", quantity: 0.2, hardwareUnit: "kg" }];
    const reviewNeeded = scenario === "review" || scenario === "price";
    const api = waitingApi({
      readCurrentOrders: async () => (checked ? { ...orders, waitingForPayment: [] } : orders),
      getGuestOrders: async () =>
        checked && reviewNeeded
          ? [
              {
                ...orders.waitingForPayment![0],
                alert: false,
                room: "Garden",
                table: "4",
                reasons: [],
                unavailable: scenario === "price" ? [] : unavailable,
                priceChanged: scenario === "price",
              },
            ]
          : [],
      answerGuestJob: async () => (checked = false),
      payGuestOrder: async () => {
        checked = true;
        if (scenario === "allergy")
          return {
            billId: null,
            allergy: [{ name: "Steak", codes: ["milk"], allergens: { milk: {} } }],
          };
        return { billId: null, review: reviewNeeded, unavailable };
      },
      getPartyBills,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    const screen = await openTable(el);
    if (scenario === "price") expect.soft(screen.shadowRoot!.textContent).toContain("200\u00a0g");
    screen.shadowRoot!.querySelector<HTMLElement>("[data-waiting-order] wt-button")!.click();
    await flush(el, 12);
    expect(dialog(el)).toBeNull();
    const review = el.shadowRoot!.querySelector(".guest-review");
    const notice = scenario === "review" ? review?.textContent : screen.shadowRoot!.textContent;
    if (scenario === "price") {
      expect
        .soft(review!.querySelector("strong")?.textContent)
        .toContain("The total has changed to " + money("34.50"));
      expect(review!.textContent).toContain("200 g");
      return;
    }
    if (scenario === "allergy") {
      expect(notice).toContain("Steak");
      expect(notice).toContain("Contains: milk");
      return expect(notice).toContain("Order not sent");
    }
    expect(notice).toContain("No longer available");
    expect(notice).toContain("Hake\u00a0200\u00a0g");
    if (scenario === "review") {
      expect(notice).toContain("Octopus");
      expect(notice).toContain(money("34.50"));
      expect(review!.querySelector('[data-answer="accept"]')).not.toBeNull();
      expect(review!.querySelector('[data-answer="decline"]')).not.toBeNull();
      expect(screen.shadowRoot!.querySelector("[data-waiting-order]")).toBeNull();
      pastEarlyPress();
      pastEarlyPress();
      review!.querySelector<HTMLElement>('[data-answer="accept"]')!.click();
      await flush(el, 12);
      expect(screen.shadowRoot!.querySelector("[data-waiting-order] wt-button")).not.toBeNull();
      return;
    }
    expect(notice).toContain("Order not sent");
    if (scenario === "empty") {
      getPartyBills.mockClear();
      await (reads.mock.contexts.at(-1) as TillTableReads).loadPartyBills();
      await flush(el);
      expect(tableOrder(el).orderId).toBeUndefined();
      expect(getPartyBills).toHaveBeenCalled();
      expect(tableOrder(el).shadowRoot!.textContent).toContain("Hake");
      expect(tableOrder(el).shadowRoot!.querySelector('[data-foot="pay"]')).toBeNull();
    } else {
      expect(screen.orderId).toBe("wo-4");
      expect(screen.shadowRoot!.querySelector('[data-foot="pay"]')).not.toBeNull();
    }
    expect(screen.shadowRoot!.querySelector("[data-waiting-order]")).toBeNull();
  },
);
