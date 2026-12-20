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
import type { Booking, BookingApi, BookingPayment } from "./client.js";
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
  purpose: "deposit" as const,
  outcome: null,
  correctiveGoes: "none" as const,
  usedOn: null,
};

const S4_NAMED = { saleId: "sale-s4", amount: "40.00", invoiceNumber: "S/4" };

const ACME: Booking = {
  id: "bk-acme",
  bookingDate: "2026-12-14",
  bookingTime: "21:00:00",
  partySize: 4,
  contactName: "Acme SL",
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

function stubApi(bookings: Booking[], overrides: Partial<BookingApi> = {}): BookingApi {
  return {
    listTables: vi.fn().mockResolvedValue([]),
    listBookings: vi.fn().mockResolvedValue(bookings),
    markNoShow: vi.fn().mockResolvedValue(undefined),
    cancelBooking: vi.fn().mockResolvedValue(undefined),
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

const dialog = (el: BookingsScreen) =>
  el
    .shadowRoot!.querySelector("dashboard-booking-payment-actions")
    ?.shadowRoot!.querySelector("wt-dialog");

const openDialog = (el: BookingsScreen) => {
  const found = dialog(el);
  return found?.open ? found : null;
};

const listRefusal = (el: BookingsScreen) =>
  el.shadowRoot!.querySelector<WtBanner>('wt-banner[variant="floating-dismissible"]');

function buttonNames(el: BookingsScreen): string[] {
  return [...openDialog(el)!.querySelectorAll("wt-button")].map((b) => b.textContent!.trim());
}

async function press(el: BookingsScreen, name: string): Promise<void> {
  const button = [...openDialog(el)!.querySelectorAll<HTMLElement>("wt-button")].find(
    (b) => b.textContent!.trim() === name,
  )!;
  button.click();
  await flush(el);
  await flush(el);
}

async function click(el: BookingsScreen, testId: string): Promise<void> {
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${testId}"]`)!.click();
  await flush(el);
}

describe("closing a booking that holds a waiting payment", () => {
  it("no-show with no waiting payment asks nothing", async () => {
    const api = stubApi([{ ...ACME, payments: [{ ...S4, waiting: false, left: null }] }]);
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    expect(openDialog(el)).toBeNull();
    expect(api.markNoShow).toHaveBeenCalledWith("bk-acme", { payments: [] });
  });

  it("no-show with one names the guest and the deposit, and offers Cancel, Keep and Cash refund", async () => {
    const api = stubApi([ACME]);
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    const open = openDialog(el)!;
    expect(open).not.toBeNull();
    expect(open.heading).toBe("Mark Acme SL as a no-show?");
    expect(open.textContent!.replace(/\s+/g, " ")).toContain("Acme SL paid a €40.00 deposit.");
    expect(buttonNames(el)).toEqual(["Cancel", "Keep €40.00", "Cash refund €40.00"]);
    expect(api.markNoShow).not.toHaveBeenCalled();

    await press(el, "Cancel");
    expect(openDialog(el)).toBeNull();
    expect(api.markNoShow).not.toHaveBeenCalled();

    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    expect(api.markNoShow).toHaveBeenCalledWith("bk-acme", {
      payments: [S4_NAMED],
      deposit: "keep",
    });
    expect(openDialog(el)).toBeNull();
  });

  it("names the payment in the venue's language", async () => {
    setLocale("es");
    const el = await mount(stubApi([ACME]));
    await click(el, "no-show-bk-acme");
    const es = BOOKINGS_STRINGS.es;
    const fill = (text: string) =>
      text.replace("{name}", "Acme SL").replace("{amount}", formatMoney("40.00", "es"));
    expect(openDialog(el)!.heading).toBe(fill(es["payment.no_show_heading"]));
    expect(openDialog(el)!.textContent!.replace(/\s+/g, " ")).toContain(
      fill(es["payment.paid_deposit"]).replace(/\s+/g, " "),
    );
    expect(buttonNames(el)).toEqual([
      es["action.cancel"],
      fill(es["payment.keep"]),
      fill(es["payment.cash_refund"]),
    ]);
  });

  it.each([
    ["Keep €40.00", "keep"],
    ["Cash refund €40.00", "give_back"],
  ] as const)("no-show sends the money choice pressed (%s)", async (name, deposit) => {
    const api = stubApi([ACME]);
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    await press(el, name);
    expect(api.markNoShow).toHaveBeenCalledWith("bk-acme", { payments: [S4_NAMED], deposit });
    expect(api.cancelBooking).not.toHaveBeenCalled();
    expect(openDialog(el)).toBeNull();
  });

  it.each(["no-show-bk-acme", "cancel-bk-acme"])(
    "%s draws both money answers outlined, none teal",
    async (opener) => {
      const el = await mount(stubApi([ACME]));
      await click(el, opener);
      const variants = [
        ...openDialog(el)!.querySelectorAll<HTMLElement & { variant: string }>("wt-button"),
      ].map((b) => b.variant);
      expect(variants).toEqual(["secondary", "secondary", "secondary"]);
    },
  );

  const ADVANCE: BookingPayment = {
    ...S4,
    saleId: "sale-s6",
    documentSaleId: "sale-s6",
    invoiceNumber: "S/6",
    total: "20.00",
    left: "20.00",
    purpose: "advance",
  };

  it.each([
    [[{ ...S4, purpose: "advance" as const }], "Acme SL made a €40.00 advance payment."],
    [[S4, { ...ADVANCE, purpose: "deposit" as const }], "Acme SL paid a €60.00 deposit."],
    [[S4, ADVANCE], "Acme SL paid €60.00."],
  ])("names what the guest paid by its kind (%#)", async (payments, sentence) => {
    const el = await mount(stubApi([{ ...ACME, payments }]));
    await click(el, "cancel-bk-acme");
    const text = openDialog(el)!.textContent!.replace(/\s+/g, " ");
    expect(text).toContain(sentence);
    expect(buttonNames(el)).toEqual([
      "Cancel",
      `Keep ${/€\d+\.\d\d/.exec(sentence)![0]}`,
      `Cash refund ${/€\d+\.\d\d/.exec(sentence)![0]}`,
    ]);
  });

  it("counts what a partly corrected payment still holds, not what it first took", async () => {
    const el = await mount(stubApi([{ ...ACME, payments: [{ ...S4, left: "25.00" }] }]));
    await click(el, "no-show-bk-acme");
    expect(openDialog(el)!.textContent!.replace(/\s+/g, " ")).toContain(
      "Acme SL paid a €25.00 deposit.",
    );
    expect(buttonNames(el)).toEqual(["Cancel", "Keep €25.00", "Cash refund €25.00"]);
  });

  const quiet = (el: BookingsScreen) =>
    openDialog(el)!.querySelector("p.quiet")?.textContent?.trim();
  const FULL: BookingPayment = { ...ADVANCE, kind: "full", invoiceNumber: "F/2" };

  it.each([
    [[{ ...S4, correctiveGoes: "email" as const }], "The guest is emailed a corrected receipt."],
    [[{ ...FULL, correctiveGoes: "email" as const }], "The guest is emailed a corrected invoice."],
    [[S4], "The corrected receipt is in Find a bill on the till."],
    [[FULL], "The corrected invoice is in Find a bill on the till."],
    [
      [{ ...S4, correctiveGoes: "email" as const }, ADVANCE],
      "The corrected receipt is in Find a bill on the till.",
    ],
    [
      [
        { ...S4, correctiveGoes: "email" as const },
        { ...ADVANCE, correctiveGoes: "email" as const },
      ],
      "The guest is emailed a corrected receipt.",
    ],
  ])("says once how the corrected document reaches the guest (%#)", async (payments, line) => {
    const el = await mount(stubApi([{ ...ACME, payments }]));
    await click(el, "no-show-bk-acme");
    expect(quiet(el)).toBe(line);
    expect(openDialog(el)!.querySelectorAll("p")).toHaveLength(2);
  });

  it.each(["no-show-bk-acme", "cancel-bk-acme"])(
    "%s says nothing about sending the money back outside Waitron",
    async (opener) => {
      const el = await mount(stubApi([ACME]));
      await click(el, opener);
      const text = openDialog(el)!.textContent!;
      expect(text).not.toMatch(/yourself|Waitron records|If you refund|in advance|Give it back/);
      expect(buttonNames(el)).not.toContain("Stop");
    },
  );

  it.each([
    ["Keep €40.00", "keep"],
    ["Cash refund €40.00", "give_back"],
  ] as const)(
    "cancel offers Cancel, Keep and Cash refund, and sends the choice (%s)",
    async (name, deposit) => {
      const api = stubApi([ACME]);
      const el = await mount(api);
      await click(el, "cancel-bk-acme");
      expect(openDialog(el)!.heading).toBe("Cancel Acme SL's booking?");
      expect(buttonNames(el)).toEqual(["Cancel", "Keep €40.00", "Cash refund €40.00"]);
      expect(openDialog(el)!.textContent!.replace(/\s+/g, " ")).toContain(
        "Acme SL paid a €40.00 deposit.",
      );
      expect(api.cancelBooking).not.toHaveBeenCalled();
      await press(el, name);
      expect(api.cancelBooking).toHaveBeenCalledWith("bk-acme", {
        payments: [S4_NAMED],
        deposit,
      });
      expect(openDialog(el)).toBeNull();
    },
  );

  it("cancel's Cancel sends nothing", async () => {
    const api = stubApi([ACME]);
    const el = await mount(api);
    await click(el, "cancel-bk-acme");
    await press(el, "Cancel");
    expect(openDialog(el)).toBeNull();
    expect(api.cancelBooking).not.toHaveBeenCalled();
  });

  it("opens from the phone menu too", async () => {
    await page.viewport(390, 900);
    const api = stubApi([ACME]);
    const el = await mount(api);
    await page.getByRole("button", { name: "Booking actions: Acme SL" }).click();
    await page.getByRole("button", { name: "No-show", exact: true }).click();
    await flush(el);
    expect(openDialog(el)!.heading).toBe("Mark Acme SL as a no-show?");
    expect(api.markNoShow).not.toHaveBeenCalled();
  });

  it.each([
    [
      "booking.invalid_transition",
      "This booking's status changed while this page was open, so that change can't be made.",
    ],
    ["booking.failed", "Request unsuccessful, please try again."],
  ])(
    "a refusal shows one bottom message and the booking keeps its controls (%s)",
    async (code, words) => {
      const api = stubApi([ACME], {
        markNoShow: vi.fn().mockRejectedValue({ code }),
      });
      const el = await mount(api);
      await click(el, "no-show-bk-acme");
      await press(el, "Keep €40.00");
      const open = openDialog(el)!;
      expect(open).not.toBeNull();
      const actions = open.querySelector<WtFormActions>("wt-form-actions")!;
      expect((await formMessageOf(actions))?.textContent?.trim()).toBe(words);
      expect(el.shadowRoot!.querySelectorAll('wt-banner[role="alert"]')).toHaveLength(0);
      expect(buttonNames(el)).toEqual(["Cancel", "Keep €40.00", "Cash refund €40.00"]);
      expect(el.shadowRoot!.querySelector('[data-test="no-show-bk-acme"]')).not.toBeNull();
      expect(el.shadowRoot!.querySelector('[data-test="cancel-bk-acme"]')).not.toBeNull();
    },
  );
});

describe("sending a choice", () => {
  const pending = () => vi.fn().mockReturnValue(new Promise<void>(() => {}));
  const button = (el: BookingsScreen, name: string) =>
    [
      ...openDialog(el)!.querySelectorAll<HTMLElement & { loading: boolean; disabled: boolean }>(
        "wt-button",
      ),
    ].find((b) => b.textContent!.trim() === name)!;

  it("shows the pressed choice as sending and holds the others", async () => {
    const api = stubApi([ACME], { cancelBooking: pending() });
    const el = await mount(api);
    await click(el, "cancel-bk-acme");
    await press(el, "Cash refund €40.00");
    expect(button(el, "Cash refund €40.00").loading).toBe(true);
    expect(button(el, "Cash refund €40.00").disabled).toBe(false);
    expect(button(el, "Keep €40.00").loading).toBe(false);
    expect(button(el, "Keep €40.00").disabled).toBe(true);
    expect(button(el, "Cancel").disabled).toBe(true);
  });

  it("three quick presses send once", async () => {
    const api = stubApi([ACME], { markNoShow: pending() });
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    const confirm = button(el, "Keep €40.00");
    confirm.click();
    confirm.click();
    confirm.click();
    await flush(el);
    expect(api.markNoShow).toHaveBeenCalledOnce();
  });

  it("names only the payments still waiting, not one a bill took off", async () => {
    const taken: BookingPayment = {
      ...S4,
      saleId: "sale-s5",
      invoiceNumber: "S/5",
      waiting: false,
      left: null,
    };
    const api = stubApi([{ ...ACME, payments: [S4, taken] }]);
    const el = await mount(api);
    await click(el, "cancel-bk-acme");
    const text = openDialog(el)!.textContent!.replace(/\s+/g, " ");
    expect(text).toContain("Acme SL paid a €40.00 deposit.");
    expect(text).not.toContain("€80.00");
    await press(el, "Keep €40.00");
    expect(api.cancelBooking).toHaveBeenCalledWith("bk-acme", {
      payments: [S4_NAMED],
      deposit: "keep",
    });
  });

  it("a refusal that the booking's payments changed reads the list again and says so", async () => {
    const api = stubApi([ACME], {
      cancelBooking: vi.fn().mockRejectedValue({ code: "booking.payments_changed" }),
    });
    const el = await mount(api);
    expect(api.listBookings).toHaveBeenCalledOnce();
    await click(el, "cancel-bk-acme");
    await press(el, "Cash refund €40.00");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    const actions = openDialog(el)!.querySelector<WtFormActions>("wt-form-actions")!;
    expect((await formMessageOf(actions))?.textContent?.trim()).toBe(
      "This booking's payments changed after they were shown, so that change can't be made.",
    );
  });

  const S5: BookingPayment = {
    ...S4,
    saleId: "sale-s5",
    documentSaleId: "sale-s5",
    invoiceNumber: "S/5",
    total: "60.00",
    left: "60.00",
    purpose: "deposit" as const,
    outcome: null,
    correctiveGoes: "none" as const,
    usedOn: null,
  };
  const S5_NAMED = { saleId: "sale-s5", amount: "60.00", invoiceNumber: "S/5" };
  const changed = { code: "booking.payments_changed" };
  const changedWords =
    "This booking's payments changed after they were shown, so that change can't be made.";
  const message = async (el: BookingsScreen) =>
    (
      await formMessageOf(openDialog(el)!.querySelector<WtFormActions>("wt-form-actions")!)
    )?.textContent?.trim();

  it("after the payments changed, the open dialog names the payments now waiting, keeps the refusal, and the next press sends them", async () => {
    const cancelBooking = vi.fn().mockRejectedValueOnce(changed).mockResolvedValue(undefined);
    const api = stubApi([ACME], { cancelBooking });
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([ACME])
      .mockResolvedValue([{ ...ACME, payments: [S5] }]);
    const el = await mount(api);
    await click(el, "cancel-bk-acme");
    await press(el, "Cash refund €40.00");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
      expect(openDialog(el)!.textContent!.replace(/\s+/g, " ")).toContain(
        "Acme SL paid a €60.00 deposit.",
      ),
    );
    expect(openDialog(el)!.textContent).not.toContain("€40.00");
    expect(await message(el)).toBe(changedWords);
    expect(buttonNames(el)).toEqual(["Cancel", "Keep €60.00", "Cash refund €60.00"]);

    await press(el, "Cash refund €60.00");
    expect(cancelBooking).toHaveBeenLastCalledWith("bk-acme", {
      payments: [S5_NAMED],
      deposit: "give_back",
    });
  });

  it("after the payments changed and the booking was cancelled, the dialog keeps what it showed and its refusal", async () => {
    const reloaded = { ...ACME, status: "cancelled" as const, payments: [S5] };
    const api = stubApi([ACME], { markNoShow: vi.fn().mockRejectedValue(changed) });
    vi.mocked(api.listBookings).mockResolvedValueOnce([ACME]).mockResolvedValue([reloaded]);
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(openDialog(el)!.textContent!.replace(/\s+/g, " ")).toContain(
      "Acme SL paid a €40.00 deposit.",
    );
    expect(openDialog(el)!.textContent).not.toContain("€60.00");
    expect(await message(el)).toBe(changedWords);
  });

  it("after the payments changed and no payment waits now, the dialog closes and No-show then asks nothing", async () => {
    const markNoShow = vi.fn().mockRejectedValueOnce(changed).mockResolvedValue(undefined);
    const api = stubApi([ACME], { markNoShow });
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([ACME])
      .mockResolvedValue([{ ...ACME, payments: [{ ...S4, waiting: false, left: null }] }]);
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());

    await click(el, "no-show-bk-acme");
    expect(openDialog(el)).toBeNull();
    expect(markNoShow).toHaveBeenLastCalledWith("bk-acme", { payments: [] });
  });

  it("after the payments changed and no payment waits now, the list shows the refusal in its floating box", async () => {
    const api = stubApi([ACME], { markNoShow: vi.fn().mockRejectedValue(changed) });
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([ACME])
      .mockResolvedValue([{ ...ACME, payments: [{ ...S4, waiting: false, left: null }] }]);
    const el = await mount(api);
    expect(listRefusal(el)).toBeNull();
    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await vi.waitFor(() => expect(listRefusal(el)?.message).toBe(changedWords));
  });

  it("a choice pressed again before the list is read again keeps the refusal off the list once it goes through", async () => {
    let sent!: () => void;
    let reread!: (bookings: Booking[]) => void;
    const markNoShow = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockImplementationOnce(() => new Promise<void>((resolve) => (sent = resolve)));
    const api = stubApi([ACME], { markNoShow });
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([ACME])
      .mockImplementationOnce(() => new Promise((resolve) => (reread = resolve)))
      .mockResolvedValue([{ ...ACME, status: "no_show" }]);
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await press(el, "Keep €40.00");
    await vi.waitFor(() => expect(markNoShow).toHaveBeenCalledTimes(2));
    reread([{ ...ACME, payments: [{ ...S4, waiting: false, left: null }] }]);
    const actions = el.shadowRoot!.querySelector<
      HTMLElement & { bookings: Booking[]; updateComplete: Promise<boolean> }
    >("dashboard-booking-payment-actions")!;
    await vi.waitFor(() => expect(actions.bookings[0]?.payments[0]?.waiting).toBe(false));
    await actions.updateComplete;
    sent();
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(3));
    expect(listRefusal(el)).toBeNull();
  });

  it("stopping the dialog shows no refusal on the list", async () => {
    const api = stubApi([ACME]);
    const el = await mount(api);
    await click(el, "cancel-bk-acme");
    await press(el, "Cancel");
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await flush(el);
    expect(listRefusal(el)).toBeNull();
  });

  it("a list read that was not asked for by a refusal leaves the open dialog as it was", async () => {
    const api = stubApi([ACME], {
      markNoShow: vi.fn().mockRejectedValue({ code: "booking.invalid_transition" }),
    });
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([ACME])
      .mockResolvedValue([{ ...ACME, payments: [S5] }]);
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(openDialog(el)!.textContent!.replace(/\s+/g, " ")).toContain(
      "Acme SL paid a €40.00 deposit.",
    );
    expect(openDialog(el)!.textContent).not.toContain("€60.00");
  });

  it("a refusal that the booking's status changed reads the list again", async () => {
    const api = stubApi([ACME], {
      markNoShow: vi.fn().mockRejectedValue({ code: "booking.invalid_transition" }),
    });
    const el = await mount(api);
    expect(api.listBookings).toHaveBeenCalledOnce();
    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
  });
});

