import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { WtBanner } from "@waitron/ui/src/components/wt-banner.js";
import type { WtFormActions } from "@waitron/ui/src/components/wt-form-actions.js";
import {
  currentLocale,
  registerCodeMessages,
  setLocale,
  type DashboardPermissionContinuation,
} from "@waitron/dashboard-kit";
import { formatMoney } from "@waitron/shared";
import { BOOKINGS_STRINGS } from "./strings.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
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
  purpose: "deposit",
  outcome: null,
  correctiveGoes: "none",
  usedOn: null,
};

const F3: BookingPayment = {
  ...S4,
  saleId: "sale-f3",
  documentSaleId: "sale-f3",
  invoiceNumber: "F/3",
  total: "1000.00",
  left: "1000.00",
  kind: "full",
  purpose: "advance",
};

const ANA: Booking = {
  id: "bk-ana",
  bookingDate: "2026-12-14",
  bookingTime: "21:00:00",
  partySize: 4,
  contactName: "Ana Lopez",
  contactPhone: null,
  notes: null,
  tableId: null,
  tableLabel: null,
  tableName: null,
  tabId: null,
  status: "booked",
  createdBy: "p1",
  createdAt: "2026-12-01T10:00:00.000Z",
  payments: [S4],
};

const NOTHING_EMAILED: CloseAnswer = {
  correctives: [{ saleId: "sale-s4", invoiceNumber: "R/7", emailed: false }],
};
const REFUNDED_S4: BookingPayment = {
  ...S4,
  waiting: false,
  left: null,
  outcome: { kind: "given_back", on: "2026-12-14" },
};

function stubApi(bookings: Booking[], overrides: Partial<BookingApi> = {}): BookingApi {
  return {
    listTables: vi.fn().mockResolvedValue([]),
    listBookings: vi.fn().mockResolvedValue(bookings),
    giveBackBookingPayment: vi.fn().mockResolvedValue(NOTHING_EMAILED),
    ...overrides,
  } as unknown as BookingApi;
}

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

async function mount(
  api: BookingApi,
  permissionContinuation?: DashboardPermissionContinuation,
): Promise<BookingsScreen> {
  const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
    api,
    permissionContinuation,
  });
  await flush(el);
  return el;
}

const openDialog = (el: BookingsScreen) => {
  const found = el
    .shadowRoot!.querySelector("dashboard-booking-payment-actions")
    ?.shadowRoot!.querySelector("wt-modal");
  return found?.open ? found : null;
};

type Button = HTMLElement & { variant: string; loading: boolean; disabled: boolean };
const buttons = (el: BookingsScreen) => [...openDialog(el)!.querySelectorAll<Button>("wt-button")];
const names = (el: BookingsScreen) => buttons(el).map((b) => b.textContent!.trim());
const text = (el: BookingsScreen) => openDialog(el)!.textContent!.replace(/\s+/g, " ").trim();
const refusalLine = async (el: BookingsScreen) =>
  (
    await formMessageOf(openDialog(el)!.querySelector<WtFormActions>("wt-form-actions")!)
  )?.textContent?.trim();
const listRefusal = (el: BookingsScreen) =>
  el.shadowRoot!.querySelector<WtBanner>('wt-banner[variant="floating-dismissible"]');

async function press(el: BookingsScreen, name: string): Promise<void> {
  buttons(el)
    .find((b) => b.textContent!.trim() === name)!
    .click();
  await flush(el);
  await flush(el);
}

