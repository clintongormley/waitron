import { deferred } from "../test/clock-app.js";
import { allergyView } from "../test/allergy-app-fixture.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { TillApp } from "./till-app.js";
import { setLocale } from "./i18n/t.js";
import type { BillPaymentView, WaitingBookingPayment } from "./api/payments-api.js";
import {
  balanceOf,
  cardPaymentOf,
  closeBillPay,
  emit,
  lock,
  shell,
  dialog,
  billOf,
  flush,
  inDialog,
  money,
  openDialog,
  openTable,
  resetBillPayDrafts,
  stubApi,
  press,
  takeBillPaymentFromDialog,
  tableOrder,
  text,
  till,
} from "../test/bill-pay-app.js";
import { usePressClock } from "./widgets/early-press.test-helpers.js";

usePressClock();

const readerTill = {
  ...till,
  cardProvider: "simulator",
  capabilities: ["print-receipt", "take-cash", "integrated-card-payment"],
};

const acme: WaitingBookingPayment = {
  saleId: "sale-f3",
  invoiceNumber: "F/3",
  kind: "full",
  payer: "Acme SL",
  bookingDate: "2026-12-14",
  partySize: 40,
  left: "1000.00",
  atThisTable: true,
};

const takenOff: BillPaymentView = {
  id: "bp-1",
  saleId: acme.saleId,
  submissionId: "s-1",
  kind: "contribution",
  shareOf: null,
  method: "booking_advance",
  entry: null,
  applied: "1000.00",
  tip: "0.00",
  tendered: null,
  change: null,
  state: "received",
  createdAt: "2026-12-14T20:00:00.000Z",
  receivedAt: "2026-12-14T20:00:00.000Z",
  refunds: [],
};

beforeEach(() => {
  setLocale("en");
  resetBillPayDrafts();
});
afterEach(cleanupWidgets);
afterEach(() => vi.restoreAllMocks());

const notice = (el: TillApp) =>
  tableOrder(el).shadowRoot!.querySelector("[data-booking-payment-waiting]");

