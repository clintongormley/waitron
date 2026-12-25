import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { WtBanner } from "@waitron/ui/src/components/wt-banner.js";
import type { WtFormActions } from "@waitron/ui/src/components/wt-form-actions.js";
import {
  currentLocale,
  LiveData,
  registerCodeMessages,
  setLocale,
  type DashboardPermissionContinuation,
} from "@waitron/dashboard-kit";
import { formatMoney } from "@waitron/shared";
import { applyTokens } from "@waitron/ui";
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

const NOTHING_CREDITED: CloseAnswer = { correctives: [] };
/** The number each corrective is filed under, as core answers it. */
const CORRECTIVE_NUMBER: Record<string, string> = {
  "sale-s4": "R/7",
  "sale-f2": "FR/3",
  "sale-s6": "R/8",
};

function stubApi(bookings: Booking[], overrides: Partial<BookingApi> = {}): BookingApi {
  return {
    listTables: vi.fn().mockResolvedValue([]),
    listBookings: vi.fn().mockResolvedValue(bookings),
    markNoShow: vi.fn().mockResolvedValue(NOTHING_CREDITED),
    cancelBooking: vi.fn().mockResolvedValue(NOTHING_CREDITED),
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
    ?.shadowRoot!.querySelector("wt-modal");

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

  it("no-show with one names the guest and the deposit, and offers Keep and Cash refund, then Back", async () => {
    const api = stubApi([ACME]);
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    const open = openDialog(el)!;
    expect(open).not.toBeNull();
    expect(open.heading).toBe("Mark Acme SL as a no-show?");
    expect(open.textContent!.replace(/\s+/g, " ")).toContain("Acme SL paid a €40.00 deposit.");
    expect(buttonNames(el)).toEqual(["Keep €40.00", "Cash refund €40.00", "Back"]);
    expect(api.markNoShow).not.toHaveBeenCalled();

    await press(el, "Back");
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
    expect(es["action.back"]).toBe("Volver");
    expect(buttonNames(el)).toEqual([
      fill(es["payment.keep"]),
      fill(es["payment.cash_refund"]),
      es["action.back"],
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
      `Keep ${/€\d+\.\d\d/.exec(sentence)![0]}`,
      `Cash refund ${/€\d+\.\d\d/.exec(sentence)![0]}`,
      "Back",
    ]);
  });

  it("counts what a partly corrected payment still holds, not what it first took", async () => {
    const el = await mount(stubApi([{ ...ACME, payments: [{ ...S4, left: "25.00" }] }]));
    await click(el, "no-show-bk-acme");
    const text = openDialog(el)!.textContent!.replace(/\s+/g, " ");
    expect(text).toContain("Acme SL paid a €40.00 deposit; €25.00 of it is left.");
    expect(text).not.toContain("paid a €25.00");
    expect(buttonNames(el)).toEqual(["Keep €25.00", "Cash refund €25.00", "Back"]);
  });

  it.each([
    [
      [{ ...S4, purpose: "advance" as const, left: "25.00" }],
      "Acme SL made a €40.00 advance payment; €25.00 of it is left.",
    ],
    [[{ ...S4, left: "25.00" }, ADVANCE], "Acme SL paid €60.00; €45.00 of it is left."],
  ])("names what a partly corrected payment leaves by its kind (%#)", async (payments, line) => {
    const el = await mount(stubApi([{ ...ACME, payments }]));
    await click(el, "no-show-bk-acme");
    expect(openDialog(el)!.textContent!.replace(/\s+/g, " ")).toContain(line);
  });

  it("names a partly corrected payment's two amounts in the venue's language", async () => {
    setLocale("es");
    const el = await mount(stubApi([{ ...ACME, payments: [{ ...S4, left: "25.00" }] }]));
    await click(el, "no-show-bk-acme");
    const sentence = BOOKINGS_STRINGS.es["payment.paid_deposit_left"]
      .replace("{name}", "Acme SL")
      .replace("{paid}", formatMoney("40.00", "es"))
      .replace("{left}", formatMoney("25.00", "es"));
    expect(sentence).not.toContain("{");
    expect(openDialog(el)!.textContent!.replace(/\s+/g, " ")).toContain(
      sentence.replace(/\s+/g, " "),
    );
  });

  const quiet = (el: BookingsScreen) =>
    openDialog(el)!.querySelector("p.quiet")?.textContent?.trim();
  const FULL: BookingPayment = { ...ADVANCE, kind: "full", invoiceNumber: "F/2" };

  it.each([
    [
      [{ ...S4, correctiveGoes: "email" as const }],
      "The corrected receipt will be emailed to the customer.",
    ],
    [
      [{ ...FULL, correctiveGoes: "email" as const }],
      "The corrected invoice will be emailed to the customer.",
    ],
    [
      [
        { ...S4, correctiveGoes: "email" as const },
        { ...ADVANCE, correctiveGoes: "email" as const },
      ],
      "The corrected receipt will be emailed to the customer.",
    ],
    [
      [
        { ...S4, correctiveGoes: "email" as const },
        { ...FULL, correctiveGoes: "email" as const },
      ],
      "The corrected receipt and invoice will be emailed to the customer.",
    ],
  ])("says once how the corrected document reaches the guest (%#)", async (payments, line) => {
    const el = await mount(stubApi([{ ...ACME, payments }]));
    await click(el, "no-show-bk-acme");
    expect(quiet(el)).toBe(line);
    expect(openDialog(el)!.querySelectorAll("p")).toHaveLength(2);
  });

  it.each([[[S4]], [[FULL]], [[S4, FULL]]])(
    "says nothing of a corrected document that neither prints nor is emailed (%#)",
    async (payments) => {
      const el = await mount(stubApi([{ ...ACME, payments }]));
      await click(el, "no-show-bk-acme");
      expect(openDialog(el)!.querySelectorAll("p")).toHaveLength(1);
      expect(quiet(el)).toBeUndefined();
      expect(openDialog(el)!.textContent).not.toContain("Find a bill");
    },
  );

  const BAR = { kind: "print", printer: "Bar receipts" } as const;
  const OFFICE = { kind: "print", printer: "Office" } as const;
  const quietLines = (el: BookingsScreen) =>
    [...openDialog(el)!.querySelectorAll("p.quiet")].map((p) => p.textContent!.trim());

  it.each([
    [[{ ...S4, correctiveGoes: BAR }], ["The corrected receipt prints on Bar receipts."]],
    [[{ ...FULL, correctiveGoes: OFFICE }], ["The corrected invoice prints on Office."]],
    [
      [
        { ...S4, correctiveGoes: BAR },
        { ...ADVANCE, correctiveGoes: BAR },
      ],
      ["The corrected receipt prints on Bar receipts."],
    ],
    [
      [
        { ...S4, correctiveGoes: BAR },
        { ...FULL, correctiveGoes: OFFICE },
      ],
      ["The corrected receipt prints on Bar receipts.", "The corrected invoice prints on Office."],
    ],
    [
      [
        { ...S4, correctiveGoes: BAR },
        { ...FULL, correctiveGoes: BAR },
      ],
      [
        "The corrected receipt prints on Bar receipts.",
        "The corrected invoice prints on Bar receipts.",
      ],
    ],
    [
      [
        { ...FULL, correctiveGoes: BAR },
        { ...S4, correctiveGoes: BAR },
      ],
      [
        "The corrected receipt prints on Bar receipts.",
        "The corrected invoice prints on Bar receipts.",
      ],
    ],
    [[{ ...S4, correctiveGoes: BAR }, ADVANCE], ["A corrected receipt prints on Bar receipts."]],
    [
      [
        { ...S4, correctiveGoes: "email" as const },
        { ...FULL, correctiveGoes: OFFICE },
      ],
      [
        "The corrected invoice prints on Office.",
        "The corrected receipt will be emailed to the customer.",
      ],
    ],
    [
      [{ ...S4, correctiveGoes: "email" as const }, ADVANCE],
      ["A corrected receipt will be emailed to the customer."],
    ],
    [
      [
        { ...S4, correctiveGoes: BAR },
        { ...ADVANCE, correctiveGoes: "email" as const },
      ],
      [
        "A corrected receipt prints on Bar receipts.",
        "A corrected receipt will be emailed to the customer.",
      ],
    ],
    [
      [
        { ...FULL, correctiveGoes: OFFICE },
        { ...FULL, saleId: "sale-f3", documentSaleId: "sale-f3" },
      ],
      ["A corrected invoice prints on Office."],
    ],
    [
      [
        { ...S4, correctiveGoes: BAR },
        ADVANCE,
        { ...FULL, saleId: "sale-f3", documentSaleId: "sale-f3" },
      ],
      ["A corrected receipt prints on Bar receipts."],
    ],
    [
      [
        { ...FULL, saleId: "sale-f2", documentSaleId: "sale-f2", correctiveGoes: OFFICE },
        ADVANCE,
        { ...FULL, saleId: "sale-f3", documentSaleId: "sale-f3" },
      ],
      ["A corrected invoice prints on Office."],
    ],
    [
      [{ ...S4, correctiveGoes: "email" as const }, FULL],
      ["The corrected receipt will be emailed to the customer."],
    ],
    [
      [
        { ...S4, correctiveGoes: "email" as const },
        { ...FULL, saleId: "sale-f3", documentSaleId: "sale-f3", correctiveGoes: OFFICE },
        ADVANCE,
      ],
      [
        "The corrected invoice prints on Office.",
        "A corrected receipt will be emailed to the customer.",
      ],
    ],
    [
      [
        { ...FULL, correctiveGoes: OFFICE },
        { ...FULL, saleId: "sale-f3", documentSaleId: "sale-f3", correctiveGoes: "email" as const },
      ],
      [
        "A corrected invoice prints on Office.",
        "A corrected invoice will be emailed to the customer.",
      ],
    ],
    [
      [
        { ...S4, correctiveGoes: BAR },
        { ...FULL, saleId: "sale-f2", documentSaleId: "sale-f2", correctiveGoes: OFFICE },
        { ...ADVANCE, correctiveGoes: "email" as const },
        { ...FULL, saleId: "sale-f3", documentSaleId: "sale-f3", correctiveGoes: "email" as const },
      ],
      [
        "A corrected receipt prints on Bar receipts.",
        "A corrected invoice prints on Office.",
        "A corrected receipt and a corrected invoice will be emailed to the customer.",
      ],
    ],
    [
      [
        { ...S4, correctiveGoes: "email" as const },
        { ...FULL, saleId: "sale-f2", documentSaleId: "sale-f2", correctiveGoes: "email" as const },
        ADVANCE,
      ],
      ["A corrected receipt and the corrected invoice will be emailed to the customer."],
    ],
    [
      [
        { ...S4, correctiveGoes: "email" as const },
        { ...FULL, saleId: "sale-f2", documentSaleId: "sale-f2", correctiveGoes: "email" as const },
        { ...FULL, saleId: "sale-f3", documentSaleId: "sale-f3" },
      ],
      ["The corrected receipt and a corrected invoice will be emailed to the customer."],
    ],
    [
      [
        { ...S4, correctiveGoes: BAR },
        { ...FULL, saleId: "sale-f2", documentSaleId: "sale-f2", correctiveGoes: "email" as const },
        ADVANCE,
      ],
      [
        "A corrected receipt prints on Bar receipts.",
        "The corrected invoice will be emailed to the customer.",
      ],
    ],
  ])(
    "says on which printer a corrected document prints, one line per way (%#)",
    async (payments, lines) => {
      const el = await mount(stubApi([{ ...ACME, payments }]));
      await click(el, "cancel-bk-acme");
      expect(quietLines(el)).toEqual(lines);
    },
  );

  it("names the printer in the person's language", async () => {
    setLocale("es");
    try {
      const el = await mount(stubApi([{ ...ACME, payments: [{ ...S4, correctiveGoes: BAR }] }]));
      await click(el, "no-show-bk-acme");
      const { es, en } = BOOKINGS_STRINGS;
      const line = es["payment.quiet_prints_ticket"].replace("{printer}", "Bar receipts");
      expect(quietLines(el)).toEqual([line]);
      expect(line).not.toBe(en["payment.quiet_prints_ticket"].replace("{printer}", "Bar receipts"));
    } finally {
      setLocale("en");
    }
  });

  it("says the emailed corrected document in the person's language", async () => {
    setLocale("es");
    try {
      const el = await mount(
        stubApi([{ ...ACME, payments: [{ ...S4, correctiveGoes: "email" as const }] }]),
      );
      await click(el, "no-show-bk-acme");
      const { es, en } = BOOKINGS_STRINGS;
      expect(quietLines(el)).toEqual([es["payment.quiet_emailed_ticket"]]);
      expect(es["payment.quiet_emailed_ticket"]).not.toBe(en["payment.quiet_emailed_ticket"]);
    } finally {
      setLocale("en");
    }
  });

  it("says a corrected document in the person's language when another of its kind goes nowhere", async () => {
    setLocale("es");
    try {
      const el = await mount(
        stubApi([
          {
            ...ACME,
            payments: [
              { ...S4, correctiveGoes: BAR },
              {
                ...FULL,
                saleId: "sale-f2",
                documentSaleId: "sale-f2",
                correctiveGoes: "email" as const,
              },
              ADVANCE,
            ],
          },
        ]),
      );
      await click(el, "cancel-bk-acme");
      const es = BOOKINGS_STRINGS.es;
      expect(quietLines(el)).toEqual([
        es["payment.quiet_prints_ticket_shared"].replace("{printer}", "Bar receipts"),
        es["payment.quiet_emailed_full"],
      ]);
    } finally {
      setLocale("en");
    }
  });

  it("says the emailed receipt and invoice in the person's language when only another receipt goes nowhere", async () => {
    setLocale("es");
    try {
      const el = await mount(
        stubApi([
          {
            ...ACME,
            payments: [
              { ...S4, correctiveGoes: "email" as const },
              {
                ...FULL,
                saleId: "sale-f2",
                documentSaleId: "sale-f2",
                correctiveGoes: "email" as const,
              },
              ADVANCE,
            ],
          },
        ]),
      );
      await click(el, "cancel-bk-acme");
      const es = BOOKINGS_STRINGS.es;
      expect(quietLines(el)).toEqual([es["payment.quiet_emailed_both_shared_ticket"]]);
      expect(es["payment.quiet_emailed_both_shared_ticket"]).not.toBe(
        es["payment.quiet_emailed_both_shared"],
      );
    } finally {
      setLocale("en");
    }
  });

  it("says a corrected document in the person's language when its kind goes more than one way", async () => {
    setLocale("es");
    try {
      const el = await mount(
        stubApi([
          {
            ...ACME,
            payments: [
              { ...S4, correctiveGoes: BAR },
              { ...ADVANCE, correctiveGoes: "email" as const },
            ],
          },
        ]),
      );
      await click(el, "no-show-bk-acme");
      const es = BOOKINGS_STRINGS.es;
      expect(quietLines(el)).toEqual([
        es["payment.quiet_prints_ticket_shared"].replace("{printer}", "Bar receipts"),
        es["payment.quiet_emailed_ticket_shared"],
      ]);
      expect(es["payment.quiet_prints_ticket_shared"]).not.toBe(es["payment.quiet_prints_ticket"]);
      expect(es["payment.quiet_emailed_ticket_shared"]).not.toBe(
        es["payment.quiet_emailed_ticket"],
      );
    } finally {
      setLocale("en");
    }
  });

  async function openThenRead(after: Booking): Promise<{ el: BookingsScreen; api: BookingApi }> {
    const liveData = new LiveData();
    const api = Object.assign(stubApi([{ ...ACME, payments: [{ ...S4, correctiveGoes: BAR }] }]), {
      liveData,
    });
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    expect(quietLines(el)).toEqual(["The corrected receipt prints on Bar receipts."]);
    vi.mocked(api.listBookings).mockResolvedValue([after]);
    liveData.invalidate([{ type: "settings.venue_printers" }]);
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await flush(el);
    return { el, api };
  }

  it("an open dialog names the printer the venue now chooses once the list is read again", async () => {
    const { el } = await openThenRead({
      ...ACME,
      payments: [{ ...S4, correctiveGoes: { kind: "print", printer: "Counter" } }],
    });
    expect(openDialog(el)).not.toBeNull();
    expect(quietLines(el)).toEqual(["The corrected receipt prints on Counter."]);
  });

  it("an open dialog keeps the amounts the person was shown when the list read again changes them, and sends those", async () => {
    const { el, api } = await openThenRead({
      ...ACME,
      payments: [{ ...S4, left: "25.00", correctiveGoes: { kind: "print", printer: "Counter" } }],
    });
    expect(buttonNames(el)).toEqual(["Keep €40.00", "Cash refund €40.00", "Back"]);
    expect(openDialog(el)!.textContent!).not.toContain("€25.00");
    await press(el, "Keep €40.00");
    expect(api.markNoShow).toHaveBeenCalledWith("bk-acme", {
      payments: [S4_NAMED],
      deposit: "keep",
    });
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
    "cancel offers Keep and Cash refund, then Back, and sends the choice (%s)",
    async (name, deposit) => {
      const api = stubApi([ACME]);
      const el = await mount(api);
      await click(el, "cancel-bk-acme");
      expect(openDialog(el)!.heading).toBe("Cancel Acme SL's booking?");
      expect(buttonNames(el)).toEqual(["Keep €40.00", "Cash refund €40.00", "Back"]);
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

  it("cancel's Back sends nothing", async () => {
    const api = stubApi([ACME]);
    const el = await mount(api);
    await click(el, "cancel-bk-acme");
    await press(el, "Back");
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
      expect(buttonNames(el)).toEqual(["Keep €40.00", "Cash refund €40.00", "Back"]);
      expect(el.shadowRoot!.querySelector('[data-test="no-show-bk-acme"]')).not.toBeNull();
      expect(el.shadowRoot!.querySelector('[data-test="cancel-bk-acme"]')).not.toBeNull();
    },
  );
});

describe("sending a choice", () => {
  const pending = () => vi.fn().mockReturnValue(new Promise<CloseAnswer>(() => {}));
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
    expect(button(el, "Back").disabled).toBe(true);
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
    const cancelBooking = vi
      .fn()
      .mockRejectedValueOnce(changed)
      .mockResolvedValue(NOTHING_CREDITED);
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
    expect(buttonNames(el)).toEqual(["Keep €60.00", "Cash refund €60.00", "Back"]);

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
    const markNoShow = vi.fn().mockRejectedValueOnce(changed).mockResolvedValue(NOTHING_CREDITED);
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
      .mockImplementationOnce(
        () => new Promise<CloseAnswer>((resolve) => (sent = () => resolve(NOTHING_CREDITED))),
      );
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

  it("a read again of the first day that lands after the screen moved to another day shows no refusal there", async () => {
    let reread!: (bookings: Booking[]) => void;
    const api = stubApi([ACME], { markNoShow: vi.fn().mockRejectedValue(changed) });
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([ACME])
      .mockImplementationOnce(() => new Promise((resolve) => (reread = resolve)))
      .mockResolvedValue([{ ...ACME, id: "bk-other", contactName: "Other Guest", payments: [] }]);
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    el.shadowRoot!.querySelector("[data-test=booking-date-picker]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "2026-12-15" } }),
    );
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Other Guest"));
    expect(openDialog(el)).not.toBeNull();
    reread([{ ...ACME, payments: [{ ...S4, waiting: false, left: null }] }]);
    await flush(el);
    await flush(el);
    expect(el.shadowRoot!.textContent).toContain("Other Guest");
    expect(listRefusal(el)?.message).toBeUndefined();
  });

  it("stopping the dialog shows no refusal on the list", async () => {
    const api = stubApi([ACME]);
    const el = await mount(api);
    await click(el, "cancel-bk-acme");
    await press(el, "Back");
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

describe("a corrective the confirmation said is emailed", () => {
  const EMAILED_S4: BookingPayment = { ...S4, correctiveGoes: "email" };
  const EMAILED_F2: BookingPayment = {
    ...S4,
    saleId: "sale-f2",
    documentSaleId: "sale-f2",
    invoiceNumber: "F/2",
    kind: "full",
    correctiveGoes: "email",
  };

  async function closeWith(
    payments: BookingPayment[],
    answer: CloseAnswer,
    keep: string,
    phone = false,
    contactName = ACME.contactName,
  ) {
    const api = stubApi([{ ...ACME, contactName, payments }], {
      markNoShow: vi.fn().mockResolvedValue(answer),
    });
    const el = await mount(api);
    if (phone) {
      await page.getByRole("button", { name: `Booking actions: ${contactName}` }).click();
      await page.getByRole("button", { name: "No-show", exact: true }).click();
      await flush(el);
    } else await click(el, "no-show-bk-acme");
    await press(el, keep);
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
    await flush(el);
    return el;
  }

  it.each([
    [[EMAILED_S4], ["sale-s4"], "Corrected receipt R/7 for Acme SL: not sent"],
    [[EMAILED_F2], ["sale-f2"], "Corrected invoice FR/3 for Acme SL: not sent"],
    [
      [EMAILED_S4, EMAILED_F2],
      ["sale-s4", "sale-f2"],
      "Corrected receipt R/7 and corrected invoice FR/3 for Acme SL: not sent",
    ],
    [[EMAILED_S4, EMAILED_F2], ["sale-f2"], "Corrected invoice FR/3 for Acme SL: not sent"],
    [
      [EMAILED_S4, { ...EMAILED_S4, saleId: "sale-s6", documentSaleId: "sale-s6" }],
      ["sale-s4", "sale-s6"],
      "Corrected receipt R/7 and corrected receipt R/8 for Acme SL: not sent",
    ],
  ])(
    "that could not go is shown not sent on the list once the close went through (%#)",
    async (payments, notSent, words) => {
      const el = await closeWith(
        payments,
        {
          correctives: payments.map(({ saleId }) => ({
            saleId,
            invoiceNumber: CORRECTIVE_NUMBER[saleId]!,
            emailed: !notSent.includes(saleId),
          })),
        },
        `Keep ${formatMoney(String(40 * payments.length) + ".00", "en")}`,
      );
      expect(listRefusal(el)?.message).toBe(words);
    },
  );

  it.each([390, 1280])(
    "at %i px the not-sent notice floats over the first booking and moves nothing when it closes",
    async (width) => {
      await page.viewport(width, 900);
      const el = await closeWith(
        [EMAILED_S4],
        { correctives: [{ saleId: "sale-s4", invoiceNumber: "R/7", emailed: false }] },
        "Keep €40.00",
        width === 390,
      );
      const root = el.shadowRoot!;
      const firstRow = () =>
        width === 390
          ? root
              .querySelector("wt-data-table")!
              .shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="bk-acme"]')!
          : root.querySelector<HTMLElement>("[data-test=row]")!;
      const notice = listRefusal(el)!;
      expect(notice.message).toBe("Corrected receipt R/7 for Acme SL: not sent");
      const list = root.querySelector<HTMLElement>(".list")!;
      const places = () =>
        [list, firstRow()].map((part) => JSON.stringify(part.getBoundingClientRect()));
      const before = places();
      const box = notice.getBoundingClientRect();
      const under = list.getBoundingClientRect();
      expect([box.left, box.right, box.top]).toEqual([under.left, under.right, under.top]);
      expect(box.bottom).toBeGreaterThan(firstRow().getBoundingClientRect().top);
      await page.getByRole("button", { name: "Close" }).click();
      await flush(el);
      expect(listRefusal(el)).toBeNull();
      expect(places()).toEqual(before);
    },
  );

  it.each([
    [390, 1],
    [390, 4],
    [1280, 4],
  ])(
    "at %i px a long unbroken guest name with %i documents wraps inside the not-sent notice, clear of its Close",
    async (width, count) => {
      await page.viewport(width, 900);
      const name = "A".repeat(48);
      const sales = Array.from({ length: count }, (_, i) => `sale-long-${i}`);
      const el = await closeWith(
        sales.map((saleId) => ({ ...EMAILED_S4, saleId, documentSaleId: saleId })),
        {
          correctives: sales.map((saleId, i) => ({
            saleId,
            invoiceNumber: `R/${i + 7}`,
            emailed: false,
          })),
        },
        `Keep ${formatMoney(`${40 * count}.00`, "en")}`,
        width === 390,
        name,
      );
      const notice = listRefusal(el)!;
      if (count === 1) expect(notice.message).toBe(`Corrected receipt R/7 for ${name}: not sent`);
      expect(notice.message).toContain(` for ${name}: not sent`);
      for (const i of sales.keys()) expect(notice.message).toContain(`receipt R/${i + 7}`);
      const slot = await vi.waitFor(() => {
        const shown = notice.shadowRoot!.querySelector("[data-danger-title] slot");
        expect(shown).not.toBeNull();
        return shown!;
      });
      const text = document.createRange();
      text.selectNodeContents(
        [...slot.childNodes].find((node) => node.nodeType === Node.TEXT_NODE)!,
      );
      const words = text.getBoundingClientRect();
      const close = notice.shadowRoot!.querySelector("wt-icon-button")!.getBoundingClientRect();
      for (const box of [words, close]) {
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(window.innerWidth);
      }
      expect(words.right).toBeLessThanOrEqual(close.left);
      const box = notice.getBoundingClientRect();
      expect(words.top).toBeGreaterThanOrEqual(box.top);
      expect(words.bottom).toBeLessThanOrEqual(box.bottom);
    },
  );

  it.each([390, 1280])(
    "at %i px the not-sent notice stays in view after closing a booking low on a scrolled list",
    async (width) => {
      await page.viewport(width, 900);
      const others: Booking[] = Array.from({ length: 19 }, (_, i) => ({
        ...ACME,
        id: `bk-${i}`,
        contactName: `Guest ${i}`,
        bookingTime: `${String(12 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}:00`,
        payments: [],
      }));
      const late: Booking = { ...ACME, bookingTime: "23:30:00", payments: [EMAILED_S4] };
      const api = stubApi([...others, late], {
        markNoShow: vi.fn().mockResolvedValue({
          correctives: [{ saleId: "sale-s4", invoiceNumber: "R/7", emailed: false }],
        }),
      });
      // The dashboard shell's `.main` and `.body` in apps/dashboard/src/dashboard-app.ts.
      const main = document.createElement("div");
      main.style.cssText =
        "height: 100vh; overflow-y: auto; container-type: size; --wt-table-max: calc(100cqb - 32px)";
      const body = document.createElement("div");
      body.style.padding = "16px";
      main.append(body);
      document.body.append(main);
      onTestFinished(() => main.remove());
      applyTokens(main);
      const el = document.createElement("dashboard-bookings-screen") as BookingsScreen;
      Object.assign(el, { api });
      body.append(el);
      await flush(el);
      await flush(el);

      const table = el.shadowRoot!.querySelector("wt-data-table");
      const inner = table?.shadowRoot!.querySelector<HTMLElement>(".scroll");
      for (const scroller of [main, inner])
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      await flush(el);
      if (width === 390) {
        await page.getByRole("button", { name: "Booking actions: Acme SL" }).click();
        await page.getByRole("button", { name: "No-show", exact: true }).click();
        await flush(el);
      } else {
        await userEvent.click(
          el.shadowRoot!.querySelector<HTMLElement>('[data-test="no-show-bk-acme"]')!,
        );
        await flush(el);
      }
      await press(el, "Keep €40.00");
      await vi.waitFor(() => expect(openDialog(el)).toBeNull());
      await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
      await flush(el);

      for (const scroller of [main, inner])
        if (scroller) scroller.scrollTop = scroller.scrollHeight;
      await flush(el);
      const notice = listRefusal(el)!;
      expect(notice.message).toBe("Corrected receipt R/7 for Acme SL: not sent");
      expect(main.scrollTop).toBeGreaterThan(0);
      const close = notice.shadowRoot!.querySelector<HTMLElement>("wt-icon-button")!;
      const seen = main.getBoundingClientRect();
      for (const box of [notice.getBoundingClientRect(), close.getBoundingClientRect()]) {
        expect(box.top).toBeGreaterThanOrEqual(Math.max(seen.top, 0));
        expect(box.bottom).toBeLessThanOrEqual(Math.min(seen.bottom, window.innerHeight));
      }
    },
  );

  const PRINTED_S4: BookingPayment = {
    ...EMAILED_S4,
    correctiveGoes: { kind: "print", printer: "Bar receipts" },
  };
  const PRINTED_F2: BookingPayment = {
    ...EMAILED_F2,
    correctiveGoes: { kind: "print", printer: "Office" },
  };

  it.each([
    [
      [PRINTED_S4, EMAILED_F2],
      ["sale-s4", "sale-f2"],
      "Corrected invoice FR/3 for Acme SL: not sent",
    ],
    [[PRINTED_S4, EMAILED_F2], ["sale-s4"], undefined],
    [[PRINTED_S4, PRINTED_F2], ["sale-s4", "sale-f2"], undefined],
  ])(
    "a corrective that prints is never shown not sent, and one the window said is emailed beside it is (%#)",
    async (payments, notEmailed, words) => {
      const el = await closeWith(
        payments,
        {
          correctives: payments.map(({ saleId }) => ({
            saleId,
            invoiceNumber: CORRECTIVE_NUMBER[saleId]!,
            emailed: !notEmailed.includes(saleId),
          })),
        },
        `Keep ${formatMoney(String(40 * payments.length) + ".00", "en")}`,
      );
      expect(listRefusal(el)?.message).toBe(words);
    },
  );

  it("that could not go is not shown on another day's list the browser went Back to before the answer came", async () => {
    let answer!: (value: CloseAnswer) => void;
    const markNoShow = vi.fn(() => new Promise<CloseAnswer>((resolve) => (answer = resolve)));
    const other: Booking = {
      ...ACME,
      id: "bk-other",
      bookingDate: "2026-12-15",
      contactName: "Other Guest",
      payments: [],
    };
    const api = stubApi([{ ...ACME, payments: [EMAILED_F2] }], { markNoShow });
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    expect(markNoShow).toHaveBeenCalledOnce();
    vi.mocked(api.listBookings).mockResolvedValue([other]);
    const previous = { state: history.state, href: location.href };
    onTestFinished(() => history.replaceState(previous.state, "", previous.href));
    history.replaceState(null, "", "/bookings/date/2026-12-15/booking/bk-other");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenLastCalledWith("2026-12-15"));
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Other Guest"));
    answer({ correctives: [{ saleId: "sale-f2", invoiceNumber: "FR/3", emailed: false }] });
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(3));
    await flush(el);
    expect(el.shadowRoot!.textContent).toContain("Other Guest");
    expect(listRefusal(el)?.message).toBeUndefined();
  });

  it("that could not go is not shown on another day's list still being read when the answer came", async () => {
    let answer!: (value: CloseAnswer) => void;
    let read!: (bookings: Booking[]) => void;
    const markNoShow = vi.fn(() => new Promise<CloseAnswer>((resolve) => (answer = resolve)));
    const api = stubApi([{ ...ACME, payments: [EMAILED_F2] }], { markNoShow });
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    vi.mocked(api.listBookings).mockImplementation(
      () => new Promise((resolve) => (read = resolve)),
    );
    el.shadowRoot!.querySelector("[data-test=booking-date-picker]")!.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "2026-12-15" } }),
    );
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenLastCalledWith("2026-12-15"));
    answer({ correctives: [{ saleId: "sale-f2", invoiceNumber: "FR/3", emailed: false }] });
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    read([{ ...ACME, id: "bk-other", contactName: "Other Guest", payments: [] }]);
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Other Guest"));
    await flush(el);
    expect(listRefusal(el)?.message).toBeUndefined();
  });

  it("that could not go is shown on the first day's list the screen came back to before the answer came", async () => {
    let answer!: (value: CloseAnswer) => void;
    const markNoShow = vi.fn(() => new Promise<CloseAnswer>((resolve) => (answer = resolve)));
    const api = stubApi([{ ...ACME, payments: [EMAILED_F2] }], { markNoShow });
    const el = await mount(api);
    const picker = el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
      "[data-test=booking-date-picker]",
    )!;
    const first = picker.value;
    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce([
        { ...ACME, id: "bk-other", contactName: "Other Guest", payments: [] },
      ])
      .mockImplementation(() => new Promise(() => {}));
    picker.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2026-12-15" } }));
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Other Guest"));
    picker.dispatchEvent(new CustomEvent("wt-change", { detail: { value: first } }));
    await vi.waitFor(() => expect(api.listBookings).toHaveBeenLastCalledWith(first));
    answer({ correctives: [{ saleId: "sale-f2", invoiceNumber: "FR/3", emailed: false }] });
    await vi.waitFor(() => expect(openDialog(el)).toBeNull());
    await vi.waitFor(() =>
      expect(listRefusal(el)?.message).toBe("Corrected invoice FR/3 for Acme SL: not sent"),
    );
  });

  it("that went shows nothing on the list", async () => {
    const el = await closeWith(
      [EMAILED_S4],
      { correctives: [{ saleId: "sale-s4", invoiceNumber: "R/7", emailed: true }] },
      "Keep €40.00",
    );
    expect(listRefusal(el)).toBeNull();
  });

  it("is not what a corrective going nowhere was said to be, so one not emailed shows nothing", async () => {
    const el = await closeWith(
      [S4],
      { correctives: [{ saleId: "sale-s4", invoiceNumber: "R/7", emailed: false }] },
      "Keep €40.00",
    );
    expect(listRefusal(el)).toBeNull();
  });

  it("names only the correctives the confirmation said are emailed, not one going nowhere", async () => {
    const el = await closeWith(
      [S4, EMAILED_F2],
      {
        correctives: [
          { saleId: "sale-s4", invoiceNumber: "R/7", emailed: false },
          { saleId: "sale-f2", invoiceNumber: "FR/3", emailed: false },
        ],
      },
      "Keep €80.00",
    );
    expect(listRefusal(el)?.message).toBe("Corrected invoice FR/3 for Acme SL: not sent");
  });

  const NOWHERE_S6: BookingPayment = {
    ...S4,
    saleId: "sale-s6",
    documentSaleId: "sale-s6",
    invoiceNumber: "S/6",
    correctiveGoes: "none",
  };

  it.each([
    [["sale-s4", "sale-f2", "sale-s6"], "Corrected receipt R/7 for Acme SL: not sent"],
    [["sale-f2", "sale-s6"], undefined],
  ])(
    "beside one that prints and one going nowhere, only the emailed one is shown not sent (%#)",
    async (notEmailed, words) => {
      const payments = [EMAILED_S4, PRINTED_F2, NOWHERE_S6];
      const el = await closeWith(
        payments,
        {
          correctives: payments.map(({ saleId }) => ({
            saleId,
            invoiceNumber: CORRECTIVE_NUMBER[saleId]!,
            emailed: !notEmailed.includes(saleId),
          })),
        },
        "Keep €120.00",
      );
      expect(listRefusal(el)?.message).toBe(words);
    },
  );

  it("not sent is said in the venue's language", async () => {
    setLocale("es");
    const el = await closeWith(
      [EMAILED_S4, EMAILED_F2],
      {
        correctives: [
          { saleId: "sale-s4", invoiceNumber: "R/7", emailed: false },
          { saleId: "sale-f2", invoiceNumber: "FR/3", emailed: false },
        ],
      },
      BOOKINGS_STRINGS.es["payment.keep"].replace("{amount}", formatMoney("80.00", "es")),
    );
    const es = BOOKINGS_STRINGS.es;
    const documents = new Intl.ListFormat("es", { type: "conjunction" }).format([
      es["payment.not_sent_ticket"].replace("{number}", "R/7"),
      es["payment.not_sent_full"].replace("{number}", "FR/3"),
    ]);
    const words = es["payment.not_sent"]
      .replace("{documents}", documents)
      .replace("{name}", "Acme SL");
    expect(listRefusal(el)?.message).toBe(words.charAt(0).toUpperCase() + words.slice(1));
  });

  it("not sent is said again in the language the dashboard changes to", async () => {
    const el = await closeWith(
      [EMAILED_S4],
      { correctives: [{ saleId: "sale-s4", invoiceNumber: "R/7", emailed: false }] },
      "Keep €40.00",
    );
    expect(listRefusal(el)?.message).toBe("Corrected receipt R/7 for Acme SL: not sent");
    setLocale("es");
    const es = BOOKINGS_STRINGS.es;
    const words = es["payment.not_sent"]
      .replace("{documents}", es["payment.not_sent_ticket"].replace("{number}", "R/7"))
      .replace("{name}", "Acme SL");
    await expect
      .poll(() => listRefusal(el)?.message)
      .toBe(words.charAt(0).toUpperCase() + words.slice(1));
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
    "a refused Cash refund keeps both choices and Back under the refusal; %s then signs in and sends that choice",
    async (name, deposit) => {
      const cancelBooking = vi
        .fn()
        .mockRejectedValueOnce(refusal)
        .mockResolvedValue(NOTHING_CREDITED);
      const api = stubApi([ACME], { cancelBooking });
      const auth = continuation("signed-in");
      const el = await mount(api, auth);
      await click(el, "cancel-bk-acme");
      await press(el, "Cash refund €40.00");
      expect(await refusalLine(el)).toBe("You don't have permission to do that.");
      expect(buttonNames(el)).toEqual(["Keep €40.00", "Cash refund €40.00", "Back"]);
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

  it("a refused Keep on No-show keeps both choices and Back, and Keep then signs in and sends it", async () => {
    const markNoShow = vi.fn().mockRejectedValueOnce(refusal).mockResolvedValue(NOTHING_CREDITED);
    const api = stubApi([ACME], { markNoShow });
    const auth = continuation("signed-in");
    const el = await mount(api, auth);
    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    expect(await refusalLine(el)).toBe("You don't have permission to do that.");
    expect(buttonNames(el)).toEqual(["Keep €40.00", "Cash refund €40.00", "Back"]);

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
    expect(buttonNames(el)).toEqual(["Keep €40.00", "Cash refund €40.00", "Back"]);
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

  it("while the sign-in is open, the pressed choice shows as loading, the other choice and Back are held, and no press opens a second sign-in", async () => {
    const cancelBooking = vi
      .fn()
      .mockRejectedValueOnce(refusal)
      .mockResolvedValue(NOTHING_CREDITED);
    const api = stubApi([ACME], { cancelBooking });
    const { auth } = pendingSignIn();
    const el = await mount(api, auth);
    await click(el, "cancel-bk-acme");
    await press(el, "Cash refund €40.00");
    await press(el, "Keep €40.00");
    expect(auth.signIn).toHaveBeenCalledOnce();
    expect(button(el, "Keep €40.00").loading).toBe(true);
    expect(button(el, "Cash refund €40.00").disabled).toBe(true);
    expect(button(el, "Back").disabled).toBe(true);

    await press(el, "Keep €40.00");
    await press(el, "Cash refund €40.00");
    expect(auth.signIn).toHaveBeenCalledOnce();
    expect(cancelBooking).toHaveBeenCalledOnce();
  });

  it("while the sign-in is open, Escape and Back leave the dialog open, and signing in then sends the pressed choice once", async () => {
    const cancelBooking = vi
      .fn()
      .mockRejectedValueOnce(refusal)
      .mockResolvedValue(NOTHING_CREDITED);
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
    await press(el, "Back");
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

  it("the screen that replaces it after the sign-in says a corrected invoice it said is emailed was not sent", async () => {
    let carried: unknown;
    const first = continuation("signed-in", () => undefined);
    first.signIn.mockImplementation(async ({ handOver }) => {
      carried = handOver?.value;
      return "signed-in";
    });
    const emailed: BookingPayment = {
      ...S4,
      saleId: "sale-f2",
      documentSaleId: "sale-f2",
      invoiceNumber: "F/2",
      kind: "full",
      correctiveGoes: "email",
    };
    const refused = stubApi([{ ...ACME, bookingDate: "2099-01-01", payments: [emailed] }], {
      cancelBooking: vi.fn().mockRejectedValue(refusal),
    });
    const before = await mount(refused, first);
    await click(before, "cancel-bk-acme");
    await press(before, "Cash refund €40.00");
    await press(before, "Keep €40.00");
    expect(carried).toBeDefined();
    cleanupWidgets();

    const api = stubApi([], {
      cancelBooking: vi.fn().mockResolvedValue({
        correctives: [{ saleId: "sale-f2", invoiceNumber: "FR/3", emailed: false }],
      }),
    });
    const after = await mount(
      api,
      continuation("signed-in", () => carried),
    );
    await vi.waitFor(() => expect(api.cancelBooking).toHaveBeenCalledOnce());
    await vi.waitFor(() =>
      expect(listRefusal(after)?.message).toBe("Corrected invoice FR/3 for Acme SL: not sent"),
    );
  });

  it("without the in-place sign-in the choices stay and a press sends again", async () => {
    const api = stubApi([ACME], { markNoShow: vi.fn().mockRejectedValue(refusal) });
    const el = await mount(api);
    await click(el, "no-show-bk-acme");
    await press(el, "Keep €40.00");
    expect(buttonNames(el)).toEqual(["Keep €40.00", "Cash refund €40.00", "Back"]);
    await press(el, "Keep €40.00");
    expect(api.markNoShow).toHaveBeenCalledTimes(2);
  });
});

describe("the money answers stacked over Back", () => {
  type Drawn = { name: string; top: number; bottom: number; left: number; width: number };
  const box = (node: Element, name = ""): Drawn => {
    const { top, bottom, left, width } = node.getBoundingClientRect();
    return { name, top, bottom, left, width };
  };
  const answers = (el: BookingsScreen) => [
    ...openDialog(el)!.querySelectorAll<HTMLElement & { variant: string }>(
      ":scope > :not(wt-form-actions) wt-button",
    ),
  ];
  const back = (el: BookingsScreen) =>
    openDialog(el)!.querySelector<HTMLElement>("wt-form-actions > wt-button")!;
  const body = (el: BookingsScreen) => box(openDialog(el)!.querySelector("p")!);
  const panel = (el: BookingsScreen) =>
    openDialog(el)!.shadowRoot!.querySelector("[part=dialog]")!.getBoundingClientRect();

  async function openAt(width: number, opener: string, language: "en" | "es") {
    await page.viewport(width, 900);
    setLocale(language);
    const api = stubApi([ACME], {
      cancelBooking: vi.fn().mockRejectedValue({ code: "booking.failed" }),
      markNoShow: vi.fn().mockRejectedValue({ code: "booking.failed" }),
    });
    const el = await mount(api);
    const words = BOOKINGS_STRINGS[language];
    if (width < 640) {
      await page.getByRole("button", { name: `${words["booking.actions"]}: Acme SL` }).click();
      const name = opener.startsWith("cancel")
        ? words["booking.cancel_booking"]
        : words["booking.no_show"];
      await page.getByRole("button", { name, exact: true }).click();
    } else el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${opener}"]`)!.click();
    await flush(el);
    return el;
  }

  it.each([
    [1280, "cancel-bk-acme", "en"],
    [1280, "no-show-bk-acme", "es"],
    [390, "cancel-bk-acme", "es"],
    [390, "no-show-bk-acme", "en"],
  ] as const)(
    "at %i px, %s (%s) lists Keep then Cash refund, outlined, one per line at the body's full width, and Back alone at the foot's left, before and after a refusal",
    async (width, opener, language) => {
      const el = await openAt(width, opener, language);
      const words = BOOKINGS_STRINGS[language];
      const amount = formatMoney("40.00", language);
      for (const refused of [false, true]) {
        if (refused) {
          answers(el)[0]!.click();
          await flush(el);
          await flush(el);
        }
        const list = answers(el);
        expect(list.map((b) => b.textContent!.trim())).toEqual([
          words["payment.keep"].replace("{amount}", amount),
          words["payment.cash_refund"].replace("{amount}", amount),
        ]);
        expect(list.map((b) => b.variant)).toEqual(["secondary", "secondary"]);
        const text = body(el);
        const [keep, cash] = list.map((b) => box(b));
        for (const answer of [keep!, cash!]) {
          expect(answer.width).toBeCloseTo(text.width, 0);
          expect(answer.left).toBeCloseTo(text.left, 0);
        }
        expect(keep!.top).toBeGreaterThan(text.bottom);
        expect(cash!.top).toBeGreaterThan(keep!.bottom);

        const stop = back(el);
        expect(stop.textContent!.trim()).toBe(words["action.back"]);
        expect(stop.getAttribute("slot")).toBe("cancel");
        expect(openDialog(el)!.querySelectorAll("wt-form-actions > wt-button")).toHaveLength(1);
        const foot = box(stop);
        expect(foot.left).toBeCloseTo(text.left, 0);
        expect(foot.width).toBeLessThan(text.width / 2);
        expect(foot.top).toBeGreaterThan(cash!.bottom);
        // One line each: no label wraps.
        expect(keep!.bottom - keep!.top).toBeCloseTo(foot.bottom - foot.top, 0);
        expect(cash!.bottom - cash!.top).toBeCloseTo(foot.bottom - foot.top, 0);
        if (refused) {
          const line = await formMessageOf(
            openDialog(el)!.querySelector<WtFormActions>("wt-form-actions")!,
          );
          expect(line!.textContent!.trim()).not.toBe("");
          expect(line!.getBoundingClientRect().bottom).toBeLessThanOrEqual(foot.top);
          expect(line!.getBoundingClientRect().top).toBeGreaterThan(cash!.bottom);
        }
      }
    },
  );

  it("is 480 px wide on a wide screen and fits a phone", async () => {
    const wide = await openAt(1280, "cancel-bk-acme", "en");
    expect(panel(wide).width).toBe(480);
    cleanupWidgets();
    const phone = await openAt(390, "cancel-bk-acme", "en");
    expect(panel(phone).width).toBeLessThanOrEqual(390);
    expect(panel(phone).width).toBeGreaterThan(340);
  });
});
