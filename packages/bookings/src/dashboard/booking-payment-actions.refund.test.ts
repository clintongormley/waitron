import { billSettlementMessages } from "@waitron/ui";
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
import { cleanupWidgets, mountWidget, paymentWays } from "./test-helpers.js";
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

const F3: BookingPayment = {
  ...S4,
  saleId: "sale-f3",
  documentSaleId: "sale-f3",
  invoiceNumber: "F/3",
  total: "1000.00",
  left: "1000.00",
  kind: "full",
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
  tableName: null,
  tabId: null,
  status: "booked",
  payments: [S4],
};

const NOTHING_EMAILED: CloseAnswer = {
  correctives: [{ saleId: "sale-s4", invoiceNumber: "R/7", emailed: false }],
};
const REFUNDED_S4: BookingPayment = {
  ...S4,
  waiting: false,
  left: null,
  outcome: {
    kind: "given_back",
    on: "2026-12-14",
    place: { name: "Bar", opening: "done" as const },
  },
};

function stubApi(bookings: Booking[], overrides: Partial<BookingApi> = {}): BookingApi {
  return {
    readPaymentDelivery: async () => ({ drawers: [] }),
    listTables: vi.fn().mockResolvedValue([]),
    listBookings: vi.fn().mockResolvedValue(bookings),
    refundBookingPayment: vi.fn().mockResolvedValue(NOTHING_EMAILED),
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
  localStorage.removeItem("waitron-dashboard-document-printer:drawer");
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

  it("the phone's ⋮ lists 'Refund €40.00 advance payment…' above that payment's Email item, and it opens the dialog", async () => {
    const el = await mount(stubApi([{ ...ANA, status: "seated", payments: [S4, F3] }]));
    await page.viewport(390, 900);
    await page.getByRole("button", { name: "Booking actions: Ana Lopez" }).click();
    const items = [
      ...el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!.querySelectorAll("wt-button"),
    ].filter((b) => /^(Refund|Email)/.test(b.textContent!.trim()));
    expect(items[0]!.getAttribute("icon")).toBe("menu-undo");
    expect(items.map((b) => b.textContent!.trim())).toEqual([
      "Refund €40.00 advance payment…",
      "Email Receipt S/4…",
      "Refund €1,000.00 advance payment…",
      "Email Full invoice F/3…",
    ]);
    const item = page.getByRole("button", { name: "Refund €40.00 advance payment…" });
    await expect.element(item).toBeVisible();
    await userEvent.click(item);
    await flush(el);
    expect(openDialog(el)?.heading).toBe("Refund advance payment");
  });
});

