import { deferred } from "../test/clock-app.js";
import { allergyView } from "../test/allergy-app-fixture.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { readRefundDrawer } from "@waitron/ui";
import { TillApp } from "./till-app.js";
import { setLocale } from "./i18n/t.js";
import type { TillApi } from "./api/client.js";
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

it("after Take off its inline card button sends 400.00", async () => {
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
  const takeOffBookingPayment = vi.fn(async () => (owed = after));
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
  await userEvent.click(inDialog(el, "[data-take-off-confirm]")!);
  await vi.waitFor(() => expect(inDialog(el, "[data-take-off]")).toBeNull());

  expect(takeOffBookingPayment).toHaveBeenCalledExactlyOnceWith(
    "wo-4",
    expect.any(String),
    "sale-f3",
    undefined,
  );
  expect(inDialog(el, "[data-booking-payments]")).toBeNull();
  await vi.waitFor(() =>
    expect(text(inDialog(el, "[data-quiet-pay-card]"))).toBe(`Charge ${money("400.00")}`),
  );
  await takeBillPaymentFromDialog(el);
  await press(el, "[data-demo-reader-captured]");
  await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalled());
  expect(takeBillPayment.mock.calls[0]?.[1]).toMatchObject({ applied: "400.00" });
});

it("Keep the difference asks a sale.rectify holder in place and sends their PIN with it", async () => {
  const takeOffBookingPayment = vi
    .fn()
    .mockRejectedValueOnce({
      code: "advance.exceeds_bill",
      status: 409,
      advances: "1000.00",
      mealTotal: "800.00",
    })
    .mockRejectedValueOnce({ code: "authorization.not_permitted", status: 403 })
    .mockResolvedValueOnce(balanceOf({ total: "800.00", outstanding: "0.00", status: "settled" }));
  const listApprovers = vi.fn().mockResolvedValue([{ personId: "boss", displayName: "Marta" }]);
  const owed = balanceOf({
    total: "800.00",
    outstanding: "800.00",
    bookingPaymentsWaiting: [acme],
  });
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue(readerTill),
    getPartyBills: vi
      .fn()
      .mockResolvedValue([
        billOf({ total: "800.00", outstanding: "800.00", bookingPaymentWaiting: true }),
      ]),
    getBillBalance: vi.fn(async () => owed),
    takeOffBookingPayment,
    listApprovers,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");

  await userEvent.click(inDialog(el, "[data-booking-payment]")!);
  await flush(el);
  await userEvent.click(inDialog(el, "[data-take-off-confirm]")!);
  await vi.waitFor(() => expect(inDialog(el, "[data-take-off-keep]")).not.toBeNull());
  await userEvent.click(inDialog(el, "[data-take-off-keep]")!);
  await flush(el);
  expect(text(inDialog(el, "[data-keep-question]"))).toContain("and close now");
  await userEvent.click(inDialog(el, "[data-take-off-keep]")!);
  await vi.waitFor(() => expect(inDialog(el, "till-supervisor-override-dialog")).not.toBeNull());
  expect(listApprovers).toHaveBeenCalledWith("sale.rectify");

  inDialog(el, "till-supervisor-override-dialog")!.dispatchEvent(
    new CustomEvent("override-confirm", { detail: { personId: "boss", pin: "1234" } }),
  );
  await vi.waitFor(() => expect(takeOffBookingPayment).toHaveBeenCalledTimes(3));
  expect(takeOffBookingPayment.mock.calls.map((call) => call.slice(3))).toEqual([
    [undefined],
    [{ expectedKept: "200.00" }],
    [{ override: { personId: "boss", pin: "1234" }, expectedKept: "200.00" }],
  ]);
});

