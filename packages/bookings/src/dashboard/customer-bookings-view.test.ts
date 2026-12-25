import {
  type CustomerBookingsView,
  type DashboardBookingPayment,
  type DashboardCustomerBooking,
  type DashboardModuleContext,
} from "@waitron/dashboard-kit";
import { LitElement, html, nothing } from "lit";
import { customElement } from "lit/decorators.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BOOKINGS_DASHBOARD } from "./index.js";
import { t } from "./strings.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

const DEPOSIT: DashboardBookingPayment = {
  saleId: "s-2",
  documentSaleId: "s-2",
  invoiceNumber: "S/2",
  issuedOn: "2026-11-05",
  total: "30.00",
  kind: "ticket",
  waiting: false,
  left: null,
  purpose: "deposit",
  outcome: { kind: "given_back", on: "2026-11-19" },
  correctiveGoes: null,
  usedOn: null,
};
const BO: DashboardCustomerBooking = {
  id: "bk-bo",
  bookingDate: "2027-01-08",
  bookingTime: "21:00:00",
  partySize: 4,
  contactName: "Bo Li",
  contactPhone: "612 345 678",
  notes: null,
  tableId: null,
  tableName: null,
  tabId: null,
  status: "booked",
  payments: [],
};
const PAST: DashboardCustomerBooking = {
  ...BO,
  id: "bk-past",
  bookingDate: "2026-11-20",
  partySize: 3,
  tableName: "Terrace 5",
  status: "cancelled",
  payments: [DEPOSIT],
};
const TABLE = { id: "t-1", label: "Terrace 5", zoneId: "z", planTableId: null, createdAt: "" };

const changed = vi.fn(() => Promise.resolve());
const open = vi.fn();
const closed = vi.fn();

/** A page of results, as Find a customer gives them, with no word of its own about bookings. */
@customElement("test-customer-bookings-page")
class ResultsPage extends LitElement {
  ctx!: DashboardModuleContext;
  rows: DashboardCustomerBooking[] = [];
  view!: CustomerBookingsView;

  override connectedCallback() {
    super.connectedCallback();
    this.view = BOOKINGS_DASHBOARD.customerBookings!.create(this.ctx, {
      element: this,
      bookings: () => this.rows,
      changed,
      open,
      closed,
      focusLost: () => undefined,
    });
  }

  override render() {
    return html`<p>${this.view.refusal()}</p>
      ${this.rows.map((b) => html`<div id=${b.id}>${this.view.menu(b)}${this.view.payments(b)}</div>`)}
      ${this.view.windows()}`;
  }
}

afterEach(() => {
  cleanupWidgets();
  vi.clearAllMocks();
});

type Answers = Record<string, unknown>;

async function results(rows: DashboardCustomerBooking[], answers: Answers = {}) {
  const request = vi.fn(async (path: string, method?: string) => {
    const known: Answers = { "GET /management-api/tables": [TABLE], ...answers };
    const answer = known[`${method} ${path}`];
    if (answer === undefined) throw Object.assign(new Error(path), { code: "booking.not_found" });
    return typeof answer === "function" ? (answer as () => unknown)() : answer;
  });
  const ctx = {
    request: request as unknown as DashboardModuleContext["request"],
    invoicePreviewHref: (day: string, id: string) => `/invoices/${day}/${id}`,
  };
  const { el } = await mountWidget<ResultsPage>("test-customer-bookings-page", { ctx, rows });
  await expect.poll(() => request.mock.calls.length).toBeGreaterThan(0);
  const root = el.shadowRoot!;
  const items = (id: string) => [
    ...root.querySelectorAll<HTMLElement>(`#${id} wt-row-actions :is(wt-button, a)`),
  ];
  const form = () => root.querySelector("dashboard-booking-form")!;
  const facts = () => root.querySelector("dashboard-booking-facts")!.shadowRoot!;
  const factsOpen = () => facts().querySelector("wt-dialog")?.open ?? false;
  return { el, root, view: el.view, request, items, form, facts, factsOpen };
}

const text = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();

