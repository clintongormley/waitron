import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { LiveData, codeMessage, currentLocale, setLocale } from "@waitron/dashboard-kit";
import { BOOKINGS_STRINGS, t } from "./strings.js";
import { bookingRows, cleanupWidgets, mountWidget, paymentWays } from "./test-helpers.js";
import type { Booking, BookingApi } from "./client.js";
import type { BookingsScreen } from "./bookings-screen.js";
import "./bookings-screen.js";

const ACME: Booking = {
  id: "bk-acme",
  bookingDate: "2026-12-14",
  bookingTime: "21:00:00",
  partySize: 40,
  contactName: "Acme SL",
  contactPhone: null,
  notes: null,
  tables: [{ id: "t-7", name: "Table 7" }],
  tabId: null,
  status: "booked",
  payments: [],
};

const F3 = {
  saleId: "sale-f3",
  documentSaleId: "document-f3",
  invoiceNumber: "F/3",
  issuedOn: "2026-12-07",
  total: "1000.00",
  kind: "full" as const,
  waiting: true,
  left: "1000.00",
  outcome: null,
  correctiveGoes: "none" as const,
  place: "outside_waitron" as const,
  usedOn: null,
};

const es = BOOKINGS_STRINGS.es;

/** A Spanish payment line as the strings file words it, paid on 7 Dec 2026. */
function esLine(kind: keyof typeof es, number: string, amount: string): string {
  return es["payment.line"]
    .replace("{purpose}", es["payment.purpose_advance"])
    .replace("{kind}", es[kind])
    .replace("{number}", number)
    .replace("{amount}", amount)
    .replace("{place}", es["payment.place_outside"])
    .replace("{date}", "7 dic 2026");
}

const PAYMENT_LINK_COLOUR = "rgb(17, 93, 201)";

const S118 = {
  ...F3,
  saleId: "sale-s118",
  documentSaleId: "sale-s118",
  invoiceNumber: "S/118",
  kind: "ticket" as const,
};

function stubApi(bookings: Booking[], overrides: Partial<BookingApi> = {}): BookingApi {
  return {
    listRequests: async () => [],
    listPauses: async () => [],
    listTables: vi.fn().mockResolvedValue([]),
    listBookings: vi.fn().mockResolvedValue(bookings),
    readPaymentDelivery: vi.fn().mockResolvedValue(paymentWays()),
    recordBookingPayment: vi.fn().mockResolvedValue({ saleId: "sale-new" }),
    emailBookingPayment: vi.fn().mockResolvedValue({ id: "delivery-1", status: "pending" }),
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
  vi.useRealTimers();
  cleanupWidgets();
  setLocale(locale);
});

async function mount(api: BookingApi): Promise<BookingsScreen> {
  const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
  await flush(el);
  return el;
}