async function openRefund(el: BookingsScreen, saleId = "sale-s4"): Promise<void> {
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test="refund-payment-${saleId}"]`)!.click();
  await flush(el);
}

/** The wide row's payment buttons for `saleId`, in order. */
const rowButtons = (el: BookingsScreen, saleId: string) =>
  [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>(
      `[data-test="refund-payment-${saleId}"], [data-test="email-payment-${saleId}"]`,
    ),
  ].map((b) => b.textContent!.trim());

describe("Refund… on a booking's payment", () => {
  it.each(["booked", "seated", "completed"] as const)(
    "shows before Email on a waiting payment of a %s booking",
    async (status) => {
      const el = await mount(stubApi([{ ...ANA, status }]));
      expect(rowButtons(el, "sale-s4")).toEqual(["Refund…", "Email"]);
    },
  );

  it("sits beside Email at the row's right, 8 px apart", async () => {
    const el = await mount(stubApi([ANA]));
    const box = (test: string) =>
      el.shadowRoot!.querySelector(`[data-test="${test}"]`)!.getBoundingClientRect();
    const refund = box("refund-payment-sale-s4");
    const email = box("email-payment-sale-s4");
    const row = el.shadowRoot!.querySelector(".payment")!.getBoundingClientRect();
    expect(email.left - refund.right).toBeCloseTo(8, 0);
    expect(email.right).toBeCloseTo(row.right, 0);
    expect(refund.top).toBeCloseTo(email.top, 0);
  });

  it.each([
    ["kept", { ...S4, waiting: false, left: null, outcome: { kind: "kept", on: "2026-12-14" } }],
    ["refunded", REFUNDED_S4],
    ["used", { ...S4, waiting: false, left: null, usedOn: { table: "T2" } }],
  ] as const)("does not show on a %s payment", async (_, payment) => {
    const el = await mount(stubApi([{ ...ANA, status: "completed", payments: [payment] }]));
    expect(rowButtons(el, "sale-s4")).toEqual(["Email"]);
  });

  it("the phone's ⋮ lists 'Refund €40.00 deposit…' above that payment's Email item, and it opens the dialog", async () => {
    const el = await mount(stubApi([{ ...ANA, status: "seated", payments: [S4, F3] }]));
    await page.viewport(390, 900);
    await page.getByRole("button", { name: "Booking actions: Ana Lopez" }).click();
    const items = [
      ...el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!.querySelectorAll("wt-button"),
    ].filter((b) => /^(Refund|Email)/.test(b.textContent!.trim()));
    expect(items[0]!.getAttribute("icon")).toBe("menu-undo");
    expect(items.map((b) => b.textContent!.trim())).toEqual([
      "Refund €40.00 deposit…",
      "Email Receipt S/4…",
      "Refund €1,000.00 advance payment…",
      "Email Full invoice F/3…",
    ]);
    const item = page.getByRole("button", { name: "Refund €40.00 deposit…" });
    await expect.element(item).toBeVisible();
    await userEvent.click(item);
    await flush(el);
    expect(openDialog(el)?.heading).toBe("Refund deposit");
  });
});

describe("the refund dialog", () => {
  it("names the deposit, says what goes back to whom, the quiet line, and has Back at the left and one teal Cash refund at the right", async () => {
    const el = await mount(stubApi([{ ...ANA, payments: [{ ...S4, correctiveGoes: "email" }] }]));
    await openRefund(el);
    const dialog = openDialog(el)!;
    expect(dialog.heading).toBe("Refund deposit");
    expect(dialog.getAttribute("size")).toBe("compact");
    expect(text(el)).toContain("€40.00 goes back to Ana Lopez.");
    expect(text(el)).toContain("The corrected receipt will be emailed to the customer.");
    expect(text(el)).not.toContain("Find a bill");
    expect(names(el)).toEqual(["Back", "Cash refund €40.00"]);
    const [back, cash] = buttons(el);
    expect(back!.getAttribute("slot")).toBe("cancel");
    expect(cash!.variant).toBe("primary");
    expect(cash!.getBoundingClientRect().left).toBeGreaterThan(back!.getBoundingClientRect().right);
  });

  it("names an advance payment by its kind, with the printer its corrected invoice prints on", async () => {
    const el = await mount(
      stubApi([
        { ...ANA, payments: [S4, { ...F3, correctiveGoes: { kind: "print", printer: "Office" } }] },
      ]),
    );
    await openRefund(el, "sale-f3");
    expect(openDialog(el)!.heading).toBe("Refund advance payment");
    expect(text(el)).toContain("€1,000.00 goes back to Ana Lopez.");
    expect(text(el)).toContain("The corrected invoice prints on Office.");
    expect(text(el)).not.toContain("€40.00");
  });

  it("is in the venue's language", async () => {
    setLocale("es");
    const el = await mount(stubApi([ANA]));
    await openRefund(el);
    const words = BOOKINGS_STRINGS.es;
    expect(openDialog(el)!.heading).toBe(words["payment.refund_heading_deposit"]);
    const amount = formatMoney("40.00", "es");
    expect(openDialog(el)!.querySelector("p")!.textContent!.trim()).toBe(
      words["payment.refund_goes_back"].replace("{left}", amount).replace("{name}", "Ana Lopez"),
    );
    expect(names(el)).toEqual([
      words["action.back"],
      words["payment.cash_refund"].replace("{amount}", amount),
    ]);
  });

  it("Cash refund sends what is left and the document number, then the row reads 'Refunded in cash'", async () => {
    const api = stubApi([ANA]);
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([ANA])
      .mockResolvedValue([{ ...ANA, payments: [REFUNDED_S4] }]);
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Cash refund €40.00");
    expect(api.giveBackBookingPayment).toHaveBeenCalledExactlyOnceWith("bk-ana", "sale-s4", {
      amount: "40.00",
      invoiceNumber: "S/4",
    });
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector('[data-test="payment-state"]')?.textContent).toBe(
        "Refunded in cash · 14 Dec 2026",
      ),
    );
    expect(rowButtons(el, "sale-s4")).toEqual(["Email"]);
  });

  it("gives back only what is left of a partly corrected payment: €25.00 left, the button says €25.00", async () => {
    const api = stubApi([{ ...ANA, payments: [{ ...S4, left: "25.00" }] }]);
    const el = await mount(api);
    await openRefund(el);
    expect(text(el)).toContain("€25.00 goes back to Ana Lopez.");
    expect(names(el)).toEqual(["Back", "Cash refund €25.00"]);
    await press(el, "Cash refund €25.00");
    expect(api.giveBackBookingPayment).toHaveBeenCalledWith("bk-ana", "sale-s4", {
      amount: "25.00",
      invoiceNumber: "S/4",
    });
  });

  it("Back sends nothing", async () => {
    const api = stubApi([ANA]);
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Back");
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    expect(api.giveBackBookingPayment).not.toHaveBeenCalled();
  });

  it("shows Cash refund as sending and holds Back while it is sent", async () => {
    const api = stubApi([ANA], {
      giveBackBookingPayment: vi.fn().mockReturnValue(new Promise<CloseAnswer>(() => {})),
    });
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Cash refund €40.00");
    const [back, cash] = buttons(el);
    expect(cash!.loading).toBe(true);
    expect(back!.disabled).toBe(true);
    await press(el, "Cash refund €40.00");
    expect(api.giveBackBookingPayment).toHaveBeenCalledOnce();
  });
});

describe("a refund refused", () => {
  it("advance.not_waiting closes the dialog, shows the floating red box and reads the list again", async () => {
    const api = stubApi([ANA], {
      giveBackBookingPayment: vi.fn().mockRejectedValue({ code: "advance.not_waiting" }),
    });
    const el = await mount(api);
    expect(api.listBookings).toHaveBeenCalledOnce();
    await openRefund(el);
    await press(el, "Cash refund €40.00");
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(listRefusal(el)?.message).toBe("This payment has already been used, kept or refunded.");
  });

  const changed = { code: "booking.payments_changed" };

  it("booking.payments_changed keeps it open with the refused line and the payment's new amount, and the next press sends that", async () => {
    const S5: BookingPayment = {
      ...S4,
      saleId: "sale-s5",
      documentSaleId: "sale-s5",
      invoiceNumber: "S/5",
      total: "60.00",
      left: "60.00",
    };
    const giveBackBookingPayment = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockResolvedValue(NOTHING_EMAILED);
    const api = stubApi([{ ...ANA, payments: [S4, S5] }], { giveBackBookingPayment });
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([{ ...ANA, payments: [S4, S5] }])
      .mockResolvedValue([{ ...ANA, payments: [{ ...S4, left: "25.00" }, S5] }]);
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Cash refund €40.00");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(names(el)).toEqual(["Back", "Cash refund €25.00"]));
    expect(text(el)).toContain("€25.00 goes back to Ana Lopez.");
    expect(text(el)).not.toContain("€60.00");
    expect(await refusalLine(el)).toBe(
      "This booking's payments changed after they were shown, so that change can't be made.",
    );
    await press(el, "Cash refund €25.00");
    expect(giveBackBookingPayment).toHaveBeenLastCalledWith("bk-ana", "sale-s4", {
      amount: "25.00",
      invoiceNumber: "S/4",
    });
  });

  it("booking.payments_changed when the payment no longer waits closes the dialog with the red box, though another still waits", async () => {
    const api = stubApi([{ ...ANA, payments: [S4, F3] }], {
      giveBackBookingPayment: vi.fn().mockRejectedValue(changed),
    });
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([{ ...ANA, payments: [S4, F3] }])
      .mockResolvedValue([{ ...ANA, payments: [REFUNDED_S4, F3] }]);
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Cash refund €40.00");
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await vi.waitFor(() =>
      expect(listRefusal(el)?.message).toBe(
        "This payment has already been used, kept or refunded.",
      ),
    );
  });

  it("booking.payments_changed when the payment no longer waits reads the list once, not again for the drop", async () => {
    const api = stubApi([ANA], {
      giveBackBookingPayment: vi.fn().mockRejectedValue(changed),
    });
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([ANA])
      .mockResolvedValue([{ ...ANA, payments: [REFUNDED_S4] }]);
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Cash refund €40.00");
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await vi.waitFor(() => expect(listRefusal(el)).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 100));
    await flush(el);
    expect(api.listBookings).toHaveBeenCalledTimes(2);
  });

  it("a permission refusal keeps the button, and the next press signs in in place, then sends", async () => {
    registerCodeMessages({
      "authorization.not_permitted": { en: "You don't have permission to do that.", es: "" },
    });
    const giveBackBookingPayment = vi
      .fn()
      .mockRejectedValueOnce({
        code: "authorization.not_permitted",
        params: { permission: "sale.rectify" },
      })
      .mockResolvedValue(NOTHING_EMAILED);
    let handedOver: unknown;
    const signIn = vi.fn<DashboardPermissionContinuation["signIn"]>(async ({ handOver }) => {
      handedOver = handOver?.value;
      return "signed-in";
    });
    const auth: DashboardPermissionContinuation = {
      snapshot: () => ({ accountGeneration: 1, authenticated: true, permissions: [] }),
      subscribe: () => () => {},
      signIn,
      takeHandOver: () => {
        const value = handedOver;
        handedOver = undefined;
        return value;
      },
    };
    const el = await mount(stubApi([ANA], { giveBackBookingPayment }), auth);
    await openRefund(el);
    await press(el, "Cash refund €40.00");
    expect(await refusalLine(el)).toBe("You don't have permission to do that.");
    expect(names(el)).toEqual(["Back", "Cash refund €40.00"]);
    expect(signIn).not.toHaveBeenCalled();

    await press(el, "Cash refund €40.00");
    await vi.waitFor(() => expect(giveBackBookingPayment).toHaveBeenCalledTimes(2));
    expect(signIn).toHaveBeenCalledOnce();
    expect(signIn.mock.calls[0]![0].permission).toBe("sale.rectify");
    expect(giveBackBookingPayment).toHaveBeenLastCalledWith("bk-ana", "sale-s4", {
      amount: "40.00",
      invoiceNumber: "S/4",
    });
    await flush(el);
    expect(openDialog(el)).toBeNull();
  });
});

describe("a refund's corrected receipt the dialog said is emailed", () => {
  it("that could not go shows the not-sent notice on the list", async () => {
    const api = stubApi([{ ...ANA, payments: [{ ...S4, correctiveGoes: "email" }] }]);
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Cash refund €40.00");
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(listRefusal(el)?.message).toBe("Corrected receipt R/7 for Ana Lopez: not sent");
  });

  it("that went shows nothing", async () => {
    const api = stubApi([{ ...ANA, payments: [{ ...S4, correctiveGoes: "email" }] }], {
      giveBackBookingPayment: vi.fn().mockResolvedValue({
        correctives: [{ saleId: "sale-s4", invoiceNumber: "R/7", emailed: true }],
      }),
    });
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Cash refund €40.00");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(listRefusal(el)).toBeNull();
  });
});
