import type { TillApp } from "./till-app.js";
import { usePressClock } from "./widgets/early-press.test-helpers.js";
import { beforeEach, expect, it, vi } from "vitest";
import { equipmentItem } from "../test/pay-equipment-fixtures.js";
import { deferred } from "../test/clock-app.js";
import { liveReadFixture } from "../test/live-connection.js";
import { takeCash } from "../test/cash-pay.js";
import {
  cash,
  cardPaymentOf,
  equipmentWith,
  discardUnsavedLeave,
  emit,
  takeBillPaymentFromDialog,
  wholeCard,
  choosePayWay,
  dialog,
  flush,
  inDialog,
  invoiceOf,
  takenOf,
  till,
  type,
} from "../test/bill-pay-app.js";
import {
  ID,
  balance,
  box,
  foot,
  openFromBills,
  press,
  receipt,
  resetBox,
} from "./till-app-reopen-own-screen.test-helpers.js";

usePressClock();
beforeEach(() => {
  resetBox();
  box.unchanged = false;
  box.bill = { outstanding: "9.00" };
  box.balance = { received: "51.00", outstanding: "9.00" };
  box.listed = {
    ...box.listed,
    state: "part-paid",
    invoiceNumber: "S/1203",
    paid: "51.00",
    stillOwed: "9.00",
  };
});

const cashTill = () => ({
  getTill: vi
    .fn()
    .mockResolvedValue({ ...till, capabilities: ["print-receipt", "take-cash", "take-orders"] }),
});

it.each(["v1", null])(
  "opens Pay on the reopened bill with Items unavailable (party %s)",
  async (partyId) => {
    box.listed = { ...box.listed, partyId };
    const { el, api } = await openFromBills(cashTill());
    expect(foot(el)).toEqual([["Pay €9.00", "primary"]]);
    api.getFindBill!.mockClear();
    press(el, '[data-foot="pay"]');
    await expect.poll(() => inDialog(el, '[data-quiet-pay-way="items"]')?.disabled).toBe(true);
    expect(api.getFindBill!.mock.calls[0]![0]).toBe(ID);
  },
);

it("shows the remainder on the reopened bill after a part payment without waiting for live news", async () => {
  const takeBillPayment = vi.fn(async () => {
    box.bill = { outstanding: "5.00" };
    box.balance = { received: "55.00", outstanding: "5.00" };
    return takenOf(
      { id: "cash-2", applied: "4.00", tendered: "4.00", change: "0.00" },
      { ...balance, ...box.balance },
    );
  });
  const { el } = await openFromBills({
    ...cashTill(),
    takeBillPayment,
    previewBillPayment: vi.fn().mockResolvedValue(cash("4.00", "0.00")),
  });
  press(el, '[data-foot="pay"]');
  await expect.poll(() => inDialog(el, '[data-quiet-pay-way="contribution"]')).toBeTruthy();
  await choosePayWay(el, "contribution");
  await type(el, "amount", "4");
  await takeCash(el, { tendered: "4" });
  expect(takeBillPayment).toHaveBeenCalledOnce();
  await expect.poll(() => foot(el)).toEqual([["Pay €5.00", "primary"]]);
});

it("refreshes the bill instead of taking money when the balance has just been cleared", async () => {
  const { el } = await openFromBills(cashTill());
  box.listed = { ...box.listed, stillOwed: "0.00", paid: "60.00" };
  box.bill = {};
  box.balance = {};
  press(el, '[data-foot="pay"]');
  await expect
    .poll(() => foot(el))
    .toEqual([
      ["Print corrected receipt", "primary"],
      ["Email corrected receipt", "secondary"],
    ]);
  expect(dialog(el)).toBeNull();
});

const settlement = (el: TillApp) =>
  el.shadowRoot!.querySelector("till-settlement-document-dialog")?.shadowRoot;
const paidBack = (el: TillApp) =>
  settlement(el)
    ?.querySelector("till-paid-screen")
    ?.shadowRoot?.querySelector<HTMLElement>("[data-pay-next]");
