import { beforeEach, expect, it, vi } from "vitest";
import { deferred } from "../test/clock-app.js";
import { liveReadFixture } from "../test/live-connection.js";
import { takeCash } from "../test/cash-pay.js";
import {
  cash,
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
    const paid = () => el.shadowRoot!.querySelector("till-settlement-document-dialog")?.shadowRoot;
    await expect
      .poll(() => paid()?.querySelector("[data-settlement-change]")?.textContent)
      .toContain("€1.00");
    expect(api.getTransactionReceipt!).not.toHaveBeenCalled();
    paid()!
      .querySelector("till-paid-screen")!
      .shadowRoot!.querySelector<HTMLElement>("[data-pay-next]")!
      .click();
    await expect.poll(() => receipt(el)).not.toBeNull();
    expect(api.getTransactionReceipt!).toHaveBeenCalledExactlyOnceWith(
      "sale-new",
      expect.anything(),
    );
  },
);