describe("a completed booking with a stored card return", () => {
  const payment: BookingPayment = {
    ...S4,
    place: "card",
    waiting: false,
    left: null,
    cardReturns: [{ amount: "40.00", on: "2026-12-30" }],
    correctionDue: [{ amount: "40.00", on: "2026-12-30" }],
  };
  const booking: Booking = { ...ANA, status: "completed", payments: [payment] };

  it.each(["cancelled", "no_show"] as const)("offers the correction after %s", async (status) => {
    const el = await mount(stubApi([{ ...booking, status }]));
    expect(rowButtons(el, S4.saleId)).toContain("Issue corrected receipt…");
  });

  it("issues only the correction for the amount already returned, without reading drawers", async () => {
    const api = stubApi([booking], { readPaymentDelivery: vi.fn() });
    const el = await mount(api);
    expect(rowButtons(el, S4.saleId)).toEqual(["Issue corrected receipt…", "Email"]);
    const state = el.shadowRoot!.querySelector('[data-test="payment-state"]');
    expect(state?.textContent).toBe("Refunded to the card · 30 Dec 2026");
    await openRefund(el);
    expect(openDialog(el)?.heading).toBe("Issue corrected receipt");
    expect(openDialog(el)!.textContent).toContain("30\u00a0Dec\u00a02026");
    expect(text(el)).toContain(
      "SumUp shows €40.00 already refunded on 30 Dec 2026. No more money goes back.",
    );
    expect(names(el)).toEqual(["Back", "Issue corrected receipt"]);
    await press(el, "Issue corrected receipt");
    expect(api.refundBookingPayment).toHaveBeenCalledExactlyOnceWith(ANA.id, S4.saleId, {
      place: "already_returned",
      amount: "40.00",
      invoiceNumber: "S/4",
    });
    expect(api.readPaymentDelivery).not.toHaveBeenCalled();
    expect(openDialog(el)).toBeNull();
  });

  it("asks to sign in to issue the receipt, without asking for a cash refund", async () => {
    const signIn = vi.fn<DashboardPermissionContinuation["signIn"]>().mockResolvedValue("stopped");
    const api = stubApi([booking], {
      refundBookingPayment: vi.fn().mockRejectedValue({
        code: "authorization.not_permitted",
        params: { permission: "sale.rectify" },
      }),
    });
    const el = await mount(api, {
      signIn,
      takeHandOver: () => undefined,
      subscribe: () => () => {},
      snapshot: () => ({ accountGeneration: 1, authenticated: true, permissions: [] }),
    });
    await openRefund(el);
    await press(el, "Issue corrected receipt");
    await press(el, "Issue corrected receipt");
    expect(signIn.mock.calls[0]![0].permission).toBe("sale.rectify");
    expect(signIn.mock.calls[0]![0].title).toBe("permission_sign_in.correct_ticket");
  });

  it("opens from the phone menu and reports an invoice already corrected elsewhere", async () => {
    const cardReturns = [
      { amount: "10.00", on: "2026-12-29" },
      { amount: "30.00", on: "2026-12-30" },
    ];
    const invoice: BookingPayment = {
      ...payment,
      kind: "full",
      cardReturns,
      correctionDue: cardReturns,
    };
    const api = stubApi([{ ...booking, payments: [invoice] }], {
      refundBookingPayment: vi.fn().mockRejectedValue({ code: "advance.not_waiting" }),
    });
    const el = await mount(api);
    await page.viewport(390, 900);
    await page.getByRole("button", { name: "Booking actions: Ana Lopez" }).click();
    const menu = el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    expect(menu.querySelector('wt-button[icon="menu-bill"]')?.textContent?.trim()).toBe(
      "Issue corrected invoice…",
    );
    await page.getByRole("button", { name: "Issue corrected invoice…" }).click();
    expect(text(el)).toContain("SumUp shows €40.00 already refunded. No more money goes back.");
    await press(el, "Issue corrected invoice");
    expect(openDialog(el)).toBeNull();
    expect(api.listBookings).toHaveBeenCalledTimes(2);
    expect(listRefusal(el)?.message).toBe("The corrected invoice has already been issued.");
  });
});