it("Keep refused as changed reads the bill again and asks once more with what stays now", async () => {
  const takeOffBookingPayment = vi
    .fn()
    .mockRejectedValueOnce({
      code: "advance.exceeds_bill",
      status: 409,
      advances: "1000.00",
      mealTotal: "800.00",
    })
    .mockImplementationOnce(() => {
      outstanding = "500.00";
      return Promise.reject({ code: "advance.keep_changed", status: 409, kept: "500.00" });
    })
    .mockResolvedValueOnce(balanceOf({ total: "800.00", outstanding: "0.00", status: "settled" }));
  // Another till takes €300 cash just before Keep reaches the box.
  let outstanding = "800.00";
  const getBillBalance = vi.fn(async () =>
    balanceOf({ total: "800.00", outstanding, bookingPaymentsWaiting: [acme] }),
  );
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue(readerTill),
    getPartyBills: vi
      .fn()
      .mockResolvedValue([
        billOf({ total: "800.00", outstanding: "800.00", bookingPaymentWaiting: true }),
      ]),
    getBillBalance,
    takeOffBookingPayment,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");

  await userEvent.click(inDialog(el, "[data-booking-payment]")!);
  await flush(el);
  await userEvent.click(inDialog(el, "[data-take-off-confirm]")!);
  await vi.waitFor(() => expect(inDialog(el, "[data-take-off-keep]")).not.toBeNull());
  await userEvent.click(inDialog(el, "[data-take-off-keep]")!);
  await flush(el);
  const reads = getBillBalance.mock.calls.length;
  await userEvent.click(inDialog(el, "[data-take-off-keep]")!);

  await vi.waitFor(() =>
    expect(text(inDialog(el, "[data-take-off-refusal]"))).toBe(
      "What stays on the booking's payment has changed.",
    ),
  );
  expect(getBillBalance.mock.calls.length).toBeGreaterThan(reads);
  await vi.waitFor(() => expect(text(inDialog(el, "[data-keep-question]"))).toContain("500"));
  await userEvent.click(inDialog(el, "[data-take-off-keep]")!);
  await vi.waitFor(() => expect(takeOffBookingPayment).toHaveBeenCalledTimes(3));
  expect(takeOffBookingPayment.mock.calls.map((call) => call.slice(3))).toEqual([
    [undefined],
    [{ expectedKept: "200.00" }],
    [{ expectedKept: "500.00" }],
  ]);
});

it("Keep refused as changed after dishes added elsewhere, the payment no longer more than owed, reads the bill again and offers Take off", async () => {
  const takeOffBookingPayment = vi
    .fn()
    .mockRejectedValueOnce({
      code: "advance.exceeds_bill",
      status: 409,
      advances: "1000.00",
      mealTotal: "800.00",
    })
    .mockImplementationOnce(() => {
      total = "1200.00";
      return Promise.reject({ code: "advance.keep_changed", status: 409, kept: "0.00" });
    })
    .mockResolvedValueOnce(balanceOf({ total: "1200.00", outstanding: "200.00" }));
  // Another till adds €400 of dishes just before Keep reaches the box.
  let total = "800.00";
  const getBillBalance = vi.fn(async () =>
    balanceOf({ total, outstanding: total, bookingPaymentsWaiting: [acme] }),
  );
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue(readerTill),
    getPartyBills: vi
      .fn()
      .mockResolvedValue([
        billOf({ total: "800.00", outstanding: "800.00", bookingPaymentWaiting: true }),
      ]),
    getBillBalance,
    takeOffBookingPayment,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");

  await userEvent.click(inDialog(el, "[data-booking-payment]")!);
  await flush(el);
  await userEvent.click(inDialog(el, "[data-take-off-confirm]")!);
  await vi.waitFor(() => expect(inDialog(el, "[data-take-off-keep]")).not.toBeNull());
  await userEvent.click(inDialog(el, "[data-take-off-keep]")!);
  await flush(el);
  await userEvent.click(inDialog(el, "[data-take-off-keep]")!);

  await vi.waitFor(() => expect(inDialog(el, "[data-take-off-confirm]")).not.toBeNull());
  expect(inDialog(el, "[data-take-off-keep]")).toBeNull();
  expect(inDialog(el, "[data-keep-question]")).toBeNull();
  await userEvent.click(inDialog(el, "[data-take-off-confirm]")!);
  await vi.waitFor(() => expect(takeOffBookingPayment).toHaveBeenCalledTimes(3));
  expect(takeOffBookingPayment.mock.calls.map((call) => call.slice(3))).toEqual([
    [undefined],
    [{ expectedKept: "200.00" }],
    [undefined],
  ]);
});

