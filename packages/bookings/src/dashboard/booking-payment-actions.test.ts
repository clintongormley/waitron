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

  it("no-show with one names it and offers Mark no-show and Stop", async () => {
    const api = stubApi([ACME]);
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    const open = openDialog(el)!;
    expect(open).not.toBeNull();
    expect(open.heading).toBe("Mark as no-show?");
    expect(open.textContent!.replace(/\s+/g, " ")).toContain(
      "The payment of €40.00 (S/4) is kept, and S/4 is corrected to zero.",
    );
    expect(buttonNames(el)).toEqual(["Stop", "Mark no-show"]);
    expect(api.markNoShow).not.toHaveBeenCalled();

    await press(el, "Stop");
    expect(openDialog(el)).toBeNull();
    expect(api.markNoShow).not.toHaveBeenCalled();

    await click(el, "no-show-bk-acme");
    await press(el, "Mark no-show");
    expect(api.markNoShow).toHaveBeenCalledWith("bk-acme", { payments: [S4_NAMED] });
    expect(openDialog(el)).toBeNull();
  });

  it("names the payment in the venue's language", async () => {
    setLocale("es");
    const el = await mount(stubApi([ACME]));
    await click(el, "no-show-bk-acme");
    const es = BOOKINGS_STRINGS.es;
    expect(openDialog(el)!.textContent!.replace(/\s+/g, " ")).toContain(
      es["payment.no_show_line"].replace("{amount}", "40,00 €").replaceAll("{number}", "S/4"),
    );
    expect(buttonNames(el)).toEqual([es["action.stop"], es["payment.no_show_confirm"]]);
  });

  it.each([
    ["Keep the payment", "keep"],
    ["Give it back", "give_back"],
  ] as const)(
    "cancel offers Keep the payment, Give it back and Stop, and sends the choice (%s)",
    async (name, deposit) => {
      const api = stubApi([ACME]);
      const el = await mount(api);
      await click(el, "cancel-bk-acme");
      expect(openDialog(el)!.heading).toBe("Cancel this booking?");
      expect(buttonNames(el)).toEqual(["Stop", "Keep the payment", "Give it back"]);
      expect(openDialog(el)!.textContent!.replace(/\s+/g, " ")).toContain(
        "The payment of €40.00 (S/4) is corrected to zero.",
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

  it("cancel's Stop sends nothing", async () => {
    const api = stubApi([ACME]);
    const el = await mount(api);
    await click(el, "cancel-bk-acme");
    await press(el, "Stop");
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
    expect(openDialog(el)!.heading).toBe("Mark as no-show?");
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
      await press(el, "Mark no-show");
      const open = openDialog(el)!;
      expect(open).not.toBeNull();
      const actions = open.querySelector<WtFormActions>("wt-form-actions")!;
      expect((await formMessageOf(actions))?.textContent?.trim()).toBe(words);
      expect(el.shadowRoot!.querySelectorAll('wt-banner[role="alert"]')).toHaveLength(0);
      expect(buttonNames(el)).toEqual(["Stop", "Mark no-show"]);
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
    await press(el, "Give it back");
    expect(button(el, "Give it back").loading).toBe(true);
    expect(button(el, "Give it back").disabled).toBe(false);
    expect(button(el, "Keep the payment").loading).toBe(false);
    expect(button(el, "Keep the payment").disabled).toBe(true);
    expect(button(el, "Stop").disabled).toBe(true);
  });

  it("three quick presses send once", async () => {
    const api = stubApi([ACME], { markNoShow: pending() });
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    const confirm = button(el, "Mark no-show");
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
    expect(text).toContain("The payment of €40.00 (S/4) is corrected to zero.");
    expect(text).not.toContain("S/5");
    await press(el, "Keep the payment");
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
    await press(el, "Give it back");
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
    await press(el, "Give it back");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await vi.waitFor(() =>
      expect(openDialog(el)!.textContent!.replace(/\s+/g, " ")).toContain(
        "The payment of €60.00 (S/5) is corrected to zero.",
      ),
    );
    expect(openDialog(el)!.textContent).not.toContain("S/4");
    expect(await message(el)).toBe(changedWords);
    expect(buttonNames(el)).toEqual(["Stop", "Keep the payment", "Give it back"]);

    await press(el, "Give it back");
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
    await press(el, "Mark no-show");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(openDialog(el)!.textContent!.replace(/\s+/g, " ")).toContain("(S/4)");
    expect(openDialog(el)!.textContent).not.toContain("S/5");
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
    await press(el, "Mark no-show");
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
    await press(el, "Mark no-show");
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
    await press(el, "Mark no-show");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await press(el, "Mark no-show");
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
    await press(el, "Stop");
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
    await press(el, "Mark no-show");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(openDialog(el)!.textContent!.replace(/\s+/g, " ")).toContain("(S/4)");
    expect(openDialog(el)!.textContent).not.toContain("S/5");
  });

  it("a refusal that the booking's status changed reads the list again", async () => {
    const api = stubApi([ACME], {
      markNoShow: vi.fn().mockRejectedValue({ code: "booking.invalid_transition" }),
    });
    const el = await mount(api);
    expect(api.listBookings).toHaveBeenCalledOnce();
    await click(el, "no-show-bk-acme");
    await press(el, "Mark no-show");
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
    ["Give it back", "give_back"],
    ["Keep the payment", "keep"],
  ] as const)(
    "a refused Give it back keeps Stop and both choices under the refusal; %s then signs in and sends that choice",
    async (name, deposit) => {
      const cancelBooking = vi.fn().mockRejectedValueOnce(refusal).mockResolvedValue(undefined);
      const api = stubApi([ACME], { cancelBooking });
      const auth = continuation("signed-in");
      const el = await mount(api, auth);
      await click(el, "cancel-bk-acme");
      await press(el, "Give it back");
      expect(await refusalLine(el)).toBe("You don't have permission to do that.");
      expect(buttonNames(el)).toEqual(["Stop", "Keep the payment", "Give it back"]);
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

  it("a refused Mark no-show keeps Stop and Mark no-show, which then signs in and sends it", async () => {
    const markNoShow = vi.fn().mockRejectedValueOnce(refusal).mockResolvedValue(undefined);
    const api = stubApi([ACME], { markNoShow });
    const auth = continuation("signed-in");
    const el = await mount(api, auth);
    await click(el, "no-show-bk-acme");
    await press(el, "Mark no-show");
    expect(await refusalLine(el)).toBe("You don't have permission to do that.");
    expect(buttonNames(el)).toEqual(["Stop", "Mark no-show"]);

    await press(el, "Mark no-show");
    await vi.waitFor(() => expect(markNoShow).toHaveBeenCalledTimes(2));
    expect(auth.signIn).toHaveBeenCalledOnce();
    expect(markNoShow).toHaveBeenLastCalledWith("bk-acme", { payments: [S4_NAMED] });
    await flush(el);
    expect(openDialog(el)).toBeNull();
  });

  it("a stopped sign-in sends nothing more and keeps the refusal and every choice", async () => {
    const api = stubApi([ACME], { cancelBooking: vi.fn().mockRejectedValue(refusal) });
    const auth = continuation("stopped");
    const el = await mount(api, auth);
    await click(el, "cancel-bk-acme");
    await press(el, "Keep the payment");
    await press(el, "Give it back");
    expect(auth.signIn).toHaveBeenCalledOnce();
    expect(api.cancelBooking).toHaveBeenCalledOnce();
    expect(await refusalLine(el)).toBe("You don't have permission to do that.");
    expect(buttonNames(el)).toEqual(["Stop", "Keep the payment", "Give it back"]);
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

  it("while the sign-in is open, the pressed choice shows as loading, the other choice and Stop are held, and no press opens a second sign-in", async () => {
    const cancelBooking = vi.fn().mockRejectedValueOnce(refusal).mockResolvedValue(undefined);
    const api = stubApi([ACME], { cancelBooking });
    const { auth } = pendingSignIn();
    const el = await mount(api, auth);
    await click(el, "cancel-bk-acme");
    await press(el, "Give it back");
    await press(el, "Keep the payment");
    expect(auth.signIn).toHaveBeenCalledOnce();
    expect(button(el, "Keep the payment").loading).toBe(true);
    expect(button(el, "Give it back").disabled).toBe(true);
    expect(button(el, "Stop").disabled).toBe(true);

    await press(el, "Keep the payment");
    await press(el, "Give it back");
    expect(auth.signIn).toHaveBeenCalledOnce();
    expect(cancelBooking).toHaveBeenCalledOnce();
  });

  it("while the sign-in is open, Escape and Stop leave the dialog open, and signing in then sends the pressed choice once", async () => {
    const cancelBooking = vi.fn().mockRejectedValueOnce(refusal).mockResolvedValue(undefined);
    const api = stubApi([ACME], { cancelBooking });
    const { auth, finish } = pendingSignIn();
    const el = await mount(api, auth);
    await click(el, "cancel-bk-acme");
    await press(el, "Give it back");
    await press(el, "Keep the payment");
    const closes = vi.fn();
    dialog(el)!.addEventListener("wt-close", closes);
    el.shadowRoot!.querySelector("dashboard-booking-payment-actions")!.addEventListener(
      "wt-close",
      closes,
    );

    await userEvent.keyboard("{Escape}");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(dialog(el)!.shadowRoot!.querySelector("dialog")!.open).toBe(true);
    await press(el, "Stop");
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
    await press(before, "Give it back");
    await press(before, "Keep the payment");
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
    await press(el, "Mark no-show");
    expect(buttonNames(el)).toEqual(["Stop", "Mark no-show"]);
    await press(el, "Mark no-show");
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
    ["cancel-bk-acme", ["Stop", "Keep the payment", "Give it back"]],
    ["no-show-bk-acme", ["Stop", "Mark no-show"]],
  ])("%s stacks full width, Stop on top, before and after a refusal", async (opener, names) => {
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