it("the notice shows on the table with a waiting payment and not on another", async () => {
  const waiting = balanceOf({
    total: "1400.00",
    outstanding: "1400.00",
    bookingPaymentsWaiting: [acme],
  });
  const getBillBalance = vi.fn().mockResolvedValue(waiting);
  const api = stubApi({
    getPartyBills: vi
      .fn()
      .mockResolvedValue([
        billOf({ total: "1400.00", outstanding: "1400.00", bookingPaymentWaiting: true }),
      ]),
    getBillBalance,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await vi.waitFor(() =>
    expect(text(notice(el))).toBe(`Booking payment waiting: ${money("1000.00")}`),
  );
  cleanupWidgets();

  const elsewhere = balanceOf({ bookingPaymentsWaiting: [{ ...acme, atThisTable: false }] });
  const other = stubApi({
    getPartyBills: vi.fn().mockResolvedValue([billOf()]),
    getBillBalance: vi.fn().mockResolvedValue(elsewhere),
  });
  const { el: otherTable } = await mountWidget<TillApp>("till-app", { api: other });
  await openTable(otherTable);
  await flush(otherTable);
  expect(
    tableOrder(otherTable).shadowRoot!.querySelector("[data-order-summary], [data-bill-actions]"),
  ).not.toBeNull();
  expect(notice(otherTable)).toBeNull();
});

it.each([false, true])(
  "charges 400.00 after applying a booking payment, answer lost %s",
  async (lost) => {
    const before = balanceOf({
      total: "1400.00",
      outstanding: "1400.00",
      bookingPaymentsWaiting: [acme],
    });
    const after = balanceOf({
      total: "1400.00",
      received: "1000.00",
      outstanding: "400.00",
      payments: [takenOff],
      bookingPaymentsWaiting: [],
    });
    let owed = before;
    const takeOffBookingPayment = vi.fn(async () => {
      owed = after;
      if (lost) throw new TypeError("Failed to fetch");
      return after;
    });
    const previewBillPayment = vi.fn(async () => ({
      kind: "allocated",
      applied: owed.outstanding,
      tip: "0.00",
      charged: owed.outstanding,
      change: null,
    }));
    const takeBillPayment = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue(readerTill),
      getPartyBills: vi
        .fn()
        .mockResolvedValue([
          billOf({ total: "1400.00", outstanding: "1400.00", bookingPaymentWaiting: true }),
        ]),
      getBillBalance: vi.fn(async () => owed),
      takeOffBookingPayment,
      previewBillPayment,
      takeBillPayment,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    await openDialog(el, "rest");

    await userEvent.click(inDialog(el, "[data-booking-payment]")!);
    await flush(el);

    expect(takeOffBookingPayment).toHaveBeenCalledExactlyOnceWith(
      "wo-4",
      expect.any(String),
      "sale-f3",
    );
    await vi.waitFor(() =>
      expect(text(inDialog(el, "[data-quiet-pay-card]"))).toBe(`Charge ${money("400.00")}`),
    );
    expect(inDialog(el, "[data-booking-payments]")).toBeNull();
    await takeBillPaymentFromDialog(el);
    await press(el, "[data-demo-reader-captured]");
    await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalled());
    expect(takeBillPayment.mock.calls[0]?.[1]).toMatchObject({ applied: "400.00" });
  },
);

it.each(["1000.00", "1400.00"])(
  "Try again confirms the booking payment on a %s bill after losing both replies",
  async (total) => {
    const full = total === "1000.00";
    let owed = balanceOf({ total, outstanding: total, bookingPaymentsWaiting: [acme] });
    const getBillBalance = vi.fn(async () => owed);
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue(readerTill),
      getPartyBills: async () => [
        billOf({ total, outstanding: owed.outstanding, hasPayments: !!owed.payments.length }),
      ],
      getBillBalance,
      takeOffBookingPayment: async () => {
        owed = balanceOf({
          total,
          received: "1000.00",
          outstanding: full ? "0.00" : "400.00",
          payments: [takenOff],
          bookingPaymentsWaiting: [],
        });
        getBillBalance.mockRejectedValueOnce(new TypeError("Failed to fetch"));
        throw new TypeError("Failed to fetch");
      },
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    await openDialog(el, "rest");
    await userEvent.click(inDialog(el, "[data-booking-payment]")!);
    await expect.poll(() => inDialog(el, "[data-first-read-retry]")).toBeTruthy();
    await userEvent.click(inDialog(el, "[data-first-read-retry]")!);
    if (full) {
      await expect.poll(() => dialog(el)).toBeNull();
      expect(tableOrder(el).billBalance?.outstanding).toBe("0.00");
    } else {
      await expect
        .poll(() => text(inDialog(el, "[data-quiet-pay-card]")))
        .toBe(`Charge ${money("400.00")}`);
      expect(inDialog(el, "[data-booking-payments]")).toBeNull();
    }
  },
);

it.each(["Exact", "Lost", "Overpaid", "Cancel", "save refused", "Pay closed", "staff changed"])(
  "%s when applying an advance asks about allergies",
  async (mode) => {
    const cancel = mode === "Cancel";
    const overpaid = mode === "Overpaid";
    const total = overpaid ? "800.00" : "1000.00";
    let owed = balanceOf({ total, outstanding: total, bookingPaymentsWaiting: [acme] });
    const takeOffBookingPayment = vi
      .fn()
      .mockRejectedValueOnce({ code: "allergy.unanswered", partyId: "v1" })
      .mockImplementationOnce(async () => {
        owed = balanceOf({
          total,
          received: "1000.00",
          status: "open",
          payments: [takenOff],
          outstanding: overpaid ? "-200.00" : "0.00",
          overpaid: overpaid ? "200.00" : undefined,
          refundDestinations: overpaid
            ? {
                overpaid: [
                  {
                    method: "outside_waitron",
                    paymentId: takenOff.id,
                    maximum: "200.00",
                    available: true,
                    reason: null,
                  },
                ],
                keptTip: [],
              }
            : undefined,
        });
        if (mode === "Lost") throw new TypeError("Failed to fetch");
        return owed;
      });
    const savePartyAllergy = vi.fn().mockResolvedValue(allergyView("none"));
    if (mode === "save refused")
      savePartyAllergy.mockRejectedValueOnce({ code: "allergy.invalid" });
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue(readerTill),
      getPartyBills: vi.fn(async () => [
        billOf({
          total,
          outstanding: owed.outstanding,
          hasPayments: owed.payments.length > 0,
          bookingPaymentWaiting: owed.payments.length ? undefined : true,
          overpaid: owed.overpaid,
        }),
      ]),
      getBillBalance: vi.fn(async () => owed),
      takeOffBookingPayment,
      previewPartyAllergy: vi
        .fn()
        .mockResolvedValue(allergyView(null, { kind: "lines", orderId: "wo-4", lineNos: [] })),
      savePartyAllergy,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el, ["payment.take", "sale.refund"]);
    await openDialog(el, "rest");
    const click = async (key: string) => {
      await userEvent.click(inDialog(el, key)!);
      await flush(el);
    };
    await click("[data-booking-payment]");
    const question = () => el.shadowRoot!.querySelector("till-party-allergy-dialog");
    await expect.poll(question).not.toBeNull();
    const root = question()!.shadowRoot!;
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(question());
    expect(inDialog(el, "till-supervisor-override-dialog")).toBeNull();
    const answer = (key: string) => userEvent.click(root.querySelector<HTMLElement>(key)!);
    if (mode === "Pay closed" || mode === "staff changed") {
      if (mode === "staff changed") {
        emit(shell(el), "logout");
        await expect.poll(() => lock(el)).not.toBeNull();
        emit(lock(el), "logged-in", { personId: "p2", displayName: "Ben", permissions: [] });
        await flush(el);
        expect(lock(el)).toBeNull();
      } else await closeBillPay(el);
      await expect.poll(question).toBeNull();
      expect(takeOffBookingPayment).toHaveBeenCalledOnce();
      return;
    }
    if (!cancel) await answer("[data-none]");
    if (mode === "save refused") await expect.poll(() => question()?.refusal).toBeTruthy();
    if (cancel || mode === "save refused") {
      await answer("[data-cancel]");
      expect(inDialog(el, "[data-booking-payment]")).not.toBeNull();
      expect(inDialog(el, "till-supervisor-override-dialog")).toBeNull();
      expect(takeOffBookingPayment).toHaveBeenCalledTimes(1);
      return;
    }
    await vi.waitFor(() => expect(takeOffBookingPayment).toHaveBeenCalledTimes(2));
    expect(savePartyAllergy.mock.invocationCallOrder[0]).toBeLessThan(
      takeOffBookingPayment.mock.invocationCallOrder[1]!,
    );
    expect(takeOffBookingPayment.mock.calls[0]).toEqual(["wo-4", expect.any(String), acme.saleId]);
    expect(takeOffBookingPayment.mock.calls[1]).toEqual(takeOffBookingPayment.mock.calls[0]);
    await expect.poll(() => dialog(el)).toBeNull();
    expect(tableOrder(el).billBalance?.outstanding).toBe(overpaid ? "-200.00" : "0.00");
    expect(tableOrder(el).billBalance?.status).toBe("open");
    expect(owed.received).toBe("1000.00");
    const action = overpaid ? "[data-give-back]" : "[data-foot=close-print]";
    await expect.poll(() => tableOrder(el).shadowRoot!.querySelector(action)).not.toBeNull();
  },
);

