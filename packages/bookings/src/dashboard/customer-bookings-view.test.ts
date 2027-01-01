import {
  LiveData,
  type CustomerBookingsView,
  type DashboardCustomerBooking,
  type DashboardModuleContext,
} from "@waitron/dashboard-kit";
import { LitElement, html, nothing } from "lit";
import { customElement } from "lit/decorators.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BO, PAST } from "../testing/customer-bookings.js";
import type { Booking } from "./client.js";
import { BOOKINGS_DASHBOARD } from "./index.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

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
      ${this.rows.map((b) => html`<div id=${b.id}>${this.view.menu(b)}</div>`)}
      ${this.view.windows()}`;
  }
}

afterEach(() => {
  cleanupWidgets();
  vi.clearAllMocks();
});

type Answers = Record<string, unknown>;

async function results(
  rows: DashboardCustomerBooking[],
  answers: Answers = {},
  liveData?: LiveData,
) {
  const request = vi.fn(async (path: string, method?: string) => {
    const known: Answers = { "GET /management-api/tables": [TABLE], ...answers };
    const answer = known[`${method} ${path}`];
    if (answer === undefined) throw Object.assign(new Error(path), { code: "booking.not_found" });
    return typeof answer === "function" ? (answer as () => unknown)() : answer;
  });
  const ctx = {
    liveData,
    request: request as unknown as DashboardModuleContext["request"],
    invoicePreviewHref: (day: string, id: string) => `/invoices/${day}/${id}`,
  };
  const { el } = await mountWidget<ResultsPage>("test-customer-bookings-page", { ctx, rows });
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
  it("reads the venue's tables once a booking that can use one is there, and not before", async () => {
    const { el, request } = await results([PAST]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(request).not.toHaveBeenCalled();
    el.rows = [PAST, BO];
    el.requestUpdate();
    await expect.poll(() => request.mock.calls.length).toBe(1);
    el.requestUpdate();
    await el.updateComplete;
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "/management-api/tables",
      "GET",
      undefined,
      expect.anything(),
    );
  });

  it("links a booking after midnight to the evening’s diary", async () => {
    const { view } = await results([BO]);
    expect(view.href({ ...BO, bookingDate: "2026-08-21", businessDay: "2026-08-20" })).toBe(
      "/bookings/date/2026-08-20/booking/bk-bo",
    );
  });

  it("offers Seat only for results on the current business day", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      const at = (hours: number) => new Date(Date.now() + hours * 3600000).toISOString();
      const rows = [-24, 0, 24].map((offset, i) => ({
        ...BO,
        id: "guest-" + i,
        seatDay: { startAt: at(offset - 12), endAt: at(offset + 12) },
      }));
      const { el, items } = await results(rows);
      const seats = () =>
        rows.map(({ id }) =>
          items(id)
            .map(text)
            .some((label) => label.startsWith("Seat")),
        );
      expect(seats()).toEqual([false, true, false]);
      expect(items("guest-2").map(text)).toContain("Edit…");
      await vi.advanceTimersByTimeAsync(12 * 3600000);
      await el.updateComplete;
      expect(seats()).toEqual([false, false, true]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("has the ⋮ of Bookings, and none when no action is left", async () => {
    const { el, view, items } = await results([BO, PAST]);
    await expect
      .poll(() => items("bk-bo").map(text))
      .toEqual(["Seat…", "Record a payment…", "No-show", "Edit…", "Cancel booking"]);
    expect(items("bk-past").map(text)).toEqual(["Email Receipt S/2…"]);
    expect(view.menu({ ...PAST, payments: [] })).toBe(nothing);
    items("bk-bo")[3]!.click();
    await el.updateComplete;
    expect(open).toHaveBeenCalledExactlyOnceWith("bk-bo");
  });

  it("asks for a table only where the booking's own department has a free one", async () => {
    const inBar = { ...TABLE, department: { id: "bar", name: "Bar" } };
    const inRoom = { ...TABLE, id: "t-2", department: { id: "room", name: "Room" }, inUse: true };
    const booked: Booking[] = [
      { ...BO, id: "bk-bar", departmentId: "bar" },
      { ...BO, id: "bk-room", departmentId: "room" },
    ];
    const { items } = await results(booked, { "GET /management-api/tables": [inBar, inRoom] });
    await expect.poll(() => text(items("bk-bar")[0]!)).toBe("Seat…");
    expect(text(items("bk-room")[0]!)).toBe("Seat");
  });

  it("seats its guests at a table of the venue, in a window of its own, and has the page read again", async () => {
    const { root, request, items } = await results([BO], {
      "POST /management-api/bookings/bk-bo/seat": { tabId: "tab-1" },
    });
    await expect.poll(() => text(items("bk-bo")[0]!)).toBe("Seat…");
    items("bk-bo")[0]!.click();
    await expect.poll(() => root.querySelector("wt-modal")?.heading).toBe("Seat Bo Li");
    root.querySelector<HTMLElement>("[data-test=confirm-seat-bk-bo]")!.click();
    await expect.poll(() => changed.mock.calls.length).toBe(1);
    expect(request).toHaveBeenCalledWith("/management-api/bookings/bk-bo/seat", "POST", {
      tableId: "t-1",
    });
  });

  it("keeps a refused Seat when a new table list arrives", async () => {
    const liveData = new LiveData();
    const { view, items, el, request } = await results(
      [{ ...BO, tables: [{ id: "removed", name: "Terrace 5" }] }],
      {
        "POST /management-api/bookings/bk-bo/seat": () =>
          Promise.reject({ code: "booking.table_required" }),
      },
      liveData,
    );
    items("bk-bo")[0]!.click();
    const message = "There is no table to seat this booking.";
    await expect.poll(() => view.refusal()).toBe(message);
    liveData.invalidate([{ type: "dining_tables" }]);
    await expect
      .poll(() => request.mock.calls.filter(([url]) => url.endsWith("/tables")).length)
      .toBe(2);
    await el.updateComplete;
    expect(view.refusal()).toBe(message);
  });

  it("offers no list of tables while every one is in use, and clears its refusal once one is free", async () => {
    const liveData = new LiveData();
    let tables = [
      { ...TABLE, inUse: true as const },
      { ...TABLE, id: "t-2", inUse: true as const },
    ];
    const { root, view, items, request } = await results(
      [BO],
      { "GET /management-api/tables": () => tables },
      liveData,
    );
    const reads = () => request.mock.calls.filter(([url]) => url.endsWith("/tables")).length;
    await expect.poll(reads).toBe(1);
    await expect.poll(() => text(items("bk-bo")[0]!)).toBe("Seat");
    items("bk-bo")[0]!.click();
    const message = "There is no table to seat this booking.";
    await expect.poll(() => view.refusal()).toBe(message);
    expect(root.querySelector("wt-modal")).toBeNull();
    tables = [tables[1]!, tables[0]!];
    liveData.invalidate([{ type: "party_tables" }]);
    await expect.poll(reads).toBe(2);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(view.refusal()).toBe(message);
    tables = [TABLE as never];
    liveData.invalidate([{ type: "party_tables" }]);
    await expect.poll(() => text(items("bk-bo")[0]!)).toBe("Seat…");
    expect(view.refusal()).toBeNull();
  });

  it("judges its refusal by the booking's department once the booking has left the page", async () => {
    const liveData = new LiveData();
    const inBar = { ...TABLE, department: { id: "bar", name: "Bar" } };
    const inRoom = { ...TABLE, id: "t-2", department: { id: "room", name: "Room" } };
    let tables: object[] = [
      { ...inBar, inUse: true },
      { ...inRoom, inUse: true },
    ];
    const bar: Booking = { ...BO, id: "bk-bar", departmentId: "bar" };
    const room: Booking = { ...BO, id: "bk-room", departmentId: "room" };
    const { el, view, items, request } = await results(
      [bar, room],
      { "GET /management-api/tables": () => tables },
      liveData,
    );
    const reads = () => request.mock.calls.filter(([url]) => url.endsWith("/tables")).length;
    await expect.poll(reads).toBe(1);
    items("bk-room")[0]!.click();
    const message = "There is no table to seat this booking.";
    await expect.poll(() => view.refusal()).toBe(message);
    el.rows = [bar];
    el.requestUpdate();
    await el.updateComplete;
    tables = [inBar, { ...inRoom, inUse: true }];
    liveData.invalidate([{ type: "party_tables" }]);
    await expect.poll(() => text(items("bk-bar")[0]!)).toBe("Seat…");
    expect(view.refusal()).toBe(message);
    tables = [{ ...inBar, inUse: true }, inRoom];
    liveData.invalidate([{ type: "party_tables" }]);
    await expect.poll(() => text(items("bk-bar")[0]!)).toBe("Seat");
    expect(view.refusal()).toBeNull();
  });

  it.each([true, false])(
    "distinguishes a failed read from an empty list when retry finds tables: %s",
    async (hasTables) => {
      const failed = () => Promise.reject(Object.assign(new Error(), { code: "server.internal" }));
      const { el, root, view, items, request } = await results([BO], {
        "GET /management-api/tables": failed,
      });
      await expect.poll(() => items("bk-bo").map(text)[0]).toBe("Seat");
      expect(view.refusal()).toBeNull();
      items("bk-bo")[0]!.click();
      await el.updateComplete;
      expect(view.refusal()).toBeNull();
      expect(view.tableFailure()?.subject).toBe("Tables could not be loaded.");
      request.mockResolvedValueOnce(hasTables ? [TABLE] : []);
      await view.tableFailure()!.retry();
      await expect.poll(() => text(items("bk-bo")[0]!)).toBe(hasTables ? "Seat…" : "Seat");
      expect(view.tableFailure()).toBeUndefined();
      expect(view.refusal()).toBe(hasTables ? null : "There is no table to seat this booking.");
      expect(request.mock.calls.map(([url, method]) => [url, method])).toEqual(
        Array(2).fill(["/management-api/tables", "GET"]),
      );
      view.clearRefusal();
      await el.updateComplete;
      expect(text(root.querySelector("p")!)).toBe("");
    },
  );
});

describe("opening a booking by its id", () => {
  const guest = { email: "bo@example.com", language: "es", allergens: ["milk", "nuts"] };

  it.each([
    ["none of the guest's details when only the note is changed", false, {}],
    ["null for the allergies alone when only they are taken out", true, { allergens: null }],
  ])("shows a found booking's saved details, and sends %s", async (_, clears, named) => {
    const { el, view, request, form } = await results([BO], {
      "GET /management-api/bookings/bk-bo": { ...BO, ...guest },
      "PATCH /management-api/bookings/bk-bo": {},
    });
    await view.open("bk-bo");
    await el.updateComplete;
    const root = form().shadowRoot!;
    const fields = root.querySelector("booking-guest-fields")!;
    expect(fields.value).toEqual(guest);
    await fields.updateComplete;
    root
      .querySelector("[name=notes]")!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Terrace" } }));
    if (clears)
      fields.shadowRoot!.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
    await form().updateComplete;
    root.querySelector<HTMLElement>("[data-test=confirm]")!.click();
    const sent = () => request.mock.calls.filter(([, method]) => method === "PATCH");
    await expect.poll(sent).toHaveLength(1);
    expect(sent()[0]).toEqual([
      "/management-api/bookings/bk-bo",
      "PATCH",
      { notes: "Terrace", ...named },
    ]);
  });

  it("opens nothing when a found booking cannot be read in full", async () => {
    const { el, view, form } = await results([BO]);
    await expect(view.open("bk-bo")).rejects.toMatchObject({ code: "booking.not_found" });
    await el.updateComplete;
    expect(form().open).toBe(false);
  });

  it("opens the booking window of one still booked, from the row it stands on", async () => {
    const full = { ...BO, email: null, language: null, allergens: null };
    const { el, view, request, form } = await results([full]);
    await view.open("bk-bo");
    await el.updateComplete;
    expect(form()).toMatchObject({ open: true, booking: full });
    expect(request.mock.calls.map(([path]) => path)).toEqual([
      "/management-api/tables",
      "/management-api/bookings/preview",
    ]);
    form().dispatchEvent(new CustomEvent("wt-close"));
    expect(closed).toHaveBeenCalledExactlyOnceWith("bk-bo");
  });

  it("offers the tables in the window of a booking that is on no row", async () => {
    const { view, form } = await results([], { "GET /management-api/bookings/bk-bo": BO });
    await view.open("bk-bo");
    await expect.poll(() => form().tables).toEqual([TABLE]);
    expect(form().open).toBe(true);
  });

  it("shows where a past booking was refunded in the customer's facts", async () => {
    const { view, facts, factsOpen } = await results([], {
      "GET /management-api/bookings/bk-past": {
        ...PAST,
        payments: [
          {
            ...PAST.payments[0]!,
            note: "Transfer 34",
            outcome: {
              kind: "given_back",
              on: "2026-11-19",
              place: "outside_waitron",
              note: "Return 35",
            },
          },
          {
            ...PAST.payments[0]!,
            saleId: "second",
            outcome: {
              kind: "given_back",
              on: "2026-11-19",
              place: { name: "Bar", opening: "failed" as const },
            },
          },
        ],
      },
    });
    await view.open("bk-past");
    await expect.poll(factsOpen).toBe(true);
    expect(facts().textContent).toMatch(
      /Note: Transfer 34.*Refunded outside Waitron.*Note: Return 35/s,
    );
    expect(facts().textContent).toContain("Refunded outside Waitron · 19 Nov 2026");
    expect(facts().textContent).toContain("Refunded from Bar drawer · 19 Nov 2026");
    expect(facts().textContent).toContain("Drawer didn’t open");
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
    expect([...facts().querySelectorAll('[part="booking-payment-line"]')].map(text)).toEqual([
      "Advance payment: Receipt S/2 · €30.00 · outside Waitron · 5 Nov 2026",
      "Refunded from Bar drawer · 19 Nov 2026",
    ]);
    expect(facts().querySelector("a")!.getAttribute("href")).toBe("/invoices/2026-11-05/s-2");
    const close = facts().querySelector<HTMLElement>("wt-form-actions wt-button")!;
    expect(text(close)).toBe("Close");
    close.click();
    await expect.poll(factsOpen).toBe(false);
    await expect.poll(() => closed.mock.calls).toEqual([["bk-past"]]);
  });

  it("leaves out the phone and the table of a booking without them", async () => {
    const bare = { ...PAST, contactPhone: null, tables: [], payments: [] };
    const { view, facts, factsOpen } = await results([bare]);
    await view.open("bk-past");
    await expect.poll(factsOpen).toBe(true);
    const labels = [...facts().querySelectorAll("dt")].map(text);
    expect(labels).toEqual(["Name", "Date", "Time", "Party size", "Status"]);
  });

  it("closes what it opened, and opens nothing for an answer that comes after", async () => {
    let answer!: (booking: DashboardCustomerBooking) => void;
    const { el, view, form, factsOpen } = await results([BO], {
      "GET /management-api/bookings/bk-bo": BO,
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
