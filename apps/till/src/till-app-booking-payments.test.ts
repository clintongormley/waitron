import { openPartyMenu } from "./screens/till-table-order-screen.bill-switcher.test-helpers.js";
import { page } from "vitest/browser";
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
  emit,
  lock,
  shell,
  dialog,
  billOf,
  flush,
  floor,
  heldTable,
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

it("a waiting booking payment stays off both orders until staff assign it", async () => {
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
  await expect.poll(() => tableOrder(el).billBalance?.outstanding).toBe("1400.00");
  await flush(el);
  expect(notice(el)).toBeNull();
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

async function openBookings(el: TillApp) {
  const order = tableOrder(el);
  await openPartyMenu(order);
  await userEvent.click(order.shadowRoot!.querySelector<HTMLElement>('[data-action="booking"]')!);
}

async function pick(el: TillApp, label = "Acme SL") {
  await openBookings(el);
  await userEvent.click(page.getByText(label, { exact: true }), { timeout: 2000 });
}

const getSeatBooking = vi.fn(async () => ({
  choices: [
    {
      id: "booking",
      time: "20:00",
      name: "Acme SL",
      partySize: 40,
      paid: "1000.00",
      tableIds: ["t9", "t10"],
      phone: null,
      tableLabel: "9",
      note: null,
    },
  ],
}));

it("omits Booking in the order menu when two bookings are seated together", async () => {
  const api = stubApi({ getTablesState: async () => [heldTable({ multipleBookings: true })] });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  const order = tableOrder(el);
  await openPartyMenu(order);
  expect(order.shadowRoot!.querySelector('[data-action="booking"]')).toBeNull();
});

it("keeps the booking list header clear while loading and after failure", async () => {
  const pending = deferred<never>();
  const api = stubApi({ getSeatBooking: () => pending.promise });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openBookings(el);
  const panel = el.shadowRoot!.querySelector('wt-dialog[aria-label="Which booking?"]')!;
  const search = panel.querySelector(".booking-search")!;
  const original = [innerWidth, innerHeight] as const;
  const belowSearch = async () => {
    for (const width of [390, 1280]) {
      await page.viewport(width, 844);
      const input = search.querySelector("wt-input")!.getBoundingClientRect();
      const notice = search.nextElementSibling!.getBoundingClientRect();
      expect.soft(notice.top).toBeGreaterThanOrEqual(search.getBoundingClientRect().bottom - 1);
      expect.soft(notice.left).toBeCloseTo(input.left);
      expect.soft(notice.right).toBeCloseTo(input.right);
    }
  };
  try {
    await belowSearch();
    pending.reject(new Error("offline"));
    await expect.element(page.getByText("The bookings could not be loaded.")).toBeVisible();
    await belowSearch();
  } finally {
    await page.viewport(...original);
  }
});

it("shows the booking name beside Booking on the order", async () => {
  const api = stubApi({
    getTablesState: async () => [heldTable({ name: "Ana", bookingName: "Mia" })],
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  const order = tableOrder(el);
  await openPartyMenu(order);
  expect(order.shadowRoot!.querySelector('[data-action="booking"] wt-menu-row')).toHaveProperty(
    "value",
    "Mia",
  );
});

it("taking a booking from the table leaves only the remaining €400 to charge in Pay", async () => {
  let table = heldTable();
  let owed = balanceOf({ total: "1400.00", outstanding: "1400.00" });
  const assignBookingPayments = vi.fn(async () => {
    table = heldTable({ name: "Acme SL", revision: 4 });
    owed = balanceOf({
      total: "1400.00",
      received: "1000.00",
      outstanding: "400.00",
      payments: [takenOff],
    });
    return { workingOrderId: "wo-4" };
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
    getTablesState: async () => [table],
    getBillBalance: vi.fn(async () => owed),
    getSeatBooking,
    assignBookingPayments,
    previewBillPayment,
    takeBillPayment,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  expect(tableOrder(el).party?.name).toBeNull();
  await pick(el);
  await expect.poll(() => tableOrder(el).billBalance?.outstanding).toBe("400.00");
  expect(tableOrder(el).party).toMatchObject({ name: "Acme SL", revision: 4 });
  expect(assignBookingPayments).toHaveBeenCalledExactlyOnceWith(
    { id: "booking" },
    expect.objectContaining({
      workingOrderId: "wo-4",
      previousBookingId: null,
      fromTableIds: ["t9", "t10"],
      paid: "1000.00",
    }),
    expect.any(String),
  );
  await openDialog(el, "rest");
  await vi.waitFor(() =>
    expect(text(inDialog(el, "[data-quiet-pay-card]"))).toBe(`Charge ${money("400.00")}`),
  );
  expect(inDialog(el, "[data-booking-payments]")).toBeNull();
  await takeBillPaymentFromDialog(el);
  await press(el, "[data-demo-reader-captured]");
  await vi.waitFor(() => expect(takeBillPayment).toHaveBeenCalled());
  expect(takeBillPayment.mock.calls[0]?.[1]).toMatchObject({ applied: "400.00" });
});

it.each(["working_order.out_of_date", "booking.payments_changed", "party.out_of_date"])(
  "reloads both the booking choices and the bill after %s",
  async (code) => {
    let revision = 0;
    const next = deferred<{ workingOrderId: string }>();
    const assignBookingPayments = vi
      .fn()
      .mockImplementationOnce(async () => {
        revision = 7;
        throw { code };
      })
      .mockReturnValue(next.promise);
    const api = stubApi({
      getTablesState: async () => [heldTable({ revision: 3 + revision })],
      getPartyBills: async () => [billOf({ revision })],
      getSeatBooking: async () => {
        const [choice] = (await getSeatBooking()).choices;
        return { choices: [{ ...choice, name: revision ? "New guest" : "Acme SL" }] };
      },
      assignBookingPayments,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    await pick(el);
    const line = page.getByText("This booking can no longer be changed.");
    if (code === "booking.payments_changed") await expect.element(line).toBeVisible();
    await userEvent.click(page.getByText("New guest", { exact: true }), { timeout: 2000 });
    await vi.waitFor(() =>
      expect(assignBookingPayments).toHaveBeenLastCalledWith(
        { id: "booking" },
        expect.objectContaining({ revision: 7, expectedPartyRevision: 10 }),
        expect.any(String),
      ),
    );
    if (code === "booking.payments_changed") await expect.element(line).not.toBeInTheDocument();
    next.resolve({ workingOrderId: "wo-4" });
  },
);

it("chooses the first open bill from Tables even when the first bill was printed to pay", async () => {
  const assignBookingPayments = vi.fn().mockResolvedValue({ workingOrderId: "next" });
  const api = stubApi({
    getTill: async () => ({ ...till, capabilities: [...till.capabilities, "take-orders"] }),
    getTablesState: async () => [heldTable({ billCount: 3 })],
    getPartyBills: async () => [
      billOf({ status: "placed" }),
      billOf({ workingOrderId: "next", billNumber: 2 }),
      billOf({ workingOrderId: "last", billNumber: 3 }),
    ],
    getSeatBooking,
    assignBookingPayments,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await flush(el);
  emit(lock(el), "logged-in", {
    personId: "p1",
    displayName: "Ana",
    permissions: ["payment.take"],
  });
  await flush(el);
  emit(shell(el), "screen-select", { screen: "floor" });
  await flush(el);
  emit(floor(el), "open-table", {
    tableId: "t4",
    seated: true,
    floorAction: { kind: "booking", partyId: "v1" },
  });
  await userEvent.click(page.getByText("Acme SL", { exact: true }), { timeout: 2000 });
  await vi.waitFor(() =>
    expect(assignBookingPayments).toHaveBeenCalledWith(
      { id: "booking" },
      expect.objectContaining({ workingOrderId: "next" }),
      expect.any(String),
    ),
  );
});

it.each(["refund", "tip", "another booking"])(
  "explains a refused No booking for %s",
  async (reason) => {
    const payment = { ...takenOff, keptTip: reason === "refund" ? undefined : "2.00" };
    const api = stubApi({
      getSeatBooking: async () => ({ choices: [] }),
      getBooking: async () => ({
        booking: {
          id: "old",
          contactName: "Alice",
          partySize: 2,
          bookingTime: "19:30:00",
          tables: [{ id: "t4", name: "4" }],
          payments: [
            {
              saleId: reason === "another booking" ? "other" : acme.saleId,
              total: "1000.00",
              usedOn: {
                table: "4",
                countsOnOpenBill: true,
                ...(reason === "refund" && { refundedOutside: "2.00" }),
              },
            },
          ],
        },
      }),
      getBillBalance: async () => balanceOf({ payments: [payment] }),
      getPartyBills: async () => [billOf({ seatedBookingId: "old", hasPayments: true })],
      assignBookingPayments: vi.fn().mockRejectedValue({ code: "booking.payments_changed" }),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el);
    await openBookings(el);
    await expect
      .element(
        page.getByText(
          `Alice and their ${money("1000.00")} return to today’s bookings, with no table.`,
        ),
        { timeout: 1500 },
      )
      .toBeVisible();
    expect(el.shadowRoot!.querySelector("wt-answer-row[current]")).toHaveProperty(
      "amount",
      `${money("1000.00")} paid`,
    );
    await userEvent.click(page.getByText("No booking", { exact: true }));
    const message =
      reason === "another booking"
        ? "This booking can no longer be changed."
        : `Part of Alice’s ${money("1000.00")} was refunded or kept as tip.`;
    await expect.element(page.getByText(message), { timeout: 1500 }).toBeVisible();
    await page.getByRole("searchbox").fill("Alice");
    await expect.element(page.getByText(message)).not.toBeInTheDocument();
  },
);

it("ticks the seated booking in time order and closes without changing it when pressed", async () => {
  const assignBookingPayments = vi.fn();
  const api = stubApi({
    getSeatBooking,
    getBooking: async () => ({
      booking: {
        id: "old",
        contactName: "Mia",
        bookingTime: "19:30:00",
        partySize: 2,
        tables: [{ id: "t4", name: "4" }],
        payments: [],
        move: { fromOrderId: "wo-4", fromRevision: 1, payments: [{ saleId: "s", left: "10.00" }] },
      },
    }),
    getPartyBills: async () => [billOf({ seatedBookingId: "old" })],
    assignBookingPayments,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openBookings(el);
  const rows = () => [
    ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-answer-row"]>(
      ".booking-rows wt-answer-row",
    ),
  ];
  await expect.poll(() => rows().map((row) => row.label)).toEqual(["No booking", "Mia", "Acme SL"]);
  const [, mia, other] = rows();
  expect(mia!.description).toBe("19:30 · 2\u00a0guests · 4");
  expect(mia!.current).toBe(true);
  expect(other!.current).toBe(false);
  expect(mia!.amount).toBe(`${money("10.00")} paid`);
  await userEvent.click(mia!);
  await expect.poll(() => rows()).toHaveLength(0);
  expect(assignBookingPayments).not.toHaveBeenCalled();
});

it.each(["No booking", "Acme SL"])("only %s can retry its lost reply", async (label) => {
  const assignBookingPayments = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValue({ workingOrderId: "wo-4" });
  const api = stubApi({
    getSeatBooking,
    getBooking: async () => ({
      booking: {
        id: "old",
        contactName: "Mia",
        bookingTime: "19:30:00",
        partySize: 2,
        tables: [{ id: "t4", name: "4" }],
        payments: [],
      },
    }),
    getPartyBills: async () => [billOf({ seatedBookingId: "old" })],
    assignBookingPayments,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await pick(el, label);
  await expect.element(page.getByText("The box did not answer.")).toBeVisible();
  const rows = [
    ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-answer-row"]>(
      ".booking-rows wt-answer-row",
    ),
  ];
  expect(rows.filter((row) => !row.disabled).map((row) => row.label)).toEqual([label]);
  await userEvent.click(page.getByText(label, { exact: true }));
  await vi.waitFor(() =>
    expect(assignBookingPayments.mock.calls[1]).toEqual(assignBookingPayments.mock.calls[0]),
  );
});

it("returns the seated booking to the list from No booking even with no other choices", async () => {
  const assignBookingPayments = vi.fn(async () => ({ workingOrderId: "wo-4" }));
  const api = stubApi({
    getSeatBooking: async () => ({ choices: [] }),
    getBooking: async () => ({
      booking: {
        id: "old",
        contactName: "Alice",
        bookingTime: "19:30:00",
        partySize: 2,
        tables: [{ id: "t4", name: "4" }],
        payments: [],
      },
    }),
    getPartyBills: async () => [billOf({ seatedBookingId: "old" })],
    assignBookingPayments,
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await pick(el, "No booking");
  await vi.waitFor(() =>
    expect(assignBookingPayments).toHaveBeenCalledExactlyOnceWith(
      { id: "old" },
      expect.objectContaining({ previousBookingId: "old", fromTableIds: ["t4"], clear: true }),
      expect.any(String),
    ),
  );
});

it.each(["Exact", "Lost", "Overpaid", "Cancel", "save refused", "staff changed"])(
  "%s when applying an advance asks about allergies",
  async (mode) => {
    const cancel = mode === "Cancel";
    const overpaid = mode === "Overpaid";
    const total = overpaid ? "800.00" : "1000.00";
    let owed = balanceOf({ total, outstanding: total, bookingPaymentsWaiting: [acme] });
    const assignBookingPayments = vi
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
        return { workingOrderId: "wo-4" };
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
      getSeatBooking,
      assignBookingPayments,
      previewPartyAllergy: vi
        .fn()
        .mockResolvedValue(allergyView(null, { kind: "lines", orderId: "wo-4", lineNos: [] })),
      savePartyAllergy,
    });
    const { el } = await mountWidget<TillApp>("till-app", { api });
    await openTable(el, ["payment.take", "sale.refund"]);
    await pick(el);
    const question = () => el.shadowRoot!.querySelector("till-party-allergy-dialog");
    await expect.poll(question).not.toBeNull();
    const root = question()!.shadowRoot!;
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(question());
    expect(el.shadowRoot!.querySelector("till-supervisor-override-dialog")).toBeNull();
    const answer = (key: string) => userEvent.click(root.querySelector<HTMLElement>(key)!);
    if (mode === "staff changed") {
      emit(shell(el), "logout");
      await expect.poll(() => lock(el)).not.toBeNull();
      emit(lock(el), "logged-in", { personId: "p2", displayName: "Ben", permissions: [] });
      await flush(el);
      expect(lock(el)).toBeNull();

      await expect.poll(question).toBeNull();
      expect(assignBookingPayments).toHaveBeenCalledOnce();
      return;
    }
    if (!cancel) await answer("[data-none]");
    if (mode === "save refused") await expect.poll(() => question()?.refusal).toBeTruthy();
    if (cancel || mode === "save refused") {
      await answer("[data-cancel]");
      expect(page.getByText("Acme SL", { exact: true }).query()).not.toBeNull();
      expect(el.shadowRoot!.querySelector("till-supervisor-override-dialog")).toBeNull();
      expect(assignBookingPayments).toHaveBeenCalledTimes(1);
      return;
    }
    await vi.waitFor(() => expect(assignBookingPayments).toHaveBeenCalledTimes(2));
    expect(savePartyAllergy.mock.invocationCallOrder[0]).toBeLessThan(
      assignBookingPayments.mock.invocationCallOrder[1]!,
    );
    expect(assignBookingPayments.mock.calls[0]).toEqual([
      { id: "booking" },
      expect.objectContaining({ workingOrderId: "wo-4" }),
      expect.any(String),
    ]);
    expect(assignBookingPayments.mock.calls[1]).toEqual(assignBookingPayments.mock.calls[0]);
    if (mode === "Lost") {
      await expect
        .element(page.getByText("The box did not answer."), { timeout: 2000 })
        .toBeVisible();
      assignBookingPayments.mockResolvedValueOnce({ workingOrderId: "wo-4" });
      await userEvent.click(page.getByText("Acme SL", { exact: true }));
      await vi.waitFor(() =>
        expect(assignBookingPayments.mock.calls[2]).toEqual(assignBookingPayments.mock.calls[0]),
      );
    }
    await expect.poll(() => page.getByText("Acme SL", { exact: true }).query()).toBeNull();
    expect(tableOrder(el).billBalance?.outstanding).toBe(overpaid ? "-200.00" : "0.00");
    expect(tableOrder(el).billBalance?.status).toBe("open");
    expect(owed.received).toBe("1000.00");
    const action = overpaid ? "[data-give-back]" : "[data-foot=close-print]";
    await expect.poll(() => tableOrder(el).shadowRoot!.querySelector(action)).not.toBeNull();
  },
);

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