it("updates the table when a booking payment succeeds after Pay closes", async () => {
  const waiting = balanceOf({
    total: "1400.00",
    outstanding: "1400.00",
    bookingPaymentsWaiting: [acme],
  });
  const answer = deferred<typeof waiting>();
  const takeOffBookingPayment = vi.fn(() => answer.promise);
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue(readerTill),
    getPartyBills: vi
      .fn()
      .mockResolvedValue([
        billOf({ total: "1400.00", outstanding: "1400.00", bookingPaymentWaiting: true }),
      ]),
    getBillBalance: vi.fn().mockResolvedValue(waiting),
    takeOffBookingPayment,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");
  await userEvent.click(inDialog(el, "[data-booking-payment]")!);
  await flush(el);
  expect(takeOffBookingPayment).toHaveBeenCalledOnce();
  await closeBillPay(el);
  expect(notice(el)).not.toBeNull();
  answer.resolve(
    balanceOf({
      total: "1400.00",
      received: "1000.00",
      outstanding: "400.00",
      payments: [takenOff],
      bookingPaymentsWaiting: [],
    }),
  );
  await expect.poll(() => tableOrder(el).billBalance?.outstanding).toBe("400.00");
  expect(notice(el)).toBeNull();
});

it.each([
  ["cash", "Refunded in cash"],
  ["outside_waitron", "Refunded outside Waitron"],
] as const)(
  "shows the €500 booking refund by %s in View payments before Close",
  async (method, label) => {
    const refund = {
      id: "r-1",
      paymentId: takenOff.id,
      submissionId: "s-2",
      appliedAmount: "500.00",
      tipAmount: "0.00",
      reason: "Overpaid",
      createdAt: takenOff.createdAt,
      completedAt: takenOff.createdAt,
      state: "completed" as const,
      method,
    };
    const bill = { total: "500.00", outstanding: "0.00" };
    const api = stubApi({
      getTill: vi.fn().mockResolvedValue(readerTill),
      getPartyBills: vi.fn().mockResolvedValue([billOf({ ...bill, hasPayments: true })]),
      getBillBalance: vi.fn().mockResolvedValue(
        balanceOf({
          ...bill,
          received: "500.00",
          payments: [{ ...takenOff, refunds: [refund] }],
        }),
      ),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    const view = () =>
      tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-view-payments]");
    await expect.poll(view).not.toBeNull();
    view()!.click();
    const rows = () => [...(dialog(el)?.shadowRoot!.querySelectorAll("[data-history]") ?? [])];
    await vi.waitFor(() =>
      expect(rows()).toContainEqual(
        expect.objectContaining({ label, value: `−${money("500.00")}` }),
      ),
    );
  },
);

it("returns to the seated bill for the full meal when Check again finds a declined booking charge", async () => {
  const waiting = cardPaymentOf({ state: "pending", applied: "10.00", receivedAt: null });
  const held = { total: "18.00", outstanding: "8.00", reserved: "10.00" };
  const failed = { ...waiting, state: "failed" as const };
  const checkBillReaderPayment = vi.fn().mockResolvedValue({
    outcome: "failed",
    payment: failed,
    paidOn: "booking",
    balance: balanceOf({
      workingOrderId: "booking",
      status: "abandoned",
      total: "0.00",
      outstanding: "0.00",
      payments: [failed],
    }),
    sourceBalance: balanceOf({ total: "18.00", outstanding: "18.00" }),
  });
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue(readerTill),
    getPartyBills: vi.fn().mockResolvedValue([billOf(held)]),
    getBillBalance: vi.fn().mockResolvedValue(balanceOf({ ...held, payments: [waiting] })),
    checkBillReaderPayment,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");
  expect(dialog(el)?.balance?.outstanding).toBe("8.00");
  await press(el, "[data-check-pending]");
  expect(checkBillReaderPayment).toHaveBeenCalledWith("wo-4", "sub-1", expect.anything());
  expect(dialog(el)?.balance).toMatchObject({ workingOrderId: "wo-4", outstanding: "18.00" });
});

it("offers replacement cash but never Count as paid for the unanswered booking card", async () => {
  const waiting = cardPaymentOf({
    state: "pending",
    applied: "10.00",
    receivedAt: null,
    canChoose: true,
    replaceOnly: true,
  });
  const held = { total: "18.00", received: "8.00", outstanding: "0.00", reserved: "10.00" };
  const payment = cardPaymentOf({
    state: "pending",
    applied: "10.00",
    receivedAt: null,
    readerChoice: "replace",
  });
  const checkBillReaderPayment = vi.fn().mockResolvedValue({
    outcome: "pending",
    payment,
    paidOn: "booking",
    balance: balanceOf({ workingOrderId: "booking", payments: [payment] }),
    sourceBalance: balanceOf({
      ...held,
      reserved: "0.00",
      outstanding: "10.00",
      payments: [payment],
    }),
  });
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue(readerTill),
    getPartyBills: vi.fn().mockResolvedValue([billOf(held)]),
    getBillBalance: vi.fn().mockResolvedValue(balanceOf({ ...held, payments: [waiting] })),
    checkBillReaderPayment,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");
  expect(inDialog(el, "[data-check-pending]")).not.toBeNull();
  expect.soft(inDialog(el, "[data-count-paid]")).toBeNull();
  await press(el, "[data-quiet-pay-cash]");
  expect(checkBillReaderPayment).toHaveBeenCalledWith(
    "wo-4",
    "sub-1",
    expect.objectContaining({ choice: "replace" }),
  );
  expect(dialog(el)?.balance).toMatchObject({ workingOrderId: "wo-4", outstanding: "10.00" });
});