describe("a booking on another page", () => {
  it("has the ⋮ of Bookings, and none when no action is left", async () => {
    const { el, view, items } = await results([BO, PAST]);
    expect(items("bk-bo").map(text)).toEqual([
      "Seat…",
      "Record a payment…",
      "No-show",
      "Edit…",
      "Cancel booking",
    ]);
    expect(items("bk-past").map(text)).toEqual(["Email Receipt S/2…"]);
    expect(view.menu({ ...PAST, payments: [] })).toBe(nothing);
    items("bk-bo")[3]!.click();
    await el.updateComplete;
    expect(open).toHaveBeenCalledExactlyOnceWith("bk-bo");
  });

  it("cancels from the ⋮ and has the page read again", async () => {
    const { request, items } = await results([BO], {
      "POST /management-api/bookings/bk-bo/cancel": { correctives: [] },
    });
    items("bk-bo")[4]!.click();
    await expect.poll(() => changed.mock.calls.length).toBe(1);
    expect(request).toHaveBeenCalledWith("/management-api/bookings/bk-bo/cancel", "POST", {
      payments: [],
    });
  });

  it("seats its guests at a table of the venue, in a window of its own", async () => {
    const { root, request, items } = await results([BO], {
      "POST /management-api/bookings/bk-bo/seat": { tabId: "tab-1" },
    });
    items("bk-bo")[0]!.click();
    await expect.poll(() => root.querySelector("wt-modal")?.heading).toBe("Seat Bo Li");
    root.querySelector<HTMLElement>("[data-test=confirm-seat-bk-bo]")!.click();
    await expect.poll(() => changed.mock.calls.length).toBe(1);
    expect(request).toHaveBeenCalledWith("/management-api/bookings/bk-bo/seat", "POST", {
      tableId: "t-1",
    });
  });

  it("says that the tables could not be read, not that there is none", async () => {
    const failed = () => Promise.reject(Object.assign(new Error(), { code: "server.internal" }));
    const { el, root, view, items } = await results([BO], {
      "GET /management-api/tables": failed,
    });
    await expect.poll(() => items("bk-bo").map(text)[0]).toBe("Seat");
    expect(view.refusal()).toBeNull();
    items("bk-bo")[0]!.click();
    await el.updateComplete;
    expect(text(root.querySelector("p")!)).toBe("Tables could not be loaded.");
    view.clearRefusal();
    await el.updateComplete;
    expect(text(root.querySelector("p")!)).toBe("");
  });

  it("draws its payment with a link to the receipt, and what became of it", async () => {
    const { root } = await results([PAST]);
    expect(text(root.querySelector("#bk-past")!)).toContain(
      "Deposit: Receipt S/2 · €30.00 · 5 Nov 2026Refunded in cash · 19 Nov 2026",
    );
    expect(root.querySelector("#bk-past a[href^='/invoices']")!.getAttribute("href")).toBe(
      "/invoices/2026-11-05/s-2",
    );
  });

  it("names its party and status, and gives an address only while Bookings would open it", async () => {
    const { view } = await results([]);
    expect([view.guests(BO), view.guests({ ...BO, partySize: 1 })]).toEqual([
      "4 guests",
      "1 guest",
    ]);
    expect(view.status(PAST)).toBe("Cancelled");
    expect(view.href(BO)).toBe("/bookings/date/2027-01-08/booking/bk-bo");
    expect(view.href(PAST)).toBeUndefined();
  });
});

describe("opening a booking by its id", () => {
  it("opens the booking window of one still booked, from the row it stands on", async () => {
    const { el, view, request, form } = await results([BO]);
    await view.open("bk-bo");
    await el.updateComplete;
    expect(form()).toMatchObject({ open: true, booking: BO });
    expect(request.mock.calls.map(([path]) => path)).toEqual(["/management-api/tables"]);
    form().dispatchEvent(new CustomEvent("wt-close"));
    expect(closed).toHaveBeenCalledExactlyOnceWith("bk-bo");
  });

  it("reads one that is on no row, and shows a past one's facts", async () => {
    const { view, facts, factsOpen, form } = await results([], {
      "GET /management-api/bookings/bk-past": PAST,
    });
    await view.open("bk-past");
    await expect.poll(factsOpen).toBe(true);
    expect(form().open).toBe(false);
    expect([...facts().querySelectorAll("dl.details > div")].map(text)).toEqual([
      "Name Bo Li",
      "Phone 612 345 678",
      "Date 20 Nov 2026",
      "Time 21:00",
      "Party size 3",
      "Table Terrace 5",
      "Status Cancelled",
    ]);
    expect(facts().querySelector("wt-dialog")!.heading).toBe("Booking");
    expect([...facts().querySelectorAll(".payment-line")].map(text)).toEqual([
      "Deposit: Receipt S/2 · €30.00 · 5 Nov 2026",
      "Refunded in cash · 19 Nov 2026",
    ]);
    const close = facts().querySelector<HTMLElement>("wt-form-actions wt-button")!;
    expect(text(close)).toBe("Close");
    close.click();
    await expect.poll(factsOpen).toBe(false);
    await expect.poll(() => closed.mock.calls).toEqual([["bk-past"]]);
  });

  it("leaves out the phone and the table of a booking without them", async () => {
    const bare = { ...PAST, contactPhone: null, tableName: null, payments: [] };
    const { view, facts, factsOpen } = await results([bare]);
    await view.open("bk-past");
    await expect.poll(factsOpen).toBe(true);
    expect([...facts().querySelectorAll("dt")].map(text)).toEqual(
      ["contact_name", "date", "time", "party_size", "status"].map((key) =>
        t(`booking.${key}` as Parameters<typeof t>[0]),
      ),
    );
  });

  it("hands the page the refusal of a booking that is not there", async () => {
    const { view, factsOpen } = await results([]);
    await expect(view.open("bk-gone")).rejects.toMatchObject({ code: "booking.not_found" });
    expect(factsOpen()).toBe(false);
  });

  it("closes what it opened, and opens nothing for an answer that comes after", async () => {
    let answer!: (booking: DashboardCustomerBooking) => void;
    const { el, view, form, factsOpen } = await results([BO], {
      "GET /management-api/bookings/bk-past": () => new Promise((resolve) => (answer = resolve)),
    });
    const late = view.open("bk-past");
    view.close();
    answer(PAST);
    await late;
    await el.updateComplete;
    expect(factsOpen()).toBe(false);
    await view.open("bk-bo");
    await el.updateComplete;
    expect(form().open).toBe(true);
    view.close();
    await el.updateComplete;
    expect(form().open).toBe(false);
  });
});