describe("signing in for a permission the choice was refused", () => {
  const refusal = { code: "authorization.not_permitted", params: { permission: "sale.rectify" } };
  // The dashboard app registers this code's words; a module test registers them itself.
  registerCodeMessages({
    "authorization.not_permitted": { en: "You don't have permission to do that.", es: "" },
  });

  function continuation(
    signedIn: "signed-in" | "stopped",
    carried?: () => unknown,
  ): DashboardPermissionContinuation & {
    signIn: ReturnType<typeof vi.fn<DashboardPermissionContinuation["signIn"]>>;
  } {
    let handedOver: unknown;
    const signIn = vi.fn<DashboardPermissionContinuation["signIn"]>(async ({ handOver }) => {
      handedOver = signedIn === "signed-in" ? handOver?.value : undefined;
      return signedIn;
    });
    return {
      snapshot: () => ({ accountGeneration: 1, authenticated: true, permissions: [] }),
      subscribe: () => () => {},
      signIn,
      takeHandOver: () => {
        const value = carried ? carried() : handedOver;
        handedOver = undefined;
        return value;
      },
    };
  }

  const refusalLine = async (el: BookingsScreen) =>
    (
      await formMessageOf(openDialog(el)!.querySelector<WtFormActions>("wt-form-actions")!)
    )?.textContent?.trim();

  it.each([
    ["Cash refund €40.00", "give_back"],
    ["Keep €40.00", "keep"],
  ] as const)(
    "a refused Cash refund keeps Cancel and both choices under the refusal; %s then signs in and sends that choice",
    async (name, deposit) => {
      const cancelBooking = vi.fn().mockRejectedValueOnce(refusal).mockResolvedValue(undefined);
      const api = stubApi([ACME], { cancelBooking });
      const auth = continuation("signed-in");
      const el = await mount(api, auth);
      await click(el, "cancel-bk-acme");
      await press(el, "Cash refund €40.00");
      expect(await refusalLine(el)).toBe("You don't have permission to do that.");
      expect(buttonNames(el)).toEqual(["Cancel", "Keep €40.00", "Cash refund €40.00"]);
      expect(auth.signIn).not.toHaveBeenCalled();

      await press(el, name);
      await vi.waitFor(() => expect(cancelBooking).toHaveBeenCalledTimes(2));
      expect(auth.signIn).toHaveBeenCalledOnce();
      expect(auth.signIn.mock.calls[0]![0].permission).toBe("sale.rectify");
      expect(auth.signIn.mock.calls[0]![0].signal.aborted).toBe(false);
      expect(cancelBooking).toHaveBeenLastCalledWith("bk-acme", {
        payments: [S4_NAMED],
        deposit,
      });
      await flush(el);
      expect(openDialog(el)).toBeNull();
    },
  );

  it("a refused Keep on No-show keeps Cancel and both choices, and Keep then signs in and sends it", async () => {
    const markNoShow = vi.fn().mockRejectedValueOnce(refusal).mockResolvedValue(undefined);
    const api = stubApi([ACME], { markNoShow });
    const auth = continuation("signed-in");
    const el = await mount(api, auth);
    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    expect(await refusalLine(el)).toBe("You don't have permission to do that.");
    expect(buttonNames(el)).toEqual(["Cancel", "Keep €40.00", "Cash refund €40.00"]);

    await press(el, "Keep €40.00");
    await vi.waitFor(() => expect(markNoShow).toHaveBeenCalledTimes(2));
    expect(auth.signIn).toHaveBeenCalledOnce();
    expect(markNoShow).toHaveBeenLastCalledWith("bk-acme", {
      payments: [S4_NAMED],
      deposit: "keep",
    });
    await flush(el);
    expect(openDialog(el)).toBeNull();
  });

  it("a stopped sign-in sends nothing more and keeps the refusal and every choice", async () => {
    const api = stubApi([ACME], { cancelBooking: vi.fn().mockRejectedValue(refusal) });
    const auth = continuation("stopped");
    const el = await mount(api, auth);
    await click(el, "cancel-bk-acme");
    await press(el, "Keep €40.00");
    await press(el, "Cash refund €40.00");
    expect(auth.signIn).toHaveBeenCalledOnce();
    expect(api.cancelBooking).toHaveBeenCalledOnce();
    expect(await refusalLine(el)).toBe("You don't have permission to do that.");
    expect(buttonNames(el)).toEqual(["Cancel", "Keep €40.00", "Cash refund €40.00"]);
  });

  function pendingSignIn() {
    let carried: unknown;
    let finish = () => {};
    const auth = continuation("signed-in", () => {
      const value = carried;
      carried = undefined;
      return value;
    });
    auth.signIn.mockImplementation(
      ({ handOver }) =>
        new Promise((resolve) => {
          finish = () => {
            carried = handOver?.value;
            resolve("signed-in");
          };
        }),
    );
    return { auth, finish: () => finish() };
  }

  const button = (el: BookingsScreen, name: string) =>
    [
      ...openDialog(el)!.querySelectorAll<HTMLElement & { loading: boolean; disabled: boolean }>(
        "wt-button",
      ),
    ].find((b) => b.textContent!.trim() === name)!;

  it("while the sign-in is open, the pressed choice shows as loading, the other choice and Cancel are held, and no press opens a second sign-in", async () => {
    const cancelBooking = vi.fn().mockRejectedValueOnce(refusal).mockResolvedValue(undefined);
    const api = stubApi([ACME], { cancelBooking });
    const { auth } = pendingSignIn();
    const el = await mount(api, auth);
    await click(el, "cancel-bk-acme");
    await press(el, "Cash refund €40.00");
    await press(el, "Keep €40.00");
    expect(auth.signIn).toHaveBeenCalledOnce();
    expect(button(el, "Keep €40.00").loading).toBe(true);
    expect(button(el, "Cash refund €40.00").disabled).toBe(true);
    expect(button(el, "Cancel").disabled).toBe(true);

    await press(el, "Keep €40.00");
    await press(el, "Cash refund €40.00");
    expect(auth.signIn).toHaveBeenCalledOnce();
    expect(cancelBooking).toHaveBeenCalledOnce();
  });

  it("while the sign-in is open, Escape and Cancel leave the dialog open, and signing in then sends the pressed choice once", async () => {
    const cancelBooking = vi.fn().mockRejectedValueOnce(refusal).mockResolvedValue(undefined);
    const api = stubApi([ACME], { cancelBooking });
    const { auth, finish } = pendingSignIn();
    const el = await mount(api, auth);
    await click(el, "cancel-bk-acme");
    await press(el, "Cash refund €40.00");
    await press(el, "Keep €40.00");
    const closes = vi.fn();
    dialog(el)!.addEventListener("wt-close", closes);
    el.shadowRoot!.querySelector("dashboard-booking-payment-actions")!.addEventListener(
      "wt-close",
      closes,
    );

    await userEvent.keyboard("{Escape}");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(dialog(el)!.shadowRoot!.querySelector("dialog")!.open).toBe(true);
    await press(el, "Cancel");
    expect(closes).not.toHaveBeenCalled();
    expect(openDialog(el)).not.toBeNull();

    finish();
    await vi.waitFor(() => expect(cancelBooking).toHaveBeenCalledTimes(2));
    expect(cancelBooking).toHaveBeenLastCalledWith("bk-acme", {
      payments: [S4_NAMED],
      deposit: "keep",
    });
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    expect(cancelBooking).toHaveBeenCalledTimes(2);
  });

  it("the screen that replaces it after the sign-in sends the pressed choice", async () => {
    let carried: unknown;
    const first = continuation("signed-in", () => undefined);
    first.signIn.mockImplementation(async ({ handOver }) => {
      carried = handOver?.value;
      return "signed-in";
    });
    const refused = stubApi([ACME], { cancelBooking: vi.fn().mockRejectedValue(refusal) });
    const before = await mount(refused, first);
    await click(before, "cancel-bk-acme");
    await press(before, "Cash refund €40.00");
    await press(before, "Keep €40.00");
    expect(carried).toBeDefined();
    cleanupWidgets();

    const api = stubApi([]);
    const after = await mount(
      api,
      continuation("signed-in", () => carried),
    );
    await vi.waitFor(() =>
      expect(api.cancelBooking).toHaveBeenCalledWith("bk-acme", {
        payments: [S4_NAMED],
        deposit: "keep",
      }),
    );
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    expect(openDialog(after)).toBeNull();
  });

  it("without the in-place sign-in the choices stay and a press sends again", async () => {
    const api = stubApi([ACME], { markNoShow: vi.fn().mockRejectedValue(refusal) });
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    expect(buttonNames(el)).toEqual(["Cancel", "Keep €40.00", "Cash refund €40.00"]);
    await press(el, "Keep €40.00");
    expect(api.markNoShow).toHaveBeenCalledTimes(2);
  });
});