describe("the refund dialog", () => {
  const bar = { id: "bar", name: "Bar", opening: "done" as const };
  const originalCard = { tenderId: "t4", last4: null };
  const payment = { ...S4, place: "card" as const, originalCard };
  it.each([
    [
      "give_back.refund_failed",
      "SumUp refused the refund. The card provider cannot refund this yet.",
    ],
    ["tender.refunded_elsewhere", "SumUp shows €12.00 already refunded."],
    ["bill.refund_confirmed", "SumUp confirmed the refund of €12.00."],
    ["bill.refund_not_sent", "SumUp did not answer, so the card refund was not sent."],
  ])("shows the reader's answer on Refund for %s", async (code, message) => {
    const params =
      code === "give_back.refund_failed"
        ? { refusalReason: "provider_balance_unavailable" }
        : { provider: "sumup", money: "12.00" };
    const refundBookingPayment = vi.fn().mockRejectedValue({ code, params });
    const el = await mount(stubApi([{ ...ANA, payments: [payment] }], { refundBookingPayment }));
    await openRefund(el);
    await press(el, "Refund €40.00");
    expect(await refusalLine(el)).toBe(message);
  });

  it("Check again shows what already went back even after the list refreshes", async () => {
    const pending = { ...S4, place: "card" as const, pendingRefund: { id: "r4", amount: "40.00" } };
    const api = stubApi([{ ...ANA, payments: [pending] }], {
      checkRefund: vi.fn().mockResolvedValue({ outcome: "failed", returned: "12.00" }),
    });
    const el = await mount(api);
    vi.mocked(api.listBookings).mockResolvedValue([{ ...ANA, payments: [S4] }]);
    await page.viewport(390, 900);
    await page.getByRole("button", { name: "Booking actions: Ana Lopez" }).click();
    const menu = el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
    const check = [...menu.querySelectorAll("wt-button")].find((b) =>
      b.textContent!.includes("Check again"),
    )!;
    expect.soft(check.getAttribute("icon")).toBe("menu-retry");
    check.click();
    await page.viewport(1280, 900);
    await vi.waitFor(() => expect(rowButtons(el, "sale-s4")).toEqual(["Refund…", "Email"]));
    expect(listRefusal(el)?.message).toBe("SumUp shows €12.00 already refunded.");
  });

  it("checks only the pending refund and still offers the declined payment separately", async () => {
    registerCodeMessages(billSettlementMessages);
    const pending = {
      ...S4,
      place: "card" as const,
      cardLast4: "0042",
      pendingRefund: { id: "r4", amount: "10.00" },
    };
    const declined = {
      ...F3,
      place: "card" as const,
      refundFailed: true,
      originalCard: { tenderId: "t3", last4: "1234" },
    };
    const api = stubApi([{ ...ANA, payments: [pending, declined] }], {
      checkRefund: vi.fn().mockResolvedValue({ outcome: "completed" }),
    });
    const el = await mount(api);
    const rows = el.shadowRoot!.querySelectorAll(".payment");
    expect.soft(rows[0]!.textContent).toContain("Refund to the card · No answer yet");
    expect(rows[0]!.textContent).toContain("card ending 0042");
    expect(rows[0]!.textContent).toContain("€10.00");
    expect.soft(rows[1]!.textContent).toContain("Refund to the card · Did not go through");
    expect(rowButtons(el, "sale-s4")).toEqual(["Check again", "Email"]);
    expect(rowButtons(el, "sale-f3")).toEqual(["Refund…", "Email"]);
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="cancel-bk-ana"]')!.click();
    await flush(el);
    const waiting = "A card refund of this payment is still waiting for the card company's answer.";
    expect(openDialog(el)).toBeNull();
    expect(listRefusal(el)?.message).toBe(waiting);
    vi.mocked(api.checkRefund).mockRejectedValueOnce({ code: "tender.refund_outcome_unconfirmed" });
    await openRefund(el);
    expect(listRefusal(el)?.message).toBe(waiting);
    expect(rows[1]!.textContent).toContain("card ending 1234");
    vi.mocked(api.listBookings).mockResolvedValue([
      { ...ANA, payments: [{ ...S4, left: "30.00" }, declined] },
    ]);
    await openRefund(el);
    expect(api.checkRefund).toHaveBeenCalledWith("r4");
    expect(api.refundBookingPayment).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(rowButtons(el, "sale-s4")).toEqual(["Refund…", "Email"]));
  });

  it("keeps the card request after a lost reply and starts a fresh one after a decline", async () => {
    const api = stubApi([{ ...ANA, payments: [payment] }]);
    const refund = vi.mocked(api.refundBookingPayment);
    refund
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce({ code: "give_back.refund_failed" });
    const el = await mount(api);
    await openRefund(el, "sale-s4");
    await press(el, "Refund €40.00");
    await press(el, "Refund €40.00");
    expect(await refusalLine(el)).toBe("SumUp refused the refund.");
    await press(el, "Refund €40.00");
    const ids = refund.mock.calls.map(([, , body]) => body.submissionId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[1]);
    expect(ids).toHaveLength(3);
  });
  it("Two cards ending 1234 each refund only the selected payment", async () => {
    const payments = [S4, F3].map((p) => ({
      ...p,
      place: "card" as const,
      originalCard: { tenderId: "t-" + p.saleId, last4: "1234" },
    }));
    const api = stubApi([{ ...ANA, payments }], {
      readPaymentDelivery: async () => paymentWays({ drawers: [bar] }),
    });
    const el = await mount(api);
    for (const [saleId, invoiceNumber, amount, label] of [
      ["sale-f3", "F/3", "1000.00", "Refund €1,000.00"],
      ["sale-s4", "S/4", "40.00", "Refund €40.00"],
    ] as const) {
      await openRefund(el, saleId);
      const ways = [...openDialog(el)!.querySelectorAll("wt-choice-tile")];
      expect(ways.map((way) => way.getAttribute("data-way"))).toEqual([
        "cash",
        "card",
        "outside_waitron",
      ]);
      expect(ways[1]!.selected).toBe(true);
      expect(ways[1]!.label).toBe("Card ending 1234");
      await press(el, label);
      expect(api.refundBookingPayment).toHaveBeenLastCalledWith("bk-ana", saleId, {
        amount,
        invoiceNumber,
        place: "card",
        tenderId: "t-" + saleId,
        submissionId: expect.any(String),
      });
      await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    }
    const calls = vi.mocked(api.refundBookingPayment).mock.calls;
    expect(new Set(calls.map(([, , body]) => body.submissionId)).size).toBe(2);
  });

  it("after the card is no longer available, the only remaining method can be confirmed", async () => {
    const payment = { ...S4, place: "card" as const };
    const api = stubApi([{ ...ANA, payments: [payment] }]);
    vi.mocked(api.listBookings).mockResolvedValueOnce([
      { ...ANA, payments: [{ ...payment, originalCard: { tenderId: "t4", last4: null } }] },
    ]);
    vi.mocked(api.refundBookingPayment).mockRejectedValueOnce({ code: "booking.payments_changed" });
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Refund €40.00");
    await vi.waitFor(() => expect(names(el)).toEqual(["Back", "Record €40.00 refunded"]));
    await press(el, "Record €40.00 refunded");
    expect(api.refundBookingPayment).toHaveBeenLastCalledWith("bk-ana", "sale-s4", {
      amount: "40.00",
      invoiceNumber: "S/4",
      place: "outside_waitron",
    });
  });

  it("does not choose a cash or outside refund for a card payment", async () => {
    const el = await mount(
      stubApi([{ ...ANA, payments: [{ ...S4, place: "card" }] }], {
        readPaymentDelivery: async () => paymentWays({ drawers: [bar] }),
      }),
    );
    await openRefund(el);
    const choices = [...openDialog(el)!.querySelectorAll("wt-choice-tile")];
    expect(choices.map((row) => row.selected)).toEqual([false, false]);
  });

  it.each([
    [S4.place, "outside_waitron", "terrace"],
    [bar, "cash", "bar"],
  ] as const)(
    "starts on the selected payment's place %j despite another payment and a remembered drawer",
    async (place, method, drawer) => {
      localStorage.setItem("waitron-dashboard-document-printer:drawer", "terrace");
      const el = await mount(
        stubApi([{ ...ANA, payments: [F3, { ...S4, place }] }], {
          readPaymentDelivery: async () =>
            paymentWays({ drawers: [bar, { id: "terrace", name: "Terrace" }] }),
        }),
      );
      await openRefund(el);
      const dialog = openDialog(el)!;
      const selected = [...dialog.querySelectorAll("wt-choice-tile")].find((row) => row.selected);
      expect(selected?.getAttribute("data-way")).toBe(method);
      expect(selected?.matches(":focus-within")).toBe(true);
      const group = dialog.querySelector("fieldset")!;
      expect(
        group.getBoundingClientRect().top -
          dialog.querySelector("p")!.getBoundingClientRect().bottom,
      ).toBeCloseTo(16, 0);
      expect(group.querySelectorAll("wt-choice-tile")).toHaveLength(2);
      if (method === "outside_waitron") {
        dialog.querySelector<HTMLElement>("[data-way=cash]")!.click();
        await flush(el);
      }
      expect(dialog.querySelector("wt-combobox")!.value).toBe(drawer);
    },
  );

  it("names the advance payment, says what to refund to whom, the outside source, and has Back at the left and one teal confirmation at the right", async () => {
    const el = await mount(stubApi([{ ...ANA, payments: [{ ...S4, correctiveGoes: "email" }] }]));
    await openRefund(el);
    const dialog = openDialog(el)!;
    expect(dialog.heading).toBe("Refund advance payment");
    expect(dialog.getAttribute("size")).toBe("compact");
    expect(text(el)).toContain("Refund €40.00 to Ana Lopez.");
    expect(text(el)).not.toContain("The corrected receipt will be emailed to the customer.");
    expect(text(el)).not.toContain("Find a bill");
    expect(text(el)).toContain("Outside Waitron");
    expect(dialog.querySelector("p[data-way]")?.textContent).toBe("Outside Waitron");
    expect(names(el)).toEqual(["Back", "Record €40.00 refunded"]);
    const [back, cash] = buttons(el);
    expect(back!.getAttribute("slot")).toBe("cancel");
    expect(cash!.variant).toBe("primary");
    expect(cash!.getBoundingClientRect().left).toBeGreaterThan(back!.getBoundingClientRect().right);
  });

  it("names an advance payment by its kind, without a delivery explanation", async () => {
    const el = await mount(
      stubApi([
        { ...ANA, payments: [S4, { ...F3, correctiveGoes: { kind: "print", printer: "Office" } }] },
      ]),
    );
    await openRefund(el, "sale-f3");
    expect(openDialog(el)!.heading).toBe("Refund advance payment");
    expect(text(el)).toContain("Refund €1,000.00 to Ana Lopez.");
    expect(text(el)).not.toContain("The corrected invoice prints on Office.");
    expect(text(el)).not.toContain("€40.00");
  });

  it("is in the venue's language", async () => {
    setLocale("es");
    const el = await mount(stubApi([ANA]));
    await openRefund(el);
    const words = BOOKINGS_STRINGS.es;
    expect(openDialog(el)!.heading).toBe(words["payment.refund_heading_advance"]);
    const amount = formatMoney("40.00", "es");
    expect(openDialog(el)!.querySelector("p")!.textContent!.trim()).toBe(
      words["payment.refund_to"].replace("{left}", amount).replace("{name}", "Ana Lopez"),
    );
    expect(names(el)).toEqual([
      words["action.back"],
      words["payment.refund_outside"].replace("{amount}", amount),
    ]);
  });

  it("Cash refund sends what is left and the document number, then the row reads 'Refunded from Bar drawer'", async () => {
    const api = stubApi([ANA], {
      readPaymentDelivery: async () => paymentWays({ drawers: [bar] }),
    });
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([ANA])
      .mockResolvedValue([{ ...ANA, payments: [REFUNDED_S4] }]);
    const el = await mount(api);
    await openRefund(el);
    await page.getByRole("textbox", { name: "Note" }).fill("Transfer");
    await page.getByRole("button", { name: "Cash", exact: true }).click();
    expect(openDialog(el)!.querySelector("wt-combobox")!.value).toBe("bar");
    await press(el, "Refund €40.00");
    expect(api.refundBookingPayment).toHaveBeenCalledExactlyOnceWith("bk-ana", "sale-s4", {
      amount: "40.00",
      invoiceNumber: "S/4",
      place: "bar",
    });
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector('[data-test="payment-state"]')?.textContent).toBe(
        "Refunded from Bar drawer · 14 Dec 2026",
      ),
    );
    expect(rowButtons(el, "sale-s4")).toEqual(["Email"]);
  });

  it("gives back only what is left of a partly corrected payment: €25.00 left, the button says €25.00", async () => {
    const api = stubApi([{ ...ANA, payments: [{ ...S4, left: "25.00" }] }]);
    const el = await mount(api);
    await openRefund(el);
    expect(text(el)).toContain("Refund €25.00 to Ana Lopez.");
    expect(names(el)).toEqual(["Back", "Record €25.00 refunded"]);
    await press(el, "Record €25.00 refunded");
    expect(api.refundBookingPayment).toHaveBeenCalledWith("bk-ana", "sale-s4", {
      amount: "25.00",
      invoiceNumber: "S/4",
      place: "outside_waitron",
    });
  });

  it("Back sends nothing", async () => {
    const api = stubApi([ANA]);
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Back");
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    expect(api.refundBookingPayment).not.toHaveBeenCalled();
  });

  it("shows Cash refund as sending and holds Back while it is sent", async () => {
    const api = stubApi([ANA], {
      refundBookingPayment: vi.fn().mockReturnValue(new Promise<CloseAnswer>(() => {})),
    });
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Record €40.00 refunded");
    const [back, cash] = buttons(el);
    expect(cash!.loading).toBe(true);
    expect(back!.disabled).toBe(true);
    await press(el, "Record €40.00 refunded");
    expect(api.refundBookingPayment).toHaveBeenCalledOnce();
  });
});