async function flush(el: BookingsScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

const paymentDialog = (el: BookingsScreen) =>
  el.shadowRoot!.querySelector("dashboard-booking-payment-dialog")!;

describe("a booking's payments", () => {
  it.each([
    ["en", "Advance payment: Full invoice F/3 · €1,000.00 · outside Waitron · 7 Dec 2026"],
    ["es", esLine("payment.full_invoice", "F/3", "1000,00 €")],
  ])("lists each payment on its booking (%s)", async (language, expected) => {
    setLocale(language);
    const el = await mount(
      stubApi([
        {
          ...ACME,
          payments: [F3, S118],
        },
      ]),
    );
    const lines = [...bookingRows(el).querySelectorAll("[part=booking-payment-line]")].map((line) =>
      line.textContent!.replace(/\s+/g, " ").trim(),
    );
    expect(lines[0]).toBe(expected);
    expect(lines[1]).toContain(language === "en" ? "Receipt S/118" : "Ticket S/118");
    const word = bookingRows(el).querySelector("[part=booking-payment-line] span")!;
    expect(getComputedStyle(word).whiteSpace).toBe("nowrap");
  });

  it("keeps Seat clear of the pinned menu beside a payment and a double booking", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T18:00:00Z"));
    const party = {
      ...ACME,
      arrivesAt: "2026-12-14T21:00:00Z",
      untilAt: "2026-12-14T23:00:00Z",
      diary: {
        department: "Bar",
        period: "Dinner",
        timeZone: "UTC",
      },
      seatDay: {
        startAt: "2026-12-14T06:00:00Z",
        endAt: "2026-12-15T06:00:00Z",
      },
    };
    const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi([
        { ...party, payments: [F3] },
        { ...party, id: "other" },
      ]),
    });
    host.style.width = "900px";
    await flush(el);
    const row = bookingRows(el).querySelector("tr[data-row-key]")!;
    expect(row.querySelector("wt-lozenge")?.textContent).toContain("booked twice");
    const time = row.querySelector("[data-test=row-time]")!;
    expect(time.textContent).toContain("21:00–23:00");
    expect(new Set([...time.getClientRects()].map((rect) => rect.top)).size).toBe(1);
    const seat = row.querySelector("[data-test=seat-bk-acme]")!;
    const menu = row.querySelector("td[data-actions] wt-row-actions")!;
    expect.soft(seat.closest("td")).toBe(menu.closest("td"));
    expect.soft(seat.getAttribute("variant")).toBe("secondary");
    expect.soft(time.querySelector("strong")?.textContent).toBe("21:00");
    expect(seat.getBoundingClientRect().right).toBeLessThanOrEqual(
      menu.getBoundingClientRect().left,
    );
  });

  const KEPT = {
    ...S118,
    saleId: "sale-s2",
    invoiceNumber: "S/2",
    waiting: false,
    left: null,
    correctiveGoes: null,
    outcome: { kind: "kept" as const, on: "2026-12-14" },
  };
  const CASH = {
    ...KEPT,
    saleId: "sale-s7",
    invoiceNumber: "S/7",
    total: "150.00",
    outcome: {
      kind: "given_back" as const,
      on: "2026-12-14",
      place: { name: "Bar", opening: "done" as const },
    },
  };
  const ON_TABLE = {
    ...F3,
    waiting: false,
    left: null,
    correctiveGoes: null,
    usedOn: { table: "Terrace 3" },
  };
  const ON_BILL = {
    ...S118,
    saleId: "sale-s9",
    invoiceNumber: "S/9",
    waiting: false,
    left: null,
    correctiveGoes: null,
    usedOn: { table: null },
  };
  const ROWS = [KEPT, CASH, ON_TABLE, ON_BILL, S118];

  const PART_BACK = {
    ...ON_TABLE,
    saleId: "sale-s10",
    invoiceNumber: "S/10",
    kind: "ticket" as const,
    total: "10.00",
    usedOn: { table: "Terrace 3", refunded: "8.00" },
  };
  const WHOLE_BACK = {
    ...ON_BILL,
    saleId: "sale-s11",
    invoiceNumber: "S/11",
    total: "10.00",
    usedOn: { table: null, refundedOutside: "10.00" },
  };

  it.each([390, 1280])(
    "offers Complete only after the last payment is returned at %i px",
    async (width) => {
      const active = {
        ...PART_BACK,
        usedOn: { ...PART_BACK.usedOn, countsOnOpenBill: true as const },
      };
      const api = stubApi([
        { ...ACME, status: "seated", payments: [WHOLE_BACK, active] },
        { ...ACME, id: "returned", status: "seated", payments: [WHOLE_BACK] },
      ]);
      const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      host.style.inlineSize = width + "px";
      const root = el.shadowRoot!;
      const complete = (id: string) =>
        width === 390
          ? root
              .querySelector("wt-data-table")
              ?.shadowRoot?.querySelector(`[data-row-key="${id}"] wt-button[icon=menu-finish]`)
          : bookingRows(el).querySelector(`[data-test="complete-${id}"]`);
      await expect.poll(() => complete("returned")).toBeTruthy();
      expect(complete(ACME.id)).toBeNull();
    },
  );

  const wideRows = (el: BookingsScreen) =>
    [...bookingRows(el).querySelectorAll("[part=payment]")].map((row) =>
      [...row.querySelectorAll("[part=booking-payment-line]")].map((line) =>
        line.textContent!.replace(/\s+/g, " ").trim(),
      ),
    );

  it("shows a failed opening even before the advance payment has been used or refunded", async () => {
    const payment = { ...S118, place: { id: "p", name: "Bar", opening: "failed" as const } };
    const el = await mount(stubApi([{ ...ACME, payments: [payment] }]));
    expect(wideRows(el)).toEqual([
      ["Advance payment: Receipt S/118 · €1,000.00 · Bar drawer · 7 Dec 2026"],
    ]);
    expect(bookingRows(el).querySelector('[part="booking-drawer-failed"]')?.textContent).toContain(
      "Drawer didn’t open",
    );
  });

  it("keeps a failed payment opening above a successful refund on a wide row", async () => {
    const payment = { ...CASH, place: { id: "side", name: "Side", opening: "failed" as const } };
    const el = await mount(stubApi([{ ...ACME, payments: [payment] }]));
    expect(
      bookingRows(el).querySelector('[part="booking-drawer-failed"]')?.nextElementSibling
        ?.textContent,
    ).toContain("Refunded from Bar drawer");
  });

  it("checks a waiting drawer until it expires without a job event", async () => {
    const liveData = new LiveData();
    const api = stubApi([], { liveData });
    const el = await mount(api);
    const list = (opening: "waiting" | "failed") => {
      const outcome = { ...CASH.outcome, place: { name: "Bar", opening } };
      return [{ ...ACME, payments: [{ ...CASH, outcome }] }];
    };
    vi.useFakeTimers();
    vi.mocked(api.listBookings)
      .mockResolvedValueOnce(list("waiting"))
      .mockResolvedValue(list("failed"));
    liveData.invalidate([{ type: "bookings" }]);
    await vi.advanceTimersByTimeAsync(100);
    expect(bookingRows(el).textContent).toContain("Refunded from Bar drawer");
    expect(bookingRows(el).textContent).not.toContain("Drawer didn’t open");
    await vi.advanceTimersByTimeAsync(5100);
    expect(bookingRows(el).textContent).toContain("Drawer didn’t open");
    await vi.advanceTimersByTimeAsync(5100);
    expect(api.listBookings).toHaveBeenCalledTimes(3);
  });

  it("names the refund place and flags only a failed drawer opening", async () => {
    const payments = [
      { ...CASH, outcome: { ...CASH.outcome, place: { name: "Bar", opening: "failed" as const } } },
      {
        ...CASH,
        saleId: "other",
        outcome: { ...CASH.outcome, place: { name: "Terrace", opening: "done" as const } },
      },
      {
        ...CASH,
        saleId: "outside",
        note: "Transfer 34",
        outcome: { ...CASH.outcome, note: "Return 35", place: "outside_waitron" as const },
      },
    ];
    const el = await mount(stubApi([{ ...ACME, payments }]));
    expect([...bookingRows(el).querySelectorAll("[part=payment]")].at(-1)!.textContent).toMatch(
      /Note: Transfer 34.*Refunded outside Waitron.*Note: Return 35/s,
    );
    expect(wideRows(el).map((row) => row[1])).toEqual([
      "Refunded from Bar drawer · 14 Dec 2026",
      "Refunded from Terrace drawer · 14 Dec 2026",
      "Refunded outside Waitron · 14 Dec 2026",
    ]);
    expect(
      [...bookingRows(el).querySelectorAll("[part=payment]")].map((row) =>
        row.textContent!.includes("Drawer didn’t open"),
      ),
    ).toEqual([true, false, false]);
  });

  it.each([
    [
      "en",
      [
        [
          "Advance payment: Receipt S/2 · €1,000.00 · outside Waitron · 7 Dec 2026",
          "Kept by the restaurant",
        ],
        [
          "Advance payment: Receipt S/7 · €150.00 · outside Waitron · 7 Dec 2026",
          "Refunded from Bar drawer · 14 Dec 2026",
        ],
        [
          "Advance payment: Full invoice F/3 · €1,000.00 · outside Waitron · 7 Dec 2026",
          "Used on Terrace 3's bill",
        ],
        [
          "Advance payment: Receipt S/9 · €1,000.00 · outside Waitron · 7 Dec 2026",
          "Used on a bill",
        ],
        ["Advance payment: Receipt S/118 · €1,000.00 · outside Waitron · 7 Dec 2026"],
      ],
    ],
    [
      "es",
      [
        [esLine("payment.receipt", "S/2", "1000,00 €"), es["payment.state_kept"]],
        [
          esLine("payment.receipt", "S/7", "150,00 €"),
          es["payment.state_drawer"].replace("{printer}", "Bar").replace("{date}", "14 dic 2026"),
        ],
        [
          esLine("payment.full_invoice", "F/3", "1000,00 €"),
          es["payment.state_on_table_bill"].replace("{table}", "Terrace 3"),
        ],
        [esLine("payment.receipt", "S/9", "1000,00 €"), es["payment.state_on_bill"]],
        [esLine("payment.receipt", "S/118", "1000,00 €")],
      ],
    ],
  ])(
    "names each payment's kind, and under it what became of it, on a wide row (%s)",
    async (language, expected) => {
      setLocale(language);
      const el = await mount(stubApi([{ ...ACME, payments: ROWS }]));
      expect(wideRows(el)).toEqual(expected);
    },
  );

  it.each(["es", "ca-ES", "ca-ES-valencia", "gl-ES"])(
    "says how much has gone back in the screen's own words (%s)",
    async (language) => {
      setLocale(language);
      const el = await mount(stubApi([{ ...ACME, payments: [PART_BACK, WHOLE_BACK] }]));
      const said = (way: "cash" | "outside", used: string, amount: string) => {
        const key = `payment.state_refunded_${way}` as const;
        expect(t(key, language)).not.toBe(t(key, "en"));
        return t(key, language).replace("{used}", used).replace("{amount}", amount);
      };
      expect(wideRows(el).map((row) => row[1])).toEqual([
        said(
          "cash",
          t("payment.state_on_table_bill", language).replace("{table}", "Terrace 3"),
          "8,00 €",
        ),
        said("outside", t("payment.state_on_bill", language), "10,00 €"),
      ]);
    },
  );

  it("names what became of each payment on a phone row too, and nothing under one still waiting", async () => {
    const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi([{ ...ACME, payments: [KEPT, S118] }]),
    });
    host.style.inlineSize = "390px";
    const tableOf = () => el.shadowRoot!.querySelector("wt-data-table");
    await expect.poll(() => tableOf()?.hasAttribute("phone-rows")).toBe(true);
    const table = tableOf()!;
    await expect
      .poll(() => table.shadowRoot!.querySelectorAll("[part=booking-payment-line]").length)
      .toBe(3);
    const lines = [...table.shadowRoot!.querySelectorAll("[part=booking-payment-line]")].map(
      (line) => line.textContent!.replace(/\s+/g, " ").trim(),
    );
    expect(lines).toEqual([
      "Advance payment: Receipt S/2 · €1,000.00 · outside Waitron · 7 Dec 2026",
      "Kept by the restaurant",
      "Advance payment: Receipt S/118 · €1,000.00 · outside Waitron · 7 Dec 2026",
    ]);
  });

  it("links the invoice number on a wide payment line", async () => {
    const path = "/invoices/from/2026-12-07/to/2026-12-07/invoice/document-f3";
    const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi([{ ...ACME, payments: [F3] }]),
      invoicePreviewHref: (day: string, id: string) =>
        `/invoices/from/${day}/to/${day}/invoice/${id}`,
    });
    host.style.setProperty("--wt-color-primary-text", PAYMENT_LINK_COLOUR);
    await flush(el);
    const number = bookingRows(el).querySelector("[part=booking-payment-line] a");
    expect(number?.textContent).toBe("F/3");
    expect(number?.getAttribute("href")).toBe(path);
    expect(getComputedStyle(number!).color).toBe(PAYMENT_LINK_COLOUR);
  });

  it("keeps the invoice and Edit as separate links on a phone booking", async () => {
    const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi([
        { ...ACME, payments: [F3] },
        { ...ACME, id: "bk-seated", status: "seated", payments: [F3] },
      ]),
      invoicePreviewHref: (day: string, id: string) =>
        `/invoices/from/${day}/to/${day}/invoice/${id}`,
    });
    host.style.inlineSize = "390px";
    host.style.setProperty("--wt-color-primary-text", PAYMENT_LINK_COLOUR);
    const tableOf = () => el.shadowRoot!.querySelector("wt-data-table");
    await expect.poll(() => tableOf()?.hasAttribute("phone-rows")).toBe(true);
    const table = tableOf()!;
    const booked = table.shadowRoot!.querySelector('[data-row-key="bk-acme"]')!;
    const seated = table.shadowRoot!.querySelector('[data-row-key="bk-seated"]')!;
    const linkIn = (row: Element) => row.querySelector('[part="phone-row-detail"] a');
    const path = "/invoices/from/2026-12-07/to/2026-12-07/invoice/document-f3";
    expect(linkIn(booked)?.getAttribute("href")).toBe(path);
    expect(linkIn(seated)?.getAttribute("href")).toBe(path);
    expect(getComputedStyle(linkIn(booked)!).color).toBe(PAYMENT_LINK_COLOUR);

    const form = el.shadowRoot!.querySelector("dashboard-booking-form")!;
    const reached = vi.fn((event: Event) => event.preventDefault());
    window.addEventListener("click", reached, { once: true });
    try {
      await userEvent.click(linkIn(booked)!);
      expect(reached).toHaveBeenCalledOnce();
      expect(form.open).toBe(false);
    } finally {
      window.removeEventListener("click", reached);
    }
    await page.getByRole("link", { name: "Edit: Acme SL", exact: true }).click({
      position: { x: 12, y: 12 },
    });
    await expect.poll(() => form.booking?.id).toBe("bk-acme");
    expect(form.open).toBe(true);
  });

  it("opens Record and emails the chosen payment from the phone list", async () => {
    const api = stubApi([
      ACME,
      {
        ...ACME,
        id: "bk-seated",
        status: "seated",
        payments: [F3, S118],
      },
    ]);
    const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api,
    });
    host.style.inlineSize = "390px";
    const root = el.shadowRoot!;
    await expect
      .poll(() => root.querySelector("wt-data-table")?.hasAttribute("phone-rows"))
      .toBe(true);
    const rows = root.querySelector("wt-data-table")!.shadowRoot!;
    const choose = async (id: string, label: string) => {
      const row = rows.querySelector(`[data-row-key="${id}"]`)!;
      const menu = row.querySelector("wt-row-actions")!;
      await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      const item = [...menu.querySelectorAll("wt-button")].find(
        (item) => item.textContent?.trim() === label,
      );
      expect(item).toBeDefined();
      await userEvent.click(item!);
    };
    await choose("bk-acme", "Record a payment…");
    expect(paymentDialog(el).booking?.id).toBe("bk-acme");
    const paymentModal = paymentDialog(el).shadowRoot!.querySelector("wt-modal")!;
    await paymentModal.requestClose("cancel");
    await expect.poll(() => paymentDialog(el).open).toBe(false);

    expect(
      rows.querySelector('[data-row-key="bk-seated"] [part="phone-row-detail"]')?.textContent,
    ).toContain("S/118");
    await choose("bk-seated", "Email Receipt S/118…");
    const email = root.querySelector("wt-invoice-email-dialog")!;
    expect(email.open).toBe(true);
    expect(email.labels.heading).toBe("Email Receipt S/118");
    email.send!("accounts@acme.example");
    await flush(el);
    expect(api.emailBookingPayment).toHaveBeenCalledExactlyOnceWith(
      "bk-seated",
      "sale-s118",
      "accounts@acme.example",
      expect.stringMatching(/^[0-9a-f-]{36}$/),
    );
  });

  it("records a payment on a booked booking through its route and reads the list again", async () => {
    const api = stubApi([ACME]);
    const el = await mount(api);
    bookingRows(el).querySelector<HTMLElement>("[data-test=record-payment-bk-acme]")!.click();
    await flush(el);
    const dialog = paymentDialog(el);
    expect(dialog.open).toBe(true);
    expect(dialog.booking?.id).toBe("bk-acme");
    const body = {
      amount: "1000.00",
      receivedOn: "2026-12-05",
      invoice: { kind: "ticket" },
      delivery: { medium: "print", printerId: "bar" },
      submissionId: "11111111-1111-4111-8111-111111111111",
    };
    dialog.dispatchEvent(
      new CustomEvent("record-booking-payment", {
        detail: { bookingId: "bk-acme", body },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(api.recordBookingPayment).toHaveBeenCalledWith("bk-acme", body);
    expect(api.listBookings).toHaveBeenCalledTimes(2);
  });

  it("sends one submission id per opening of Record a payment, the same again on a retry after a lost reply", async () => {
    const record = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ saleId: "sale-new" });
    const api = stubApi([ACME], { recordBookingPayment: record });
    const el = await mount(api);
    const recordOnce = async () => {
      bookingRows(el).querySelector<HTMLElement>("[data-test=record-payment-bk-acme]")!.click();
      await flush(el);
      const dialog = paymentDialog(el);
      await dialog.updateComplete;
      const input = dialog
        .shadowRoot!.querySelector("wt-price-input")!
        .shadowRoot!.querySelector("input")!;
      input.value = "1000.00";
      input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await dialog.updateComplete;
      return () => dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=record-payment]")!;
    };
    const button = await recordOnce();
    button().click();
    await flush(el);
    expect(paymentDialog(el).open).toBe(true);
    button().click();
    await flush(el);
    expect(paymentDialog(el).open).toBe(false);
    await recordOnce();
    button().click();
    await flush(el);

    const ids = record.mock.calls.map(
      ([, body]) => (body as { submissionId: string }).submissionId,
    );
    expect(ids).toHaveLength(3);
    expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it("offers Record a payment only on a booked booking", async () => {
    const el = await mount(stubApi([{ ...ACME, status: "seated" }]));
    expect(bookingRows(el).querySelector("[data-test=record-payment-bk-acme]")).toBeNull();
  });

  it("shows a receipt refused over the limit with the limit named, and leaves Record payment enabled", async () => {
    const api = stubApi([ACME], {
      recordBookingPayment: vi.fn().mockRejectedValue({
        code: "sale.total_exceeds_simplified_limit",
        params: { total: "3500.00", limit: "3000.00" },
        status: 409,
      }),
    });
    const el = await mount(api);
    bookingRows(el).querySelector<HTMLElement>("[data-test=record-payment-bk-acme]")!.click();
    await flush(el);
    const dialog = paymentDialog(el);
    await dialog.updateComplete;
    const amount = dialog.shadowRoot!.querySelector("wt-price-input")!;
    const input = amount.shadowRoot!.querySelector("input")!;
    input.value = "3500.00";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await dialog.updateComplete;
    expect(dialog.shadowRoot!.querySelector("wt-input[name=taxId]")).toBeNull();
    dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=record-payment]")!.click();
    await flush(el);
    await dialog.updateComplete;
    const message = await formMessageOf(dialog.shadowRoot!.querySelector("wt-form-actions")!);
    expect(message?.textContent?.trim()).toBe(
      "This payment is over the €3,000.00 limit for a receipt.",
    );
    expect(
      dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-test=record-payment]",
      )!.disabled,
    ).toBe(false);
  });

  it("Email sends the address to the payment's own route", async () => {
    const api = stubApi([{ ...ACME, payments: [F3] }]);
    const el = await mount(api);
    bookingRows(el).querySelector<HTMLElement>("[data-test=email-payment-sale-f3]")!.click();
    await flush(el);
    const email = el.shadowRoot!.querySelector("wt-invoice-email-dialog")!;
    expect(email.open).toBe(true);
    expect(email.labels.heading).toBe("Email Full invoice F/3");
    email.send!("accounts@acme.example");
    await flush(el);
    expect(api.emailBookingPayment).toHaveBeenCalledWith(
      "bk-acme",
      "sale-f3",
      "accounts@acme.example",
      expect.stringMatching(/^[0-9a-f-]{36}$/),
    );
    expect(email.open).toBe(false);
  });

  it("keeps the Email dialog open with the address marked when the route refuses it", async () => {
    const api = stubApi([{ ...ACME, payments: [F3] }], {
      emailBookingPayment: vi.fn().mockRejectedValue({
        code: "management.request_invalid",
        params: { field: "recipient" },
      }),
    });
    const el = await mount(api);
    bookingRows(el).querySelector<HTMLElement>("[data-test=email-payment-sale-f3]")!.click();
    await flush(el);
    const email = el.shadowRoot!.querySelector("wt-invoice-email-dialog")!;
    email.send!("accounts@acme.example");
    await flush(el);
    expect(email.open).toBe(true);
    expect(email.refusal).toEqual({ recipient: true });
  });

  const emailDialog = (el: BookingsScreen) =>
    el.shadowRoot!.querySelector("wt-invoice-email-dialog")!;
  const clickEmail = async (el: BookingsScreen, saleId: string) => {
    bookingRows(el).querySelector<HTMLElement>(`[data-test=email-payment-${saleId}]`)!.click();
    await flush(el);
  };
  const cancelEmail = async (el: BookingsScreen) => {
    emailDialog(el).dispatchEvent(
      new CustomEvent("wt-invoice-email-cancel", { bubbles: true, composed: true }),
    );
    await flush(el);
  };

  const refusedWhileDelivering = async (payment: typeof S118 | typeof F3) => {
    const api = stubApi([{ ...ACME, payments: [payment] }], {
      emailBookingPayment: vi.fn().mockRejectedValue({ code: "invoice_delivery.active" }),
    });
    const el = await mount(api);
    await clickEmail(el, payment.saleId);
    emailDialog(el).send!("guest@example.com");
    await flush(el);
    expect(emailDialog(el).open).toBe(true);
    return emailDialog(el).refusal as { message: string };
  };

  it("says a receipt, not an invoice, is already waiting when its Email is refused for that", async () => {
    expect((await refusedWhileDelivering(S118)).message).toBe(
      "This receipt is already waiting for delivery.",
    );
  });

  it.each(["es", "gl-ES", "ca-ES", "ca-ES-valencia"] as const)(
    "says a receipt is already waiting in the person's language (%s)",
    async (language) => {
      setLocale(language);
      const words = BOOKINGS_STRINGS[language]["payment.receipt_delivery_active"];
      expect(words).toMatch(/\S/);
      expect((await refusedWhileDelivering(S118)).message).toBe(words);
    },
  );

  it("keeps the shared words when a full invoice's Email is refused because it is already waiting", async () => {
    const { message } = await refusedWhileDelivering(F3);
    expect(message).toBe(codeMessage("invoice_delivery.active"));
    expect(message).not.toBe("This receipt is already waiting for delivery.");
  });

  it("names a receipt in the Email dialog's heading", async () => {
    const el = await mount(stubApi([{ ...ACME, payments: [S118] }]));
    await clickEmail(el, "sale-s118");
    expect(emailDialog(el).labels.heading).toBe("Email Receipt S/118");
  });

  it("keeps the payment first chosen while its Email dialog is open", async () => {
    const api = stubApi([{ ...ACME, payments: [F3, S118] }]);
    const el = await mount(api);
    await clickEmail(el, "sale-f3");
    await clickEmail(el, "sale-s118");
    expect(emailDialog(el).labels.heading).toBe("Email Full invoice F/3");
    emailDialog(el).send!("accounts@acme.example");
    await flush(el);
    expect(api.emailBookingPayment).toHaveBeenCalledWith(
      "bk-acme",
      "sale-f3",
      "accounts@acme.example",
      expect.any(String),
    );
  });

  it("Cancel closes the Email dialog and sends nothing, and a second Cancel changes nothing", async () => {
    const api = stubApi([{ ...ACME, payments: [F3] }]);
    const el = await mount(api);
    await clickEmail(el, "sale-f3");
    expect(emailDialog(el).open).toBe(true);
    await cancelEmail(el);
    expect(emailDialog(el).open).toBe(false);
    await cancelEmail(el);
    expect(emailDialog(el).open).toBe(false);
    await clickEmail(el, "sale-f3");
    expect(emailDialog(el).open).toBe(true);
    expect(api.emailBookingPayment).not.toHaveBeenCalled();
  });

  it("sends one email while the first is still being sent", async () => {
    let finish!: () => void;
    const emailBookingPayment = vi.fn(
      () =>
        new Promise<{ id: string; status: string }>(
          (resolve) => (finish = () => resolve({ id: "delivery-1", status: "pending" })),
        ),
    );
    const el = await mount(stubApi([{ ...ACME, payments: [F3] }], { emailBookingPayment }));
    await clickEmail(el, "sale-f3");
    const email = emailDialog(el);
    void email.send!("accounts@acme.example");
    void email.send!("accounts@acme.example");
    await flush(el);
    expect(emailBookingPayment).toHaveBeenCalledTimes(1);
    finish();
    await flush(el);
    expect(email.open).toBe(false);
  });

  it("shows nothing from an email refused after its dialog was cancelled", async () => {
    let refuse!: (error: unknown) => void;
    const emailBookingPayment = vi.fn(
      () => new Promise<{ id: string; status: string }>((_resolve, reject) => (refuse = reject)),
    );
    const el = await mount(stubApi([{ ...ACME, payments: [F3] }], { emailBookingPayment }));
    await clickEmail(el, "sale-f3");
    void emailDialog(el).send!("accounts@acme.example");
    await flush(el);
    await cancelEmail(el);
    refuse({ code: "server.internal" });
    await flush(el);
    expect(emailDialog(el).open).toBe(false);
    expect(emailDialog(el).refusal).toBeUndefined();
  });

  it.each([true, false])(
    "names the missing receipt contact and links only for editors (%s)",
    async (editor) => {
      const el = await mount(
        stubApi([{ ...ACME, payments: [F3] }], {
          emailBookingPayment: vi.fn().mockRejectedValue({
            code: "invoice_delivery.email_unavailable",
            params: { receiptDepartmentId: "room" },
          }),
        }),
      );
      el.permissionContinuation = {
        snapshot: () => ({
          accountGeneration: 1,
          authenticated: true,
          permissions: editor ? ["venue.configure"] : [],
        }),
        subscribe: () => () => {},
        signIn: async () => "stopped",
        takeHandOver: () => undefined,
      };
      await clickEmail(el, "sale-f3");
      const email = emailDialog(el);
      await email.send!("accounts@acme.example");
      await flush(el);
      expect(email.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
        "The contact email address on receipts is missing.",
      );
      expect(
        email
          .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button[variant=link]")
          ?.shadowRoot?.querySelector("a")
          ?.getAttribute("href"),
      ).toBe(editor ? "/venue-operations/department/room/view/receipt" : undefined);
    },
  );

  it("keeps the Email dialog open with a refusal's message when the route refuses for another reason", async () => {
    const api = stubApi([{ ...ACME, payments: [F3] }], {
      emailBookingPayment: vi.fn().mockRejectedValue({ code: "server.internal" }),
    });
    const el = await mount(api);
    await clickEmail(el, "sale-f3");
    const email = emailDialog(el);
    void email.send!("accounts@acme.example");
    await flush(el);
    expect(email.open).toBe(true);
    expect(email.refusal).toEqual({
      message: "Request unsuccessful, please try again.",
      clearOnEdit: true,
    });
  });

  it("records one payment while the first is still being recorded", async () => {
    let finish!: () => void;
    const recordBookingPayment = vi.fn(
      () => new Promise<{ saleId: string }>((resolve) => (finish = () => resolve({ saleId: "s" }))),
    );
    const el = await mount(stubApi([ACME], { recordBookingPayment }));
    bookingRows(el).querySelector<HTMLElement>("[data-test=record-payment-bk-acme]")!.click();
    await flush(el);
    const record = () =>
      paymentDialog(el).dispatchEvent(
        new CustomEvent("record-booking-payment", {
          detail: {
            bookingId: "bk-acme",
            body: {
              amount: "1000.00",
              receivedOn: "2026-12-05",
              invoice: { kind: "ticket" },
              submissionId: "11111111-1111-4111-8111-111111111111",
            },
          },
          bubbles: true,
          composed: true,
        }),
      );
    record();
    record();
    await flush(el);
    expect(recordBookingPayment).toHaveBeenCalledTimes(1);
    finish();
    await flush(el);
  });
});