describe("the buttons at phone width", () => {
  const rows = (el: BookingsScreen) =>
    [...openDialog(el)!.querySelectorAll<HTMLElement>("wt-button")].map((b) => {
      const box = b.getBoundingClientRect();
      return { name: b.textContent!.trim(), top: box.top, left: box.left, width: box.width };
    });
  const footWidth = (el: BookingsScreen) =>
    openDialog(el)!.querySelector("wt-form-actions")!.getBoundingClientRect().width;

  it.each([
    ["cancel-bk-acme", ["Cancel", "Keep €40.00", "Cash refund €40.00"]],
    ["no-show-bk-acme", ["Cancel", "Keep €40.00", "Cash refund €40.00"]],
  ])("%s stacks full width, Cancel on top, before and after a refusal", async (opener, names) => {
    await page.viewport(390, 900);
    const api = stubApi([ACME], {
      cancelBooking: vi.fn().mockRejectedValue({ code: "booking.failed" }),
      markNoShow: vi.fn().mockRejectedValue({ code: "booking.failed" }),
    });
    const el = await mount(api);
    await page.getByRole("button", { name: "Booking actions: Acme SL" }).click();
    await page
      .getByRole("button", {
        name: opener.startsWith("cancel") ? "Cancel" : "No-show",
        exact: true,
      })
      .click();
    await flush(el);
    for (const refused of [false, true]) {
      if (refused) await press(el, names[1]!);
      const drawn = rows(el);
      expect(drawn.map((row) => row.name)).toEqual(names);
      const width = footWidth(el);
      for (const [i, row] of drawn.entries()) {
        expect(row.width).toBeCloseTo(width, 0);
        if (i > 0) expect(row.top).toBeGreaterThan(drawn[i - 1]!.top);
      }
    }
  });

  it("stays side by side on a wide screen", async () => {
    const el = await mount(stubApi([ACME]));
    await click(el, "cancel-bk-acme");
    const [stop, keep, giveBack] = rows(el);
    expect(keep!.top).toBe(stop!.top);
    expect(giveBack!.top).toBe(stop!.top);
  });
});