describe("a refund refused", () => {
  it("retries a failed drawer read and focuses the missing choice", async () => {
    const readPaymentDelivery = vi
      .fn()
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue({ drawers: [{ id: "bar", name: "Bar" }] });
    localStorage.setItem("waitron-dashboard-document-printer:drawer", "bar");
    const place = { id: "gone", name: "Old", opening: "done" as const };
    const el = await mount(
      stubApi([{ ...ANA, payments: [{ ...S4, place }] }], { readPaymentDelivery }),
    );
    await openRefund(el);
    await page.getByRole("button", { name: "Try again" }).click();
    await press(el, "Refund €40.00");
    const field = openDialog(el)!.querySelector("wt-combobox")!;
    expect(field.error).toBe("");
    expect(field.invalid).toBe(true);
    expect(field.matches(":focus-within")).toBe(true);
    expect(buttons(el).at(-1)!.disabled).toBe(true);
    await page.getByRole("combobox").click();
    await page.getByRole("option", { name: "Bar drawer" }).click();
    expect(buttons(el).at(-1)!.disabled).toBe(false);
  });

  it("clears a lost drawer and keeps Outside Waitron available", async () => {
    const api = stubApi([ANA], {
      readPaymentDelivery: vi
        .fn()
        .mockResolvedValue({ drawers: [{ id: "terrace", name: "Terrace" }] }),
      refundBookingPayment: vi
        .fn()
        .mockRejectedValueOnce({ code: "drawer.assignment_changed" })
        .mockResolvedValue(NOTHING_EMAILED),
    });
    const el = await mount(api);
    await openRefund(el);
    await page.getByRole("button", { name: "Cash", exact: true }).click();
    await press(el, "Refund €40.00");
    expect(openDialog(el)!.querySelector("wt-combobox")).toBeNull();
    expect(await refusalLine(el)).toBe("That drawer is unavailable.");
    expect(openDialog(el)!.querySelector("wt-input")!.matches(":focus-within")).toBe(true);
    await press(el, "Record €40.00 refunded");
    expect(api.refundBookingPayment).toHaveBeenLastCalledWith("bk-ana", "sale-s4", {
      amount: "40.00",
      invoiceNumber: "S/4",
      place: "outside_waitron",
    });
  });
  it("advance.not_waiting closes the dialog, shows the floating red box and reads the list again", async () => {
    const api = stubApi([ANA], {
      refundBookingPayment: vi.fn().mockRejectedValue({ code: "advance.not_waiting" }),
    });
    const el = await mount(api);
    expect(api.listBookings).toHaveBeenCalledOnce();
    await openRefund(el);
    await press(el, "Record €40.00 refunded");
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
    const refundBookingPayment = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockResolvedValue(NOTHING_EMAILED);
    const api = stubApi([{ ...ANA, payments: [S4, S5] }], { refundBookingPayment });
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([{ ...ANA, payments: [S4, S5] }])
      .mockResolvedValue([{ ...ANA, payments: [{ ...S4, left: "25.00" }, S5] }]);
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Record €40.00 refunded");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(names(el)).toEqual(["Back", "Record €25.00 refunded"]));
    expect(text(el)).toContain("Refund €25.00 to Ana Lopez.");
    expect(text(el)).not.toContain("€60.00");
    expect(await refusalLine(el)).toBe(
      "This booking's payments changed after they were shown, so that change can't be made.",
    );
    await press(el, "Record €25.00 refunded");
    expect(refundBookingPayment).toHaveBeenLastCalledWith("bk-ana", "sale-s4", {
      amount: "25.00",
      invoiceNumber: "S/4",
      place: "outside_waitron",
    });
  });

  it("booking.payments_changed when the payment no longer waits closes the dialog with the red box, though another still waits", async () => {
    const api = stubApi([{ ...ANA, payments: [S4, F3] }], {
      refundBookingPayment: vi.fn().mockRejectedValue(changed),
    });
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([{ ...ANA, payments: [S4, F3] }])
      .mockResolvedValue([{ ...ANA, payments: [REFUNDED_S4, F3] }]);
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Record €40.00 refunded");
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await vi.waitFor(() =>
      expect(listRefusal(el)?.message).toBe(
        "This payment has already been used, kept or refunded.",
      ),
    );
  });

  it("booking.payments_changed when the payment no longer waits reads the list once, not again for the drop", async () => {
    const api = stubApi([ANA], {
      refundBookingPayment: vi.fn().mockRejectedValue(changed),
    });
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([ANA])
      .mockResolvedValue([{ ...ANA, payments: [REFUNDED_S4] }]);
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Record €40.00 refunded");
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await vi.waitFor(() => expect(listRefusal(el)).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 100));
    await flush(el);
    expect(api.listBookings).toHaveBeenCalledTimes(2);
  });

  function signingIn(replace?: () => void) {
    const carried = new Map<string, unknown>();
    const signIn = vi.fn<DashboardPermissionContinuation["signIn"]>(async ({ handOver }) => {
      replace?.();
      if (handOver) carried.set(handOver.key, handOver.value);
      return "signed-in";
    });
    const auth: DashboardPermissionContinuation = {
      snapshot: () => ({ accountGeneration: 1, authenticated: true, permissions: [] }),
      subscribe: () => () => {},
      signIn,
      takeHandOver: (key) => {
        const value = carried.get(key);
        carried.delete(key);
        return value;
      },
    };
    return { auth, signIn };
  }
  it.each([true, false])("Check again resumes after sign-in (replace page %s)", async (replace) => {
    const pending = { ...S4, pendingRefund: { id: "r4", amount: "40.00" } };
    const denied = { code: "authorization.not_permitted", params: { permission: "sale.refund" } };
    const checkRefund = vi
      .fn()
      .mockRejectedValueOnce(denied)
      .mockResolvedValue({ outcome: "failed", returned: "12.00" });
    const api = stubApi([{ ...ANA, payments: [pending] }], { checkRefund });
    const { auth, signIn } = signingIn(replace ? () => el.remove() : undefined);
    let el = await mount(api, auth);
    await openRefund(el);
    if (replace) el = await mount(api, auth);
    expect(signIn.mock.calls[0]?.[0]).toMatchObject({
      permission: "sale.refund",
      title: "permission_sign_in.check_payment",
    });
    expect(checkRefund.mock.calls).toEqual([["r4"], ["r4"]]);
    expect(listRefusal(el)?.message).toBe("SumUp shows €12.00 already refunded.");
  });

  it("a permission refusal keeps the button, and the next press signs in in place, then sends", async () => {
    registerCodeMessages({
      "authorization.not_permitted": { en: "You don't have permission to do that.", es: "" },
    });
    const refundBookingPayment = vi
      .fn()
      .mockRejectedValueOnce({
        code: "authorization.not_permitted",
        params: { permission: "sale.rectify" },
      })
      .mockResolvedValue(NOTHING_EMAILED);
    const { auth, signIn } = signingIn();
    const el = await mount(stubApi([ANA], { refundBookingPayment }), auth);
    await openRefund(el);
    await page.getByRole("textbox", { name: "Note" }).fill("  Transfer 23  ");
    await userEvent.keyboard("{Enter}");
    expect(await refusalLine(el)).toBe("You don't have permission to do that.");
    expect(names(el)).toEqual(["Back", "Record €40.00 refunded"]);
    expect(signIn).not.toHaveBeenCalled();

    await press(el, "Record €40.00 refunded");
    await vi.waitFor(() => expect(refundBookingPayment).toHaveBeenCalledTimes(2));
    expect(signIn).toHaveBeenCalledOnce();
    expect(signIn.mock.calls[0]![0].permission).toBe("sale.rectify");
    expect(refundBookingPayment).toHaveBeenLastCalledWith("bk-ana", "sale-s4", {
      amount: "40.00",
      invoiceNumber: "S/4",
      place: "outside_waitron",
      note: "Transfer 23",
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
    await press(el, "Record €40.00 refunded");
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(listRefusal(el)?.message).toBe("Corrected receipt R/7 for Ana Lopez: not sent");
  });

  it("that went shows nothing", async () => {
    const api = stubApi([{ ...ANA, payments: [{ ...S4, correctiveGoes: "email" }] }], {
      refundBookingPayment: vi.fn().mockResolvedValue({
        correctives: [{ saleId: "sale-s4", invoiceNumber: "R/7", emailed: true }],
      }),
    });
    const el = await mount(api);
    await openRefund(el);
    await press(el, "Record €40.00 refunded");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(listRefusal(el)).toBeNull();
  });
});

it("shows a stored card return and the amount kept on separate lines", async () => {
  const payment: BookingPayment = {
    ...S4,
    place: "card",
    waiting: false,
    left: null,
    cardReturns: [{ amount: "10.00", on: "2026-12-13" }],
    outcomeAmount: "30.00",
    outcome: { kind: "kept", on: "2026-12-14" },
  };
  const el = await mount(stubApi([{ ...ANA, payments: [payment] }]));
  expect(
    [...el.shadowRoot!.querySelectorAll('[data-test="payment-state"]')].map(
      (line) => line.textContent,
    ),
  ).toEqual(["Refunded to the card · 13 Dec 2026 · €10.00", "Kept by the restaurant · €30.00"]);
});