it("after cash, Take off refused as overpaid offers Keep, which closes the bill at nothing to pay", async () => {
  const takeOffBookingPayment = vi
    .fn()
    .mockRejectedValueOnce({ code: "bill.overpaid", status: 409, workingOrderId: "wo-4" })
    .mockImplementationOnce(async () => (owed = settled));
  const settled = balanceOf({
    total: "800.00",
    received: "800.00",
    outstanding: "0.00",
    status: "settled",
  });
  let owed = balanceOf({
    total: "800.00",
    received: "300.00",
    outstanding: "500.00",
    bookingPaymentsWaiting: [acme],
  });
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue(readerTill),
    getPartyBills: vi
      .fn()
      .mockResolvedValue([
        billOf({ total: "800.00", outstanding: "500.00", bookingPaymentWaiting: true }),
      ]),
    getBillBalance: vi.fn(async () => owed),
    takeOffBookingPayment,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");

  await userEvent.click(inDialog(el, "[data-booking-payment]")!);
  await flush(el);
  await userEvent.click(inDialog(el, "[data-take-off-confirm]")!);
  await vi.waitFor(() => expect(inDialog(el, "[data-take-off-keep]")).not.toBeNull());
  expect(text(inDialog(el, "[data-take-off-refusal]"))).toBe(
    `The booking's payment (${money("1000.00")}) is more than this bill still owes (${money("500.00")}).`,
  );
  await userEvent.click(inDialog(el, "[data-take-off-keep]")!);
  await flush(el);
  expect(text(inDialog(el, "[data-keep-question]"))).toContain(money("500.00"));
  await userEvent.click(inDialog(el, "[data-take-off-keep]")!);

  await vi.waitFor(() => expect(inDialog(el, "[data-take-off]")).toBeNull());
  expect(takeOffBookingPayment.mock.calls.map((call) => call.slice(3))).toEqual([
    [undefined],
    [{ expectedKept: "500.00" }],
  ]);
});

