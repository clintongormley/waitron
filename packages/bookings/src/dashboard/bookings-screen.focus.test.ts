import { page } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { bookingRows, cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { Booking, BookingApi, BookingPayment, CloseAnswer } from "./client.js";
import type { BookingsScreen } from "./bookings-screen.js";
import "./bookings-screen.js";

const S4: BookingPayment = {
  saleId: "sale-s4",
  documentSaleId: "sale-s4",
  invoiceNumber: "S/4",
  issuedOn: "2026-12-07",
  total: "40.00",
  kind: "ticket",
  waiting: true,
  left: "40.00",
  outcome: null,
  correctiveGoes: "none",
  place: "outside_waitron" as const,
  usedOn: null,
};

const ANA: Booking = {
  id: "bk-ana",
  bookingDate: "2026-12-14",
  bookingTime: "21:00:00",
  partySize: 4,
  contactName: "Ana Lopez",
  contactPhone: null,
  notes: null,
  tables: [],
  tabId: null,
  status: "booked",
  payments: [S4],
};

const ANSWER: CloseAnswer = {
  correctives: [{ saleId: "sale-s4", invoiceNumber: "R/7", emailed: false }],
};
const REFUNDED: BookingPayment = {
  ...S4,
  waiting: false,
  left: null,
  outcome: {
    kind: "given_back",
    on: "2026-12-14",
    place: { name: "Bar", opening: "done" as const },
  },
};
const KEPT: BookingPayment = { ...REFUNDED, outcome: { kind: "kept", on: "2026-12-14" } };

let locale: string;
beforeEach(async () => {
  await page.viewport(1280, 900);
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});

async function flush(el: BookingsScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

function api(after: Booking, overrides: Partial<BookingApi> = {}): BookingApi {
  return {
    readPaymentDelivery: async () => ({ drawers: [] }),
    listRequests: async () => [],
    listPauses: async () => [],
    listTables: vi.fn().mockResolvedValue([]),
    listBookings: vi.fn().mockResolvedValueOnce([ANA]).mockResolvedValue([after]),
    refundBookingPayment: vi.fn().mockResolvedValue(ANSWER),
    markNoShow: vi.fn().mockResolvedValue(ANSWER),
    cancelBooking: vi.fn().mockResolvedValue(ANSWER),
    ...overrides,
  } as unknown as BookingApi;
}

const modal = (el: BookingsScreen) =>
  el
    .shadowRoot!.querySelector("dashboard-booking-payment-actions")!
    .shadowRoot!.querySelector("wt-modal")!;

/** Opens the dialog from the keyboard's point of view: the row's button holds focus first. */
async function openFrom(el: BookingsScreen, testId: string): Promise<void> {
  const opener = bookingRows(el).querySelector<HTMLElement>(`[data-test="${testId}"]`)!;
  opener.closest("wt-row-actions")!.shadowRoot!.querySelector("button")!.click();
  await flush(el);
  opener.focus();
  expect(composedContains(opener, deepActiveElement())).toBe(true);
  opener.click();
  await flush(el);
}

async function press(el: BookingsScreen, name: string): Promise<void> {
  [...modal(el).querySelectorAll<HTMLElement>("wt-button")]
    .find((b) => b.textContent!.trim() === name)!
    .click();
  await flush(el);
}

/** After the list is read again and the opener has gone, focus is still on the screen. */
async function expectFocusKept(el: BookingsScreen, opener: string): Promise<void> {
  await vi.waitFor(() => expect(modal(el).open).toBe(false));
  await vi.waitFor(() =>
    expect(bookingRows(el).querySelector(`[data-test="${opener}"]`)).toBeNull(),
  );
  await flush(el);
  await flush(el);
  const focused = deepActiveElement();
  expect(focused).not.toBe(document.body);
  expect(focused?.isConnected).toBe(true);
  expect(composedContains(el, focused)).toBe(true);
  expect(composedContains(modal(el), focused)).toBe(false);
}

describe("keyboard focus on a wide screen once the row's button has gone", () => {
  it("stays on the screen after a refund", async () => {
    const el = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: api({ ...ANA, payments: [REFUNDED] }),
    }).then(async ({ el }) => (await flush(el), el));
    await openFrom(el, "refund-payment-sale-s4");
    await press(el, "Record €40.00 refunded");
    await expectFocusKept(el, "refund-payment-sale-s4");
  });

  it("stays on the screen after a refund answered 'already used'", async () => {
    const el = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: api(
        {
          ...ANA,
          status: "completed",
          payments: [{ ...S4, waiting: false, left: null, usedOn: { table: "T2" } }],
        },
        { refundBookingPayment: vi.fn().mockRejectedValue({ code: "advance.not_waiting" }) },
      ),
    }).then(async ({ el }) => (await flush(el), el));
    await openFrom(el, "refund-payment-sale-s4");
    await press(el, "Record €40.00 refunded");
    await expectFocusKept(el, "refund-payment-sale-s4");
  });

  it("stays on the screen after a refund whose payment the reread shows no longer waits", async () => {
    const el = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: api(
        { ...ANA, payments: [REFUNDED] },
        {
          refundBookingPayment: vi.fn().mockRejectedValue({ code: "booking.payments_changed" }),
        },
      ),
    }).then(async ({ el }) => (await flush(el), el));
    await openFrom(el, "refund-payment-sale-s4");
    await press(el, "Record €40.00 refunded");
    await expectFocusKept(el, "refund-payment-sale-s4");
  });

  it.each([
    ["no-show-bk-ana", { ...ANA, status: "no_show" as const, payments: [KEPT] }],
    ["cancel-bk-ana", { ...ANA, status: "cancelled" as const, payments: [KEPT] }],
  ])("stays on the screen after %s keeps the advance payment", async (opener, after) => {
    const el = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: api(after),
    }).then(async ({ el }) => (await flush(el), el));
    await openFrom(el, opener);
    await press(el, "Keep €40.00");
    await expectFocusKept(el, opener);
  });
});