it.each([true, false])(
  "shows change before the newest receipt (early close news %s)",
  async (early) => {
    const stream = liveReadFixture();
    const answer = deferred<void>();
    const takeBillPayment = vi.fn(async () => {
      await answer.promise;
      return takenOf(
        { id: "cash-2", applied: "9.00", tendered: "10.00", change: "1.00" },
        { ...balance, status: "settled", outstanding: "0.00" },
        invoiceOf("60.00"),
      );
    });
    const { el, api } = await openFromBills({
      ...cashTill(),
      readLiveEvents: stream.read,
      takeBillPayment,
      previewBillPayment: vi.fn().mockResolvedValue(cash("9.00", "1.00")),
    });
    press(el, '[data-foot="pay"]');
    await expect.poll(() => inDialog(el, '[data-quiet-pay-way="whole"]')).toBeTruthy();
    await choosePayWay(el, "whole");
    await takeCash(el, { tendered: "10" });
    expect(takeBillPayment).toHaveBeenCalledOnce();
    api.getBillReopening!.mockClear();
    box.reopened = false;
    box.receipt = { saleId: "sale-new", workingOrderId: null };
    if (early) {
      stream.event("ready");
      stream.event("change", '[{"type":"working_orders"}]');
      await expect.poll(() => api.getBillReopening!.mock.calls.length).toBeGreaterThan(0);
      await flush(el);
      expect(dialog(el)).not.toBeNull();
      expect(api.getTransactionReceipt!).not.toHaveBeenCalled();
    }
    answer.resolve();
    await expect
      .poll(() => settlement(el)?.querySelector("[data-settlement-change]")?.textContent)
      .toContain("€1.00");
    expect(api.getTransactionReceipt!).not.toHaveBeenCalled();
    paidBack(el)!.click();
    await expect.poll(() => receipt(el)).not.toBeNull();
    expect(api.getTransactionReceipt!).toHaveBeenCalledExactlyOnceWith(
      "sale-new",
      expect.anything(),
    );
  },
);

it.each(["declined", "timeout", "lost reply"] as const)(
  "shows the right balance or newest receipt after a card payment (%s), charging only once",
  async (outcome) => {
    const waiting = outcome === "timeout";
    box.balance.payments = [cardPaymentOf({ id: "p1", applied: "51.00" })];
    const takeBillPayment = vi.fn(async (_id: string, request: { submissionId: string }) => {
      const payment = cardPaymentOf({
        id: "p2",
        submissionId: request.submissionId,
        applied: "9.00",
        state: waiting ? "pending" : outcome === "declined" ? "declined" : "received",
      });
      box.balance = {
        ...box.balance,
        payments: [...box.balance.payments!, payment],
        ...(waiting && { reserved: "9.00", outstanding: "0.00" }),
      };
      if (outcome === "lost reply") {
        box.reopened = false;
        box.receipt = { saleId: "sale-new", workingOrderId: null };
        Object.assign(box.balance, { status: "settled", received: "60.00", outstanding: "0.00" });
        throw new TypeError("Failed to fetch");
      }
      return { outcome, payment, balance: { ...balance, ...box.balance } };
    });
    const { el, api } = await openFromBills({
      takeBillPayment,
      getTill: vi.fn().mockResolvedValue({
        ...till,
        cardProvider: "sumup_cloud",
        capabilities: [...till.capabilities, "take-orders", "integrated-card-payment"],
        activeReaders: [{ id: "r-1", name: "Reader 2", provider: "sumup_cloud" }],
        defaultReaderId: "r-1",
      }),
      getDeviceEquipment: vi
        .fn()
        .mockResolvedValue(equipmentWith(equipmentItem("r-1", "Reader 2", { provider: "sumup" }))),
      getFiledTicket: vi.fn().mockResolvedValue(invoiceOf("60.00")),
      printReceipt: vi.fn().mockResolvedValue({ outcome: "queued" }),
      getReceiptPrintStatus: vi.fn().mockResolvedValue({ status: "done" }),
      previewBillPayment: vi
        .fn()
        .mockResolvedValue({ ...wholeCard, applied: "9.00", charged: "9.00" }),
    });
    press(el, '[data-foot="pay"]');
    await expect.poll(() => inDialog(el, '[data-quiet-pay-way="whole"]')).toBeTruthy();
    await choosePayWay(el, "whole");
    await takeBillPaymentFromDialog(el);
    await expect.poll(() => takeBillPayment).toHaveBeenCalledOnce();
    if (outcome === "lost reply") {
      await expect.poll(() => paidBack(el), { timeout: 5000 }).toBeTruthy();
      paidBack(el)!.click();
      await expect.poll(() => receipt(el)).not.toBeNull();
      expect(api.getTransactionReceipt!).toHaveBeenCalledExactlyOnceWith(
        "sale-new",
        expect.anything(),
      );
      expect(takeBillPayment).toHaveBeenCalledOnce();
      return;
    }
    await expect.poll(() => dialog(el)?.busy).toBe(false);
    if (!waiting) expect(dialog(el)?.refusal?.code).toBe("declined");
    emit(dialog(el)!.shadowRoot!.querySelector("wt-top-bar")!, "wt-back");
    if (!waiting) await discardUnsavedLeave(el);
    await expect.poll(() => dialog(el)).toBeNull();
    await flush(el);
    expect(foot(el)).toEqual(waiting ? [] : [["Pay €9.00", "primary"]]);
    expect(takeBillPayment).toHaveBeenCalledOnce();
  },
);