it.each([
  "Take off",
  "Keep",
  "Keep cancel",
  "Refund",
  "Cancel",
  "save refused",
  "Pay closed",
  "staff changed",
])("%s when applying an advance asks about allergies", async (mode) => {
  const refund = mode === "Refund";
  const keep = refund || mode.startsWith("Keep");
  const button = `[data-take-off-${refund ? "refund" : "keep"}]`;
  const asked = {
    expectedKept: "200.00",
    ...(refund && { refundDifference: "outside_waitron" as const }),
  };
  const cancel = mode === "Cancel" || mode === "Keep cancel";
  const total = keep ? "800.00" : "1000.00";
  let owed = balanceOf({ total, outstanding: total, bookingPaymentsWaiting: [acme] });
  const takeOffBookingPayment = vi.fn();
  if (keep)
    takeOffBookingPayment.mockRejectedValueOnce({
      code: "advance.exceeds_bill",
      status: 409,
      advances: "1000.00",
      mealTotal: total,
    });
  takeOffBookingPayment.mockRejectedValueOnce({ code: "allergy.unanswered", partyId: "v1" });
  if (keep)
    takeOffBookingPayment.mockRejectedValueOnce({
      code: "authorization.not_permitted",
      status: 403,
    });
  takeOffBookingPayment.mockImplementationOnce(
    async () =>
      (owed = balanceOf({ total, received: total, status: "settled", outstanding: "0.00" })),
  );
  const savePartyAllergy = vi.fn().mockResolvedValue(allergyView("none"));
  if (mode === "save refused") savePartyAllergy.mockRejectedValueOnce({ code: "allergy.invalid" });
  const api = stubApi({
    getTill: vi.fn().mockResolvedValue(readerTill),
    getPartyBills: vi
      .fn()
      .mockResolvedValue([billOf({ total, outstanding: total, bookingPaymentWaiting: true })]),
    getBillBalance: vi.fn(async () => owed),
    takeOffBookingPayment,
    listApprovers: vi.fn().mockResolvedValue([{ personId: "boss", displayName: "Marta" }]),
    previewPartyAllergy: vi
      .fn()
      .mockResolvedValue(allergyView(null, { kind: "lines", orderId: "wo-4", lineNos: [] })),
    savePartyAllergy,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");
  const click = async (key: string) => {
    await userEvent.click(inDialog(el, key)!);
    await flush(el);
  };
  await click("[data-booking-payment]");
  await click("[data-take-off-confirm]");
  const override = { personId: "boss", pin: "1234" };
  if (keep) {
    await click(button);
    await click(button);
  }
  const question = () => el.shadowRoot!.querySelector("till-party-allergy-dialog");
  await expect.poll(question).not.toBeNull();
  const root = question()!.shadowRoot!;
  await expect.poll(() => el.shadowRoot!.activeElement).toBe(question());
  expect(inDialog(el, "till-supervisor-override-dialog")).toBeNull();
  expect(inDialog(el, "[data-take-off]")).not.toBeNull();
  const answer = (key: string) => userEvent.click(root.querySelector<HTMLElement>(key)!);
  const first = keep ? 1 : 0;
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
    await expect.poll(() => inDialog(el, "[data-take-off]")).toBeNull();
    expect(inDialog(el, "[data-booking-payment]")).not.toBeNull();
    expect(inDialog(el, "till-supervisor-override-dialog")).toBeNull();
    expect(takeOffBookingPayment).toHaveBeenCalledTimes(first + 1);
    return;
  }
  await vi.waitFor(() => expect(takeOffBookingPayment).toHaveBeenCalledTimes(first + 2));
  expect(savePartyAllergy.mock.invocationCallOrder[0]).toBeLessThan(
    takeOffBookingPayment.mock.invocationCallOrder[first + 1]!,
  );
  expect(takeOffBookingPayment.mock.calls[first]).toEqual([
    "wo-4",
    expect.any(String),
    acme.saleId,
    keep ? asked : undefined,
  ]);
  expect(takeOffBookingPayment.mock.calls[first + 1]).toEqual(
    takeOffBookingPayment.mock.calls[first],
  );
  if (keep) {
    await vi.waitFor(() => expect(inDialog(el, "till-supervisor-override-dialog")).not.toBeNull());
    inDialog(el, "till-supervisor-override-dialog")!.dispatchEvent(
      new CustomEvent("override-confirm", { detail: override }),
    );
    await vi.waitFor(() => expect(takeOffBookingPayment).toHaveBeenCalledTimes(4));
    expect(takeOffBookingPayment.mock.calls[3]![3]).toEqual({ override, ...asked });
  }
  if (refund) return;
  await expect.poll(() => dialog(el)?.balance?.outstanding).toBe("0.00");
});

it("updates the table when Take off succeeds after Pay closes", async () => {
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
  await userEvent.click(inDialog(el, "[data-take-off-confirm]")!);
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

const orderSays = (el: TillApp) =>
  tableOrder(el).shadowRoot!.querySelector("[data-refund-outcome]");

/** Refund the difference open on a bill of 500.00, `lost` when its first answer never arrives. */
async function openRefundDifference(
  way: string,
  status: "settled" | "open",
  lost: boolean,
  drawer?: string,
  stubs: Parameters<typeof stubApi>[0] = {},
) {
  let owed = balanceOf({ total: "500.00", outstanding: "500.00", bookingPaymentsWaiting: [acme] });
  const nothing = { total: "500.00", received: "500.00", outstanding: "0.00", status };
  let saved: string | undefined;
  const takeOff = async (...[, id, , keep]: Parameters<TillApi["takeOffBookingPayment"]>) => {
    if ((saved ??= id) !== id) throw { code: "working_order.not_open", status: 409 };
    const at = { createdAt: takenOff.createdAt, completedAt: takenOff.createdAt };
    const back = { appliedAmount: "500.00", tipAmount: "0.00", reason: "Overpaid", ...at };
    const ids = { id: "r-1", paymentId: takenOff.id, submissionId: "s-2" };
    const [method, note] = [keep?.refundDifference, keep?.outsideNote];
    const refund = { ...ids, ...back, state: "completed", method, note } as const;
    return (owed = balanceOf({ ...nothing, payments: [{ ...takenOff, refunds: [refund] }] }));
  };
  const takeOffBookingPayment = vi
    .fn(takeOff)
    .mockRejectedValueOnce({ code: "bill.overpaid", status: 409 });
  if (lost)
    takeOffBookingPayment.mockImplementationOnce(async (...sent) => {
      await takeOff(...sent);
      throw new TypeError("Failed to fetch");
    });
  const printReceipt = vi.fn().mockResolvedValue(undefined);
  const api = stubApi({
    printReceipt,
    getTill: vi.fn().mockResolvedValue(readerTill),
    getPartyBills: vi.fn().mockResolvedValue([billOf({ bookingPaymentWaiting: true })]),
    getBillBalance: vi.fn(async () => owed),
    takeOffBookingPayment,
    refundDrawers: async () => (drawer ? [{ id: drawer, name: "Bar" }] : null),
    ...stubs,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "rest");
  const choose = async (next: string) => {
    await vi.waitFor(() => expect(inDialog(el, `[data-${next}]`)).not.toBeNull());
    await userEvent.click(inDialog(el, `[data-${next}]`)!);
    await flush(el);
  };
  for (const next of ["booking-payment", "take-off-confirm", "take-off-refund", `way="${way}"`])
    await choose(next);
  if (drawer) {
    await vi.waitFor(() => expect(inDialog(el, "[name=drawer]")).not.toBeNull());
    emit(inDialog(el, "[name=drawer]")!, "wt-change", { value: drawer });
  }
  const ids = () => takeOffBookingPayment.mock.calls.slice(1).map((call: unknown[]) => call[1]);
  return { el, choose, press: () => choose("take-off-refund"), printReceipt, ids };
}

it("sends a new request when Outside Waitron is pressed after cash was refused", async () => {
  const { el, choose, ids } = await openRefundDifference("cash", "open", false);
  vi.mocked(el.api.takeOffBookingPayment).mockRejectedValueOnce({ code: "drawer.no_printer" });
  for (const next of ["take-off-refund", 'way="outside_waitron"', "take-off-refund"])
    await choose(next);
  await vi.waitFor(() => expect(new Set(ids()).size).toBe(2));
});

it("sends a new request when the note changes after a refusal", async () => {
  const { el, press, ids } = await openRefundDifference("outside_waitron", "open", false);
  vi.mocked(el.api.takeOffBookingPayment).mockRejectedValueOnce({ code: "clock.unconfirmed" });
  await press();
  emit(inDialog(el, "[name=outside-note]")!, "wt-change", { value: "TX1" });
  await press();
  await vi.waitFor(() => expect(new Set(ids()).size).toBe(2));
});

it("greys Cash in Refund the difference on a till with no drawer", async () => {
  const { el } = await openRefundDifference("outside_waitron", "open", false, undefined, {
    getDeviceEquipment: vi.fn().mockResolvedValue({ roles: [], drawerPrinterId: null }),
  });
  expect(inDialog(el, '[data-way="cash"]')).toHaveProperty("disabled", true);
});

it.each([
  ["cash", "settled", false, undefined, "Refunded in cash"],
  ["outside_waitron", "open", true, undefined, "Refunded outside Waitron"],
  ["cash", "settled", true, undefined, "Refunded in cash"],
  ["cash", "settled", true, "bar", "Refunded in cash"],
] as const)(
  "Refund the difference by %s with the bill then %s, its first answer lost %s, from the drawer %s, closes Pay, says so in View payments alone and prints a closed bill's receipt",
  async (way, status, lost, drawer, message) => {
    localStorage.clear();
    const opened = await openRefundDifference(way, status, lost, drawer);
    const { el, press, printReceipt, ids } = opened;
    const outside = way === "outside_waitron";
    if (outside) emit(inDialog(el, "[name=outside-note]")!, "wt-change", { value: "TX1" });
    await press();
    if (lost) {
      await vi.waitFor(() =>
        expect(text(inDialog(el, "[data-take-off-refusal]"))).toBe(
          "The refund got no answer, so it may have succeeded.",
        ),
      );
      if (outside) expect(inDialog(el, "[name=outside-note]")).toHaveProperty("disabled", true);
      await press();
      expect(ids()[1]).toBe(ids()[0]);
    }

    await vi.waitFor(() => expect(tableOrder(el).billBalance?.outstanding).toBe("0.00"));
    await flush(el);
    expect(orderSays(el)).toBeNull();
    expect(readRefundDrawer([{ id: "bar", name: "Bar" }])).toBe(drawer ?? null);
    expect(el.shadowRoot!.querySelector("[data-nfc-notice]")).toHaveProperty("open", false);
    expect(el.shadowRoot!.querySelector("till-bill-pay-dialog")).toBeNull();
    expect(printReceipt).toHaveBeenCalledTimes(status === "settled" ? 1 : 0);
    tableOrder(el).shadowRoot!.querySelector<HTMLElement>("[data-view-payments]")!.click();
    const rows = () => [...(dialog(el)?.shadowRoot!.querySelectorAll("[data-history]") ?? [])];
    await vi.waitFor(() =>
      expect(rows()).toContainEqual(
        expect.objectContaining({ label: message, value: `−${money("500.00")}` }),
      ),
    );
    const refunded = rows().at(-1) as HTMLElementTagNameMap["wt-menu-row"];
    expect(refunded.description.includes("Note: TX1\n")).toBe(outside);
    expect(orderSays(el)).toBeNull();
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
