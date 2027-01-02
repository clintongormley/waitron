import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { page, userEvent } from "vitest/browser";
import { captureAppLinks, NavigationGuard } from "@waitron/ui";
import type { WtBanner } from "@waitron/ui/src/components/wt-banner.js";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { chooseOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { bookingRows, cleanupWidgets, mountWidget } from "./test-helpers.js";
import { codeMessage, currentLocale, setLocale } from "@waitron/dashboard-kit";
import { BOOKINGS_STRINGS, bookingStatusName, t, tf } from "./strings.js";
import { today } from "./date-utils.js";
import type { Booking, BookingApi, DashboardTable } from "./client.js";
import type { BookingForm } from "./booking-form.js";
import { BookingsScreen } from "./bookings-screen.js";

const TABLES: DashboardTable[] = [
  { id: "t-1", label: "Table 1", zoneId: "z1", planTableId: null, createdAt: "2026-01-01" },
  { id: "t-2", label: "Table 2", zoneId: "z1", planTableId: null, createdAt: "2026-01-01" },
];

function booking(overrides: Partial<Booking> = {}): Booking {
  return {
    id: "bk-1",
    bookingDate: "2026-08-20",
    bookingTime: "20:00:00",
    partySize: 4,
    contactName: "Morgan",
    contactPhone: null,
    notes: null,
    tables: [],
    tabId: null,
    status: "booked",
    payments: [],
    ...overrides,
  };
}

// Two bookings supplied OUT of time order, so a passing "ordered by time" assertion proves the screen
// orders them rather than trusting insert order.
const BOOKINGS: Booking[] = [
  booking({ id: "bk-late", bookingTime: "20:00:00", contactName: "Morgan" }),
  booking({
    id: "bk-early",
    bookingTime: "13:30:00",
    contactName: "Taylor",
    tables: [{ id: "t-2", name: "Table 2" }],
  }),
];

function stubApi(overrides: Partial<BookingApi> = {}): BookingApi {
  return {
    listRequests: async () => [],
    listPauses: async () => [],
    listTables: vi.fn().mockResolvedValue(TABLES),
    listBookings: vi.fn().mockResolvedValue(BOOKINGS),
    createBooking: vi.fn().mockResolvedValue({ id: "bk-new" }),
    updateBooking: vi.fn().mockResolvedValue(undefined),
    seatBooking: vi.fn().mockResolvedValue({ tabId: "tab-9" }),
    cancelBooking: vi.fn().mockResolvedValue(undefined),
    markNoShow: vi.fn().mockResolvedValue(undefined),
    completeBooking: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as BookingApi;
}

async function flush(el: BookingsScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

const actionWarning = (el: BookingsScreen) =>
  el.shadowRoot!.querySelector<WtBanner>('wt-banner[variant="floating-dismissible"][role="alert"]');

const form = (el: BookingsScreen): BookingForm =>
  el.shadowRoot!.querySelector("dashboard-booking-form")!;

function emitFromChild(child: Element, type: string, detail: unknown): void {
  child.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
}

async function click(el: BookingsScreen, testId: string): Promise<void> {
  const selector = `[data-test="${testId}"]`;
  const button =
    el.shadowRoot!.querySelector<HTMLElement>(selector) ??
    [...el.shadowRoot!.querySelectorAll("wt-data-table")]
      .map((table) => table.shadowRoot!.querySelector<HTMLElement>(selector))
      .find(Boolean);
  button!.click();
  await el.updateComplete;
}

afterEach(cleanupWidgets);

function startAt(address: string): void {
  const previous = { state: history.state, href: location.href };
  history.replaceState(null, "", address);
  onTestFinished(() => history.replaceState(previous.state, "", previous.href));
}

describe("bookings-screen", () => {
  it("loads the tables and today's bookings on connect", async () => {
    const api = stubApi();
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    expect(api.listTables).toHaveBeenCalledTimes(1);
    expect(api.listBookings).toHaveBeenCalledWith(today());
  });

  it("keeps a booking after midnight last and opens it on the evening's list", async () => {
    startAt("/bookings");
    const night = {
      ...booking(),
      id: "night",
      bookingDate: "2026-08-21",
      bookingTime: "00:15:00",
      businessDay: "2026-08-20",
    };
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi({
        listBookings: async (day) => (day === night.bookingDate ? [] : [night, ...BOOKINGS]),
      }),
    });
    await flush(el);
    const times = [...bookingRows(el).querySelectorAll("[data-test=row-time] strong")];
    expect.soft(times.map((t) => t.textContent!.trim())).toEqual(["13:30", "20:00", "00:15"]);
    expect(bookingRows(el).querySelector("[data-test=edit-night]")!.getAttribute("href")).toBe(
      "/bookings/date/2026-08-20/booking/night",
    );
    await click(el, "edit-night");
    await flush(el);
    expect(location.pathname).toBe("/bookings/date/2026-08-20/booking/night");
    expect(form(el).booking?.bookingDate).toBe("2026-08-21");
  });

  it("counts no-shows but not cancellations, keeps midnight in service order and puts other times last", async () => {
    setLocale("en-GB");
    const diary = {
      department: "Terrace",
      period: "Dinner",
      timeZone: "UTC",
    };
    const bookings = [
      booking({ id: "outside", bookingTime: "08:00", diary: { ...diary, period: null } }),
      booking({
        id: "night",
        bookingDate: "2026-08-21",
        bookingTime: "00:30",
        contactName: "Night",
        status: "no_show",
        partySize: 1,
        diary,
      }),
      booking({
        id: "cancelled",
        bookingTime: "23:55",
        contactName: "Cancelled",
        status: "cancelled",
        diary,
      }),
      booking({ id: "evening", bookingTime: "23:30", contactName: "Evening", diary }),
    ];
    const api = stubApi({ listBookings: vi.fn().mockResolvedValue(bookings) });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    const groups = el.shadowRoot!.querySelectorAll(".list section");
    expect(groups).toHaveLength(2);
    const starts = (group: Element) =>
      [...group.querySelector("wt-data-table")!.shadowRoot!.querySelectorAll("thead th")].map(
        (cell) => cell.getBoundingClientRect().left,
      );
    expect(starts(groups[0]!)).toEqual(starts(groups[1]!));
    expect(groups[0]!.querySelector("h2")!.textContent).toContain("Dinner");
    expect(groups[0]!.querySelector("h2")!.textContent).toContain("2 bookings, 5 guests");
    expect(
      [
        ...groups[0]!
          .querySelector("wt-data-table")!
          .shadowRoot!.querySelectorAll("[data-test=row-name]"),
      ].map((n) => n.textContent!.trim()),
    ).toEqual(["Evening", "Cancelled", "Night"]);
    expect(groups[1]!.querySelector("h2")!.textContent).toContain("Other times");
    expect(groups[1]!.querySelector("h2")!.textContent).toContain("1 booking, 4 guests");
  });

  it("keeps a dinner menu open when the first lunch booking arrives", async () => {
    const diary = { department: "Bar", period: "Dinner", timeZone: "UTC" };
    const dinner = booking({ diary });
    const listBookings = vi.fn().mockResolvedValue([dinner]);
    const liveData = new LiveData();
    const api = Object.assign(stubApi({ listBookings }), { liveData });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    const menu = bookingRows(el).querySelector("wt-row-actions")!.shadowRoot!;
    await userEvent.click(menu.querySelector("button")!);
    expect(menu.querySelector(":popover-open")).not.toBeNull();
    listBookings.mockResolvedValue([
      booking({ id: "lunch", bookingTime: "12:00", diary: { ...diary, period: "Lunch" } }),
      dinner,
    ]);
    liveData.invalidate([{ type: "bookings" }]);
    await expect.poll(() => el.shadowRoot!.querySelectorAll(".list section").length).toBe(2);
    expect(menu.querySelector(":popover-open")).not.toBeNull();
  });

  it("keeps the second Bar service after Lunch when both services have the same name", async () => {
    setLocale("en-GB");
    const arrival = (bookingTime: string, period: string, opening: string) =>
      booking({
        id: bookingTime,
        bookingTime,
        diary: {
          department: "Terrace",
          period,
          periodStart: `2026-08-20T${opening}:00Z`,
          timeZone: "UTC",
        },
      });
    const api = stubApi({
      listBookings: vi
        .fn()
        .mockResolvedValue([
          arrival("10:00", "Bar", "09:00"),
          arrival("11:30", "Bar", "09:00"),
          arrival("13:15", "Lunch", "13:00"),
          arrival("18:00", "Bar", "17:00"),
        ]),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    expect(
      [...el.shadowRoot!.querySelectorAll(".list h2")].map((n) => n.textContent!.trim()),
    ).toEqual(["Bar 2 bookings, 8 guests", "Lunch 1 booking, 4 guests", "Bar 1 booking, 4 guests"]);
  });

  it("separates departments even on a closed day", async () => {
    setLocale("en-GB");
    const bookings = ["Bar", "Terrace"].map((department) =>
      booking({
        id: department,
        departmentId: department,
        diary: {
          department,
          period: null,
          timeZone: "UTC",
        },
      }),
    );
    const api = stubApi({ listBookings: vi.fn().mockResolvedValue(bookings) });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    expect(
      [...el.shadowRoot!.querySelectorAll(".list h2")].map((h) => h.textContent!.trim()),
    ).toEqual([
      "Bar · Other times 1 booking, 4 guests",
      "Terrace · Other times 1 booking, 4 guests",
    ]);
  });

  it.each(["ca-ES", "es-ES", "gl-ES", "eu-ES"])(
    "keeps wide %s statuses on one line across services",
    async (locale) => {
      const previous = currentLocale();
      onTestFinished(() => setLocale(previous));
      setLocale(locale);
      const diary = { department: "Bar", period: "Lunch", timeZone: "UTC" };
      const api = stubApi({
        listBookings: vi
          .fn()
          .mockResolvedValue([
            booking({ diary }),
            booking({ id: "missed", status: "no_show", diary }),
            booking({ id: "done", status: "completed" }),
            booking({ id: "sat", status: "seated", tables: [{ id: "1", name: "Table 1" }] }),
          ]),
      });
      const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      await flush(el);
      await document.fonts.ready;
      const cells = [...el.shadowRoot!.querySelectorAll("wt-data-table")].flatMap((table) => [
        ...table.shadowRoot!.querySelectorAll("[data-test=row-status]"),
      ]);
      expect(cells).toHaveLength(4);
      expect(new Set(cells.map((cell) => cell.getBoundingClientRect().left)).size).toBe(1);
      expect(cells[1]!.getClientRects()).toHaveLength(1);
    },
  );

  it("keeps Complete aligned with Seat and the Catalan picker label on one line", async () => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale("ca-ES");
    const api = stubApi({
      listBookings: vi
        .fn()
        .mockResolvedValue([
          booking({ id: "sat", status: "seated", tables: [{ id: "1", name: "Table 1" }] }),
          booking(),
        ]),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await document.fonts.ready;
    const rows = bookingRows(el);
    const seat = rows.querySelector("[data-test=seat-bk-1]")!;
    const complete = rows.querySelector("[data-test=complete-sat]")!;
    expect
      .soft(complete.getBoundingClientRect().right)
      .toBeCloseTo(seat.getBoundingClientRect().right, 0);
    const label = document.createRange();
    label.selectNodeContents(seat);
    expect(new Set([...label.getClientRects()].map((r) => r.top)).size).toBe(1);
  });

  it("separates plain table names from each other and from double bookings on a phone", async () => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale("en-GB");
    const tables = ["4", "5", "6", "7"].map((id) => ({ id, name: "Table " + id }));
    const times = { arrivesAt: "2026-08-20T20:00:00Z", untilAt: "2026-08-20T22:00:00Z" };
    const api = stubApi({
      listBookings: vi
        .fn()
        .mockResolvedValue([
          booking({ ...times, tables }),
          booking({ ...times, id: "other", tables: [tables[0]!, tables[3]!] }),
        ]),
    });
    const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    host.style.inlineSize = "390px";
    await flush(el);
    const detail = () =>
      bookingRows(el).querySelector('[data-row-key="bk-1"] [part="phone-row-detail"]');
    await expect.poll(detail).toBeTruthy();
    expect
      .soft(detail()!.textContent!.replace(/\s+/g, " "))
      .toContain("4 guests · Table 5, Table 6");
    const [first, second] = [...detail()!.querySelectorAll("wt-lozenge")].map((b) =>
      b.getBoundingClientRect(),
    );
    expect(Math.max(second!.top - first!.bottom, second!.left - first!.right)).toBeGreaterThan(0);
  });

  it("warns about a waiting request's table, and leaves guests' requests out of the count", async () => {
    setLocale("en-GB");
    const times = { arrivesAt: "2026-08-20T20:00:00Z", untilAt: "2026-08-20T22:00:00Z" };
    const tables = [{ id: "4", name: "Table 4" }];
    const api = stubApi({
      listBookings: vi
        .fn()
        .mockResolvedValue([
          booking({ ...times, tables }),
          booking({ ...times, tables, id: "asks", status: "requested" }),
          booking({ ...times, id: "waits", status: "requested" }),
          ...(["declined", "withdrawn", "missed"] as const).map((status) =>
            booking({ ...times, tables, id: status, status }),
          ),
        ]),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    const row = (id: string) => bookingRows(el).querySelector(`[data-row-key="${id}"]`)!;
    expect
      .soft(el.shadowRoot!.querySelector(".list h2")!.textContent)
      .toContain("1 booking, 4 guests");
    expect.soft(row("bk-1").textContent).toContain("Table 4 is booked twice");
    expect.soft(row("asks").textContent).toContain("Table 4 is booked twice");
    expect.soft(row("waits").textContent).toContain("No table");
    for (const id of ["declined", "withdrawn", "missed"])
      expect.soft(row(id).querySelector("wt-lozenge")).toBeNull();
  });

  it("marks overlapping tables across periods, but not a back-to-back or cancelled party", async () => {
    setLocale("en-GB");
    const shared = { id: "4", name: "Table 4" };
    const arrival = (hour: number, status: Booking["status"] = "booked") =>
      booking({
        id: String(hour),
        status,
        bookingTime: `${hour}:00`,
        tables: [shared],
        arrivesAt: `2026-08-20T${hour}:00:00Z`,
        untilAt: `2026-08-20T${hour + 2}:00:00Z`,
        diary: {
          department: "Bar",
          period: hour === 14 ? "Lunch" : null,
          timeZone: "UTC",
        },
      });
    const bookings = [
      arrival(14, "seated"),
      arrival(15),
      arrival(16, "cancelled"),
      arrival(17),
      booking({ id: "released", status: "seated", tables: [] }),
      booking(),
    ];
    const api = stubApi({ listBookings: vi.fn().mockResolvedValue(bookings) });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    const warnings = [...el.shadowRoot!.querySelectorAll("wt-data-table")].flatMap((table) => [
      ...table.shadowRoot!.querySelectorAll("wt-lozenge[tone=warning]"),
    ]);
    expect.soft(warnings.every((warning) => warning.hasAttribute("wrap"))).toBe(true);
    expect(warnings.map((n) => n.textContent!.trim())).toEqual([
      "Table 4 is booked twice",
      "Table 4 is booked twice",
      "No table",
    ]);
  });

  it("shows the calendar date and venue time range for a booking after midnight", async () => {
    setLocale("en-GB");
    const late = booking({
      bookingDate: "2026-08-21",
      businessDay: "2026-08-20",
      bookingTime: "00:30:00",
      untilAt: "2026-08-21T00:30:00Z",
      diary: {
        department: "Bar",
        period: "Dinner",
        timeZone: "Europe/Madrid",
      },
    });
    const api = stubApi({
      listTables: vi.fn().mockResolvedValue([]),
      listBookings: vi.fn().mockResolvedValue([late]),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    const time = bookingRows(el).querySelector("[data-test=row-time]")!.textContent!;
    expect(time).toContain("21 Aug");
    expect(time).toContain("00:30–02:30");
    expect(bookingRows(el).querySelector("wt-lozenge")).toBeNull();
    expect(bookingRows(el).querySelector("[data-test=edit-bk-1]")!.getAttribute("href")).toBe(
      "/bookings/date/2026-08-20/booking/bk-1",
    );
  });

  it.each([390, 1280])(
    "offers Seat only inside the venue's business day at %i px",
    async (width) => {
      const startAt = "2026-08-20T04:00:00.000Z";
      const endAt = "2026-08-21T04:00:00.000Z";
      const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse(startAt));
      onTestFinished(() => {
        now.mockRestore();
      });
      const party = booking({
        diary: { department: "Bar", period: "Dinner", timeZone: "Europe/Madrid" },
        seatDay: { startAt, endAt },
      });
      const api = stubApi({ listBookings: vi.fn().mockResolvedValue([party]) });
      const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      host.style.inlineSize = `${width}px`;
      const root = el.shadowRoot!;
      const seat = () =>
        root.querySelector("wt-data-table")?.shadowRoot?.querySelector("[data-test=seat-bk-1]");
      await expect.poll(seat).toBeTruthy();
      now.mockReturnValue(Date.parse(endAt));
      el.requestUpdate();
      await flush(el);
      expect(seat()).toBeNull();
      now.mockReturnValue(Date.parse(startAt) - 1);
      el.requestUpdate();
      await flush(el);
      expect(seat()).toBeNull();
    },
  );

  it("closes the table chooser when the booking day ends", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      const startAt = new Date().toISOString();
      const endAt = new Date(Date.now() + 60000).toISOString();
      const list = BOOKINGS.map((row) => ({ ...row, seatDay: { startAt, endAt } }));
      const api = stubApi({ listBookings: vi.fn().mockResolvedValue(list) });
      const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      await flush(el);
      await click(el, "seat-bk-late");
      const chooser = () => bookingRows(el).querySelector("wt-combobox[name=seat-table]");
      expect(chooser()).not.toBeNull();
      const oldSeat = bookingRows(el).querySelector<HTMLElement>("[data-test=seat-bk-early]")!;
      await vi.advanceTimersByTimeAsync(60000);
      await el.updateComplete;
      expect.soft(chooser()).toBeNull();
      oldSeat.click();
      await flush(el);
      expect(api.seatBooking).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("labels the wide columns and opens a booked party from its row", async () => {
    setLocale("en");
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi(),
    });
    await flush(el);
    const table = el.shadowRoot!.querySelector("wt-data-table");
    expect(table).not.toBeNull();
    const rows = table!.shadowRoot!;
    expect(
      [...rows.querySelectorAll("thead th")].slice(0, 6).map((th) => th.textContent!.trim()),
    ).toEqual(["Time", "Name", "Guests", "Table", "Booked by", "Status"]);
    await userEvent.click(rows.querySelector('a[aria-label="Edit: Taylor"]')!);
    await expect.poll(() => form(el)?.open).toBe(true);
  });

  it("renders the day list ordered by time, each row as time · name · party · table · status", async () => {
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi(),
    });
    await flush(el);
    const rows = [...bookingRows(el).querySelectorAll("tr[data-row-key]")];
    expect(rows).toHaveLength(2);
    // Ordered by time: 13:30 before 20:00, regardless of the input order.
    expect(rows[0]!.querySelector("[data-test=row-time]")!.textContent!.trim()).toBe("13:30");
    expect(rows[1]!.querySelector("[data-test=row-time]")!.textContent!.trim()).toBe("20:00");
    // Time is HH:MM (sliced from the server's HH:MM:SS), party + name shown.
    expect(rows[0]!.querySelector("[data-test=row-name]")!.textContent).toContain("Taylor");
    expect(rows[0]!.querySelector("[data-test=row-party]")!.textContent).toContain("4");
    expect(rows[0]!.querySelector("[data-test=row-table]")!.textContent!.trim()).toBe("Table 2");
  });

  it("shows a seated guest's note at both widths and keeps the phone time in the title only", async () => {
    const guest = booking({ status: "seated", notes: "Pushchair" });
    const api = stubApi({ listBookings: vi.fn().mockResolvedValue([guest]) });
    const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    expect.soft(bookingRows(el).textContent).toContain("Pushchair");
    host.style.inlineSize = "390px";
    await expect
      .poll(() => bookingRows(el).querySelector('[part="phone-row-detail"]'))
      .toBeTruthy();
    const detail = bookingRows(el).querySelector('[part="phone-row-detail"]')!.textContent!;
    expect.soft(detail).toContain("Pushchair");
    expect.soft(detail).not.toContain("20:00");
    expect(detail.match(/·/g)).toHaveLength(1);
  });

  it.each(["en-GB", "es-ES"])(
    "says an email was not delivered on its own line under the name at both widths, in %s",
    async (locale) => {
      const previous = currentLocale();
      onTestFinished(() => setLocale(previous));
      setLocale(locale);
      const words =
        locale === "en-GB" ? "Email not delivered" : BOOKINGS_STRINGS.es["booking.email_failed"];
      const guests = [
        booking({ status: "declined", notes: "Pushchair", emailFailed: true }),
        booking({ id: "bk-2", contactName: "Taylor" }),
      ];
      const api = stubApi({ listBookings: vi.fn().mockResolvedValue(guests) });
      const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      const warnings = () =>
        [...bookingRows(el).querySelectorAll<HTMLElement>('[part="booking-email"]')].map((line) => [
          line.closest("tr")!.textContent!.includes("Morgan"),
          line.querySelector('wt-lozenge[tone="warning"]')?.textContent,
          getComputedStyle(line).display,
        ]);
      await flush(el);
      expect(warnings()).toEqual([[true, words, "block"]]);
      expect(
        bookingRows(el).querySelector('[data-test="row-name"] ~ [part="booking-email"]'),
      ).toBeTruthy();
      host.style.inlineSize = "390px";
      await expect
        .poll(() => bookingRows(el).querySelector('[part="phone-row-detail"]'))
        .toBeTruthy();
      expect(warnings()).toEqual([[true, words, "block"]]);
    },
  );

  it("keeps keyboard focus and seats a guest from the phone dialog", async () => {
    const bookings = [
      ...BOOKINGS,
      ...Array.from({ length: 18 }, (_, i) =>
        booking({ id: `bk-later-${i}`, contactName: `Guest ${i + 1}`, bookingTime: "21:00:00" }),
      ),
    ];
    const api = stubApi({ listBookings: vi.fn().mockResolvedValue(bookings) });
    const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    const wideSeat = bookingRows(el).querySelector<HTMLElement>("[data-test=seat-bk-late]")!;
    wideSeat.focus();
    expect(bookingRows(el).activeElement).toBe(wideSeat);
    host.style.inlineSize = "390px";

    await expect
      .poll(() => root.querySelector("wt-data-table")?.hasAttribute("phone-rows"))
      .toBe(true);
    expect(root.activeElement).toBe(root.querySelector("h1"));
    const table = root.querySelector("wt-data-table")!;
    const row = table.shadowRoot!.querySelector('[data-row-key="bk-late"]')!;
    expect(row.querySelector('[part="phone-row-title"]')?.textContent?.trim()).toBe("20:00 Morgan");
    const menu = row.querySelector("wt-row-actions")!;
    const openSeat = async () => {
      await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      await userEvent.click(menu.querySelector("[data-test=seat-bk-late]")!);
      const dialog = root.querySelector("wt-modal")!;
      expect(dialog).not.toBeNull();
      await expect.poll(() => dialog.shadowRoot!.querySelector("dialog")?.open).toBe(true);
      expect(dialog.heading).toBe(t("booking.seat_name").replace("{name}", "Morgan"));
      return dialog;
    };
    const dialog = await openSeat();
    const footer = dialog.querySelector("wt-form-actions[slot=footer]")!;
    const cancel = footer.querySelector("wt-button[slot=cancel]")!;
    expect(cancel.textContent?.trim()).toBe(t("action.cancel"));
    expect(footer.querySelector("[data-test=confirm-seat-bk-late]")?.textContent?.trim()).toBe(
      t("booking.seat"),
    );
    await userEvent.click(cancel);
    await expect.poll(() => root.querySelector("wt-modal")?.open ?? false).toBe(false);
    expect(api.seatBooking).not.toHaveBeenCalled();
    const picker = (await openSeat()).querySelector("wt-combobox")!;
    expect(picker.getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight);
    expect(picker.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
    await chooseOption(picker, "t-2");
    await userEvent.click(root.querySelector("[data-test=confirm-seat-bk-late]")!);
    expect(api.seatBooking).toHaveBeenCalledWith("bk-late", { tableId: "t-2" });
  });

  it.each(["requested", "declined", "withdrawn", "missed"] as const)(
    "gives a %s row its status and no menu or editor",
    async (status) => {
      startAt("/bookings");
      const api = stubApi({
        listBookings: vi
          .fn()
          .mockResolvedValue([BOOKINGS[0], booking({ id: "bk-online", status })]),
      });
      const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      host.style.inlineSize = "390px";
      const row = (id: string) =>
        el
          .shadowRoot!.querySelector("wt-data-table")
          ?.shadowRoot!.querySelector(`[data-row-key="${id}"]`);
      await expect.poll(() => row("bk-late")?.querySelector("wt-row-actions")).toBeTruthy();
      expect(row("bk-online")!.textContent).toContain(bookingStatusName(status));
      expect(row("bk-online")!.querySelector("wt-row-actions, a.row-activate")).toBeNull();
    },
  );

  it("links the booked guest's phone row and Edit menu to the same editor", async () => {
    startAt("/bookings");
    const api = stubApi({
      listBookings: vi.fn().mockResolvedValue([
        {
          ...BOOKINGS[0]!,
          bookingDate: "2026-08-21",
          businessDay: "2026-08-20",
          bookingTime: "00:15:00",
        },
        booking({ id: "bk-seated", status: "seated", contactName: "Already seated" }),
      ]),
    });
    const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    host.style.inlineSize = "390px";
    const root = el.shadowRoot!;
    await expect
      .poll(() => root.querySelector("wt-data-table")?.hasAttribute("phone-rows"))
      .toBe(true);
    const rows = root.querySelector("wt-data-table")!.shadowRoot!;
    const title = (id: string) =>
      rows.querySelector(`[data-row-key="${id}"] [part="phone-row-title"]`)!;
    await userEvent.click(title("bk-seated"));
    expect(form(el).open).toBe(false);
    const booked = rows.querySelector('[data-row-key="bk-late"]')!;
    const address = "/bookings/date/2026-08-20/booking/bk-late";
    const rowLink = booked.querySelector("a.row-activate");
    expect(rowLink?.getAttribute("href")).toBe(address);
    const actions = booked.querySelector("wt-row-actions")!;
    await userEvent.click(actions.shadowRoot!.querySelector("button")!);
    const edit = actions.querySelector('[data-test="phone-edit-bk-late"]');
    expect(edit?.getAttribute("href")).toBe(address);
    await userEvent.click(edit!);
    await expect.poll(() => form(el).booking?.id).toBe("bk-late");
    expect(form(el).open).toBe(true);
    await form(el).shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
    await expect.poll(() => form(el).open).toBe(false);
    await page.getByRole("link", { name: `${t("action.edit")}: Morgan`, exact: true }).click();
    await expect.poll(() => form(el).open).toBe(true);
    expect(form(el).booking?.id).toBe("bk-late");
  });

  it.each([
    ["booking.no_show", "booked", "markNoShow", [{ payments: [] }]],
    ["booking.cancel_booking", "booked", "cancelBooking", [{ payments: [] }]],
    ["booking.complete", "seated", "completeBooking", []],
  ] as const)(
    "runs %s on the booking chosen from the phone list",
    async (label, status, method, rest) => {
      const api = stubApi({
        listBookings: vi
          .fn()
          .mockResolvedValue([BOOKINGS[1], booking({ id: "bk-target", status })]),
      });
      const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      host.style.inlineSize = "390px";
      const root = el.shadowRoot!;
      await expect
        .poll(() => root.querySelector("wt-data-table")?.hasAttribute("phone-rows"))
        .toBe(true);
      const table = root.querySelector("wt-data-table")!;
      const menu = table.shadowRoot!.querySelector('[data-row-key="bk-target"] wt-row-actions')!;
      await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      await page.getByRole("button", { name: t(label), exact: true }).click();
      expect(api[method]).toHaveBeenCalledExactlyOnceWith("bk-target", ...rest);
    },
  );

  it("leaves a modified click on wide Edit to the browser", async () => {
    startAt("/bookings");
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi(),
    });
    await flush(el);
    const edit = bookingRows(el).querySelector("[data-test=edit-bk-late]")!;
    const link = edit;
    expect(link?.getAttribute("href")).toBe("/bookings/date/2026-08-20/booking/bk-late");
    expect(edit.textContent?.trim()).toBe(`${t("action.edit")}…`);
    link!.addEventListener(
      "click",
      (event) => {
        expect(event.defaultPrevented).toBe(false);
        event.preventDefault();
      },
      { once: true },
    );
    link!.dispatchEvent(
      new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, ctrlKey: true }),
    );
    await flush(el);
    expect(location.pathname).toBe("/bookings");
    expect(form(el).open).toBe(false);
  });

  it("opens the alert day, drops it on a pick and restores that pick on Back", async () => {
    startAt("/bookings/date/2026-08-20");
    const guard = new NavigationGuard(window, { isDirty: () => false, request: vi.fn() });
    onTestFinished(() => guard.dispose());
    const api = stubApi();
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    expect(api.listBookings).toHaveBeenCalledExactlyOnceWith("2026-08-20");
    expect(form(el).open).toBe(false);
    emitFromChild(el.shadowRoot!.querySelector("wt-input")!, "wt-change", { value: "2026-08-25" });
    await expect.poll(() => location.pathname).toBe("/bookings");
    expect(api.listBookings).toHaveBeenLastCalledWith("2026-08-25");
    await guard.write("/bookings/date/2026-08-20");
    await expect.poll(() => api.listBookings).toHaveBeenLastCalledWith("2026-08-20");
    history.back();
    await expect.poll(() => location.pathname).toBe("/bookings");
    await expect.poll(() => api.listBookings).toHaveBeenLastCalledWith("2026-08-25");
    await guard.write("/bookings/date/2026-08-20");
    await guard.write("/bookings/date/2026-08-20/booking/missing");
    await expect.poll(() => location.pathname).toBe("/bookings");
    expect(api.listBookings).toHaveBeenLastCalledWith("2026-08-20");
  });

  it.each(["cancel", "save"] as const)(
    "opens a copied booking after its own day loads and clears the address on %s",
    async (action) => {
      startAt("/bookings/date/2026-08-20/booking/bk-late");
      let finish!: (bookings: Booking[]) => void;
      const pending = new Promise<Booking[]>((resolve) => {
        finish = resolve;
      });
      const listBookings = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(BOOKINGS);
      const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
        api: stubApi({ listBookings }),
      });
      expect(listBookings).toHaveBeenCalledExactlyOnceWith("2026-08-20");
      expect(form(el).open).toBe(false);
      finish(BOOKINGS);
      await expect.poll(() => form(el).booking?.id).toBe("bk-late");
      expect(form(el).open).toBe(true);
      if (action === "save") {
        emitFromChild(form(el), "update-booking", { id: "bk-late", patch: { partySize: 6 } });
      } else {
        await form(el).shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
      }
      await expect.poll(() => location.pathname).toBe("/bookings");
      expect(form(el).open).toBe(false);
      expect(el.shadowRoot!.querySelector("wt-input")!.value).toBe("2026-08-20");
      await expect
        .poll(() => el.shadowRoot!.activeElement)
        .toBe(el.shadowRoot!.querySelector("h1"));
    },
  );

  it.each([
    ["/date/2026-02-31/booking/bk-late", today(), codeMessage("booking.not_found", "es-ES")],
    ["/booking/bk-late", today(), codeMessage("booking.not_found", "es-ES")],
    ["/date/2026-08-20/booking/missing", "2026-08-20", codeMessage("booking.not_found", "es-ES")],
    [
      "/date/2026-08-20/booking/bk-seated",
      "2026-08-20",
      BOOKINGS_STRINGS.es["booking.edit_unavailable"],
    ],
  ])("shows why %s cannot open over its list", async (address, date, message) => {
    startAt(`/bookings${address}`);
    const listBookings = vi
      .fn()
      .mockResolvedValue([...BOOKINGS, booking({ id: "bk-seated", status: "seated" })]);
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi({ listBookings }),
    });
    await expect.poll(() => location.pathname).toBe("/bookings");
    expect(listBookings).toHaveBeenCalledExactlyOnceWith(date);
    expect(form(el).open).toBe(false);
    await expect
      .poll(
        () =>
          el.shadowRoot!.querySelector<WtBanner>('wt-banner[variant="floating-dismissible"]')
            ?.message,
      )
      .toBe(message);
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));
  });

  it("clears a missing-booking refusal when a wide row action opens", async () => {
    startAt("/bookings/date/2026-08-20/booking/missing");
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi(),
    });
    const root = el.shadowRoot!;
    await expect
      .poll(() => root.querySelector('wt-banner[variant="floating-dismissible"]'))
      .not.toBeNull();
    const card = bookingRows(el).querySelector("tr[data-row-key]")!;
    const rowTop = card.getBoundingClientRect().top;
    await click(el, "record-payment-bk-late");
    expect(root.querySelector("dashboard-booking-payment-dialog")?.open).toBe(true);
    expect(root.querySelector('wt-banner[variant="floating-dismissible"]')).toBeNull();
    expect(card.getBoundingClientRect().top).toBe(rowTop);
  });

  it("a missing-booking refusal still floats over the list", async () => {
    startAt("/bookings/date/2026-08-20/booking/missing");
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi(),
    });
    const refusal = () =>
      el.shadowRoot!.querySelector<WtBanner>('wt-banner[variant="floating-dismissible"]');
    await expect.poll(refusal).not.toBeNull();
    expect(getComputedStyle(refusal()!).position).toBe("absolute");
    history.replaceState(null, "", "/bookings/date/2026-08-21");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect.poll(refusal).toBeNull();
  });

  it("translates the open link refusal when the dashboard language changes", async () => {
    startAt("/bookings/date/2026-08-20/booking/missing");
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi(),
    });
    const notice = () =>
      el.shadowRoot!.querySelector<WtBanner>('wt-banner[variant="floating-dismissible"]');
    await expect.poll(() => notice()?.message).toBe(codeMessage("booking.not_found", "es-ES"));
    setLocale("en-GB");
    await expect.poll(() => notice()?.message).toBe(codeMessage("booking.not_found", "en-GB"));
  });

  it("leaves a failed link behind when staff pick another day and edit there", async () => {
    startAt("/bookings/date/2026-08-20/booking/bk-late");
    const next = booking({ id: "bk-next", bookingDate: "2026-08-21", contactName: "Riley" });
    let answer!: (rows: Booking[]) => void;
    const pending = new Promise<Booking[]>((resolve) => (answer = resolve));
    const listBookings = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockImplementation(async (date: string) => (date === "2026-08-21" ? pending : BOOKINGS));
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi({ listBookings }),
    });
    const root = el.shadowRoot!;
    await expect.poll(() => root.querySelector("[data-first-read-failed]")).not.toBeNull();
    const picker = root.querySelector("wt-input")!;
    picker.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2026-08-21" } }));
    await el.updateComplete;
    expect(root.querySelector("[data-first-read-failed]")).toBeNull();
    answer([next]);
    await expect
      .poll(() => bookingRows(el).querySelector("[data-test=edit-bk-next]"))
      .not.toBeNull();
    expect(root.querySelector("[data-first-read-failed]")).toBeNull();
    await click(el, "edit-bk-next");
    await expect.poll(() => form(el).booking?.id).toBe("bk-next");
    await form(el).shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
    await expect.poll(() => location.pathname).toBe("/bookings");
    expect(form(el).open).toBe(false);
    expect(picker.value).toBe("2026-08-21");
  });

  it("shows the day read failure when an invalid copied link also fails to open", async () => {
    startAt("/bookings/date/2026-02-31/booking/bk-late");
    const api = stubApi({ listBookings: vi.fn().mockRejectedValue({ code: "server.internal" }) });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await expect
      .poll(() => el.shadowRoot!.querySelector("[data-first-read-failed]")?.textContent)
      .toContain(t("booking.load_failed"));
    expect(location.pathname).toBe("/bookings");
  });

  it("keeps the open editor's save refusal when its day refreshes", async () => {
    startAt("/bookings/date/2026-08-20/booking/bk-late");
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        updateBooking: vi.fn().mockRejectedValue({ code: "server.internal" }),
      }),
      { liveData },
    );
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await expect.poll(() => form(el).booking?.id).toBe("bk-late");
    emitFromChild(form(el), "update-booking", { id: "bk-late", patch: { partySize: 6 } });
    await expect.poll(() => form(el).error).toBe(codeMessage("server.internal", "es-ES"));
    vi.mocked(api.listBookings).mockResolvedValue([{ ...BOOKINGS[0]!, contactName: "Riley" }]);
    liveData.invalidate([{ type: "bookings", id: "bk-late" }]);
    await expect
      .poll(() => bookingRows(el).querySelector("[data-test=row-name]")?.textContent)
      .toBe("Riley");
    expect(form(el).open).toBe(true);
    expect(form(el).error).toBe(codeMessage("server.internal", "es-ES"));
  });

  it("opens the linked booking once the failed day read recovers", async () => {
    const address = "/bookings/date/2026-08-20/booking/bk-late";
    startAt(address);
    const liveData = new LiveData();
    const listBookings = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue(BOOKINGS);
    const api = Object.assign(stubApi({ listBookings }), { liveData });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await expect
      .poll(() => el.shadowRoot!.querySelector("[role=alert]")?.textContent)
      .toContain(t("booking.load_failed"));
    expect(location.pathname).toBe(address);
    expect(form(el).open).toBe(false);
    liveData.invalidate([{ type: "bookings", id: "bk-late" }]);
    await expect.poll(() => form(el).booking?.id).toBe("bk-late");
    expect(form(el).open).toBe(true);
  });

  it("labels the status through the i18n layer (no hardcoded literal) and defaults to English", async () => {
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi(),
    });
    await flush(el);
    const status = bookingRows(el).querySelector("[data-test=row-status]")!;
    // Rendered label matches the domain resolver (so it is not a hardcoded literal)…
    expect(status.textContent!.trim()).toBe(bookingStatusName("booked", "es-ES"));
    // …and the English source of truth is "Booked", never a Spanish default.
    expect(bookingStatusName("booked", "en-GB")).toBe("Booked");
    expect(bookingStatusName("no_show", "en-GB")).toBe("No-show");
    expect(bookingStatusName("cancelled", "en-GB")).toBe("Cancelled");
  });

  it("keeps Add while the list loads and shows a framed empty answer once the day is known", async () => {
    let finish!: (bookings: Booking[]) => void;
    const pending = new Promise<Booking[]>((resolve) => {
      finish = resolve;
    });
    const api = stubApi({ listBookings: vi.fn().mockReturnValue(pending) });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    const root = el.shadowRoot!;
    try {
      expect(root.textContent).not.toContain(t("booking.empty"));
      await vi.advanceTimersByTimeAsync(300);
      expect(root.querySelector(".list wt-placeholder")).not.toBeNull();
      expect(root.querySelector("[data-test=add-booking]")).not.toBeNull();
    } finally {
      vi.useRealTimers();
      finish([]);
    }
    await flush(el);
    expect(root.querySelector(".list .empty-read-message")?.textContent?.trim()).toBe(
      t("booking.empty"),
    );
    expect(root.querySelector("wt-placeholder")).toBeNull();
    expect(root.querySelectorAll("[data-test=add-booking]")).toHaveLength(1);
  });

  it("reads the newly picked day without showing the previous day’s rows", async () => {
    const api = stubApi();
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    vi.mocked(api.listBookings).mockReturnValueOnce(new Promise(() => {}));
    const picker = el.shadowRoot!.querySelector<HTMLElement>("[data-test=booking-date-picker]")!;
    picker.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "2026-09-01" } }));
    await flush(el);
    expect(api.listBookings).toHaveBeenLastCalledWith("2026-09-01");
    expect(el.shadowRoot!.querySelector("wt-data-table, [data-test=no-bookings]")).toBeNull();
  });

  it("keeps the localised failure for an unread day through Add and Cancel", async () => {
    const api = stubApi({ listBookings: vi.fn().mockRejectedValue({ code: "server.internal" }) });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    const alert = el.shadowRoot!.querySelector("[role=alert]")!;
    expect(alert.textContent).toContain(t("booking.load_failed"));
    await click(el, "add-booking");
    expect(form(el).open).toBe(true);
    await form(el).shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
    await expect.poll(() => form(el).open).toBe(false);
    expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent ?? "").toContain(
      t("booking.load_failed"),
    );
  });

  it("retries both failed reads from a single panel", async () => {
    const api = stubApi({
      listBookings: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(BOOKINGS),
      listTables: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(TABLES),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    const root = el.shadowRoot!;
    expect(root.querySelectorAll("[data-first-read-retry]")).toHaveLength(1);
    root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await expect.poll(() => bookingRows(el).querySelectorAll("tr[data-row-key]").length).toBe(2);
    expect(api.listTables).toHaveBeenCalledTimes(2);
    expect(root.querySelector("[data-first-read-failed]")).toBeNull();
  });

  it("surfaces a table-load failure even when the bookings load succeeds", async () => {
    // #init loads the tables (form picker + seat prompt) AND the day's bookings. A `listTables` failure
    // must not be hidden by a successful `listBookings` — the picker and the seat prompt are broken, so
    // the banner must show rather than the screen reporting no error.
    const api = stubApi({ listTables: vi.fn().mockRejectedValue({ code: "booking.not_found" }) });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    const alert = el.shadowRoot!.querySelector("[role=alert]");
    expect(alert).not.toBeNull();
    expect(alert!.textContent?.trim()).toBe(t("booking.tables_load_failed"));
    expect(bookingRows(el).textContent).toContain(t("booking.table_none"));
  });

  it("opens the create form and, on create-booking, creates then closes and reloads", async () => {
    const api = stubApi();
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "add-booking");
    expect(form(el).open).toBe(true);
    expect(form(el).booking).toBeNull();
    const detail = {
      bookingDate: "2026-08-20",
      bookingTime: "20:00",
      partySize: 4,
      contactName: "Morgan",
      contactPhone: null,
      notes: null,
      tableId: null,
    };
    emitFromChild(form(el), "create-booking", detail);
    await flush(el);
    expect(api.createBooking).toHaveBeenCalledWith(detail);
    expect(form(el).open).toBe(false);
    // listBookings: once on connect + once after the create.
    expect(api.listBookings).toHaveBeenCalledTimes(2);
  });

  it("submits plain local date+time, not a UTC instant", async () => {
    const api = stubApi();
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "add-booking");
    const f = form(el);
    const set = async (testId: string, value: string) => {
      f.shadowRoot!.querySelector<HTMLElement>(`[data-test=${testId}]`)!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value } }),
      );
      await f.updateComplete;
    };
    await set("booking-date", "2026-08-20");
    await set("booking-time", "20:00");
    await set("party-size", "4");
    await set("contact-name", "Morgan");
    f.shadowRoot!.querySelector<HTMLElement>("[data-test=confirm]")!.click();
    await flush(el);
    expect(api.createBooking).toHaveBeenCalledWith(
      expect.objectContaining({ bookingDate: "2026-08-20", bookingTime: "20:00" }),
    );
    const arg = (api.createBooking as ReturnType<typeof vi.fn>).mock.calls[0]![0];
    expect(JSON.stringify(arg)).not.toContain("Z");
  });

  it("shows another party on the same table in the edit window", async () => {
    const liveData = new LiveData();
    const answer = {
      tables: [{ id: "t-2", name: "Table 2" }],
      until: "15:30",
      problem: null,
      alsoBooked: [{ guestName: "Ron", time: "20:00", partySize: 2 }],
      lostUntil: null,
      evening: null,
      past: false,
    };
    const previewBooking = vi.fn().mockResolvedValue(answer);
    const api = Object.assign(stubApi({ previewBooking }), { liveData });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "edit-bk-early");
    await vi.waitFor(() =>
      expect(form(el).shadowRoot!.querySelector("[part=also-booked]")?.textContent).toContain(
        "20:00 Ron",
      ),
    );
    expect(vi.mocked(api.listBookings).mock.calls).toEqual([[today()]]);
    previewBooking.mockResolvedValue({ ...answer, alsoBooked: [] });
    vi.mocked(api.listBookings).mockResolvedValue([...BOOKINGS]);
    liveData.refresh();
    await expect.poll(() => form(el).shadowRoot!.querySelector("[part=also-booked]")).toBeNull();
    expect(form(el).open).toBe(true);
  });

  it.each([
    ["bookingTime", "booking-time"],
    ["until", "booking-until"],
  ])("marks the time a save was refused for: %s", async (field, id) => {
    const api = stubApi({
      updateBooking: vi.fn().mockRejectedValue({ code: "booking.invalid", params: { field } }),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "edit-bk-early");
    emitFromChild(form(el), "update-booking", { id: "bk-early", patch: {} });
    await flush(el);
    const time = form(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      `[data-test=${id}]`,
    )!;
    expect(time.error).toBe(t("booking.time_skipped"));
    await expect.poll(() => form(el).shadowRoot!.activeElement).toBe(time);
    expect(await formMessageOf(form(el).shadowRoot!.querySelector("wt-form-actions")!)).toBeNull();
    emitFromChild(time, "wt-change", { value: "14:00" });
    await form(el).updateComplete;
    expect(time.error).toBe("");
  });

  it("names both tables when a save is refused for their zones", async () => {
    const params = { field: "tableId", firstTable: "Table 5", secondTable: "Terrace 2" };
    const api = stubApi({
      createBooking: vi
        .fn()
        .mockRejectedValue({ code: "booking.tables_in_different_zones", params }),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "add-booking");
    emitFromChild(form(el), "create-booking", {});
    await flush(el);
    expect(form(el).shadowRoot!.querySelector("wt-combobox")!.error).toBe(
      tf("booking.tables_in_different_zones", { first: "Table 5", second: "Terrace 2" }),
    );
  });

  it("opens the form pre-filled to edit a booking, then updates", async () => {
    const api = stubApi();
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "edit-bk-early");
    expect(form(el).open).toBe(true);
    expect(form(el).booking!.id).toBe("bk-early");
    emitFromChild(form(el), "update-booking", { id: "bk-early", patch: { partySize: 6 } });
    await flush(el);
    expect(api.updateBooking).toHaveBeenCalledWith("bk-early", { partySize: 6 });
    expect(form(el).open).toBe(false);
    expect(vi.mocked(api.listBookings).mock.calls).toEqual([[today()], [today()]]);
  });

  it("seats a booking that already has a table without prompting", async () => {
    const api = stubApi();
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "seat-bk-early");
    await flush(el);
    expect(api.seatBooking).toHaveBeenCalledWith("bk-early");
    expect(api.listBookings).toHaveBeenCalledTimes(2);
  });

  it("prompts for a table when seating a booking with none assigned", async () => {
    const api = stubApi();
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "seat-bk-late"); // bk-late has no table → arms the picker, no call yet
    expect(api.seatBooking).not.toHaveBeenCalled();
    const select = bookingRows(el).querySelector<HTMLSelectElement>(
      "[data-test=seat-table-bk-late]",
    )!;
    expect(select).not.toBeNull();
    await chooseOption(select, "t-1");
    await el.updateComplete;
    await click(el, "confirm-seat-bk-late");
    await flush(el);
    expect(api.seatBooking).toHaveBeenCalledWith("bk-late", { tableId: "t-1" });
    expect(api.listBookings).toHaveBeenCalledTimes(2);
  });

  it("offers the seat tables in number order and starts on the first of them", async () => {
    const tables: DashboardTable[] = ["t-10", "t-2", "t-1"].map((id) => ({
      id,
      label: `Table ${id.slice(2)}`,
      department: { id: "room", name: "Room" },
      zoneId: "z1",
      planTableId: null,
      createdAt: "2026-01-01",
    }));
    tables.push({ ...tables[0]!, id: "bar", label: "Bar", department: { id: "bar", name: "Bar" } });
    const api = stubApi({
      listTables: vi.fn().mockResolvedValue(tables),
      listBookings: vi.fn().mockResolvedValue([{ ...BOOKINGS[0]!, departmentId: "room" }]),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "seat-bk-late");
    const table = bookingRows(el).querySelector<
      HTMLElement & { value: string; options: { value: string; label: string }[] }
    >("wt-combobox[data-test=seat-table-bk-late]")!;
    expect(table.options.map((o) => o.label)).toEqual(["Table 1", "Table 2", "Table 10"]);
    expect(table.value).toBe("t-1");
  });

  it.each([
    [
      "en",
      BOOKINGS_STRINGS.en["booking.table"],
      BOOKINGS_STRINGS.en["booking.combobox_search"],
      BOOKINGS_STRINGS.en["booking.combobox_no_results"],
    ],
    [
      "es",
      BOOKINGS_STRINGS.es["booking.table"],
      BOOKINGS_STRINGS.es["booking.combobox_search"],
      BOOKINGS_STRINGS.es["booking.combobox_no_results"],
    ],
  ] as const)(
    "asks for the table to seat at in the shared dropdown, starting on the first free table (%s)",
    async (locale, label, search, noResults) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const api = stubApi();
        const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
        await flush(el);
        await click(el, "seat-bk-late");
        const table = bookingRows(el).querySelector<
          HTMLElement & {
            name: string;
            label: string;
            value: string;
            search: string;
            searchPlaceholder: string;
            noResultsLabel: string;
            options: { value: string; label: string }[];
          }
        >("wt-combobox[data-test=seat-table-bk-late]")!;
        expect(table).not.toBeNull();
        expect(table.name).toBe("seat-table");
        expect(table.label).toBe(label);
        expect(table.options).toEqual([
          { value: "t-1", label: "Table 1" },
          { value: "t-2", label: "Table 2" },
        ]);
        expect(table.value).toBe("t-1");
        expect(table.search).toBe("auto");
        expect(table.searchPlaceholder).toBe(search);
        expect(table.noResultsLabel).toBe(noResults);
        await click(el, "confirm-seat-bk-late");
        await flush(el);
        expect(api.seatBooking).toHaveBeenCalledWith("bk-late", { tableId: "t-1" });
      } finally {
        setLocale(before);
      }
    },
  );

  it("keeps the seating table's change inside the screen", async () => {
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi(),
    });
    await flush(el);
    await click(el, "seat-bk-late");
    const heard = vi.fn();
    document.addEventListener("wt-change", heard);
    try {
      await chooseOption(bookingRows(el).querySelector("wt-combobox[name=seat-table]")!, "t-2");
    } finally {
      document.removeEventListener("wt-change", heard);
    }
    expect(heard).not.toHaveBeenCalled();
  });

  it("seats at the table chosen in the dropdown", async () => {
    const api = stubApi();
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "seat-bk-late");
    await chooseOption(bookingRows(el).querySelector("wt-combobox[name=seat-table]")!, "t-2");
    await el.updateComplete;
    await click(el, "confirm-seat-bk-late");
    await flush(el);
    expect(api.seatBooking).toHaveBeenCalledWith("bk-late", { tableId: "t-2" });
  });

  it("marks a no-show and reloads", async () => {
    const api = stubApi();
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "no-show-bk-late");
    await flush(el);
    expect(api.markNoShow).toHaveBeenCalledWith("bk-late", { payments: [] });
    expect(api.listBookings).toHaveBeenCalledTimes(2);
  });

  it("cancels a booking and reloads", async () => {
    const api = stubApi();
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "cancel-bk-late");
    await flush(el);
    expect(api.cancelBooking).toHaveBeenCalledWith("bk-late", { payments: [] });
    expect(api.listBookings).toHaveBeenCalledTimes(2);
  });

  const q = (el: BookingsScreen, testId: string): HTMLElement | null =>
    el
      .shadowRoot!.querySelector("wt-data-table")
      ?.shadowRoot!.querySelector<HTMLElement>(`[data-test="${testId}"]`) ?? null;

  it("a booked row shows Seat/Edit/No-show/Cancel and NOT Complete", async () => {
    const api = stubApi({
      listBookings: vi.fn().mockResolvedValue([booking({ id: "bk-b", status: "booked" })]),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    expect(q(el, "seat-bk-b")!.textContent?.trim()).toBe(t("booking.seat") + "…");
    expect(q(el, "edit-bk-b")).not.toBeNull();
    expect(q(el, "no-show-bk-b")).not.toBeNull();
    expect(q(el, "cancel-bk-b")).not.toBeNull();
    expect(q(el, "complete-bk-b")).toBeNull();
  });

  it("keeps the list near the seated party after Complete", async () => {
    const tables = [{ id: "t-2", name: "Table 2" }];
    let rows = Array.from({ length: 40 }, (_, i) =>
      booking({ id: String(i), contactName: `Guest ${i}`, status: "seated", tables }),
    );
    const api = stubApi({
      listBookings: async () => rows,
      completeBooking: async (id) => {
        rows = rows.map((row) => (row.id === id ? { ...row, status: "completed" } : row));
      },
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    const button = () => q(el, "complete-38");
    await expect.poll(button).toBeTruthy();
    button()!.scrollIntoView({ block: "center" });
    const before = window.scrollY;
    expect(before).toBeGreaterThan(0);
    await userEvent.click(button()!);
    await expect.poll(button).toBeNull();
    expect(window.scrollY).toBeGreaterThan(before / 2);
  });

  it("a seated row shows only Complete (and clicking it completes) — no Seat/Edit/No-show/Cancel", async () => {
    const api = stubApi({
      listBookings: vi
        .fn()
        .mockResolvedValue([
          booking({ id: "bk-s", status: "seated", tables: [{ id: "t-2", name: "Table 2" }] }),
        ]),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    expect(q(el, "complete-bk-s")!.closest("td[data-actions]")).not.toBeNull();
    expect(q(el, "seat-bk-s")).toBeNull();
    expect(q(el, "edit-bk-s")).toBeNull();
    expect(q(el, "no-show-bk-s")).toBeNull();
    expect(q(el, "cancel-bk-s")).toBeNull();
    await click(el, "complete-bk-s");
    await flush(el);
    expect(api.completeBooking).toHaveBeenCalledWith("bk-s");
    // listBookings: once on connect + once after the complete.
    expect(api.listBookings).toHaveBeenCalledTimes(2);
  });

  it.each(["completed", "no_show", "cancelled"] as const)(
    "a terminal (%s) row shows no action buttons",
    async (status) => {
      const api = stubApi({
        listBookings: vi.fn().mockResolvedValue([booking({ id: "bk-t", status })]),
      });
      const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      await flush(el);
      expect(bookingRows(el).querySelector("tr[data-row-key]")).not.toBeNull();
      for (const action of ["seat", "edit", "no-show", "cancel", "complete"]) {
        expect(q(el, `${action}-bk-t`)).toBeNull();
      }
    },
  );

  it.each(["tab.already_open", "table.needs_clearing", "table.needs_moving", "table.taken_off"])(
    "names the second booked table on %s",
    async (code) => {
      setLocale("en");
      const api = stubApi({
        listBookings: vi.fn().mockResolvedValue([
          booking({
            id: "pair",
            tables: [
              { id: "t-1", name: "Table 1" },
              { id: "t-2", name: "Table 2" },
            ],
          }),
        ]),
        seatBooking: vi.fn().mockRejectedValue({ code, params: { tableId: "t-2" } }),
      });
      const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      await flush(el);
      await click(el, "seat-pair");
      await flush(el);
      const expected = {
        "tab.already_open": "Guests are still at Table 2.",
        "table.needs_clearing": "Table 2 needs clearing.",
        "table.needs_moving": "Table 2 needs moving.",
      }[code];
      expect(actionWarning(el)?.message).toBe(expected ?? `Table 2: ${codeMessage(code, "en")}`);
    },
  );

  it("shows the error when a seat fails (table busy) and keeps the list", async () => {
    const api = stubApi({ seatBooking: vi.fn().mockRejectedValue({ code: "tab.already_open" }) });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "seat-bk-early");
    await flush(el);
    expect(actionWarning(el)?.message).toContain(codeMessage("tab.already_open", "es-ES"));
  });

  it("marks the skipped time on a refused booking", async () => {
    setLocale("en");
    const api = stubApi({
      createBooking: vi
        .fn()
        .mockRejectedValue({ code: "booking.invalid", params: { field: "bookingTime" } }),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "add-booking");
    const time =
      form(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        'wt-input[type="time"]',
      )!;
    emitFromChild(time, "wt-change", { value: "02:30" });
    emitFromChild(form(el), "create-booking", { bookingDate: "2027-03-28", bookingTime: "02:30" });
    await flush(el);
    expect(time.error).toBe("This time does not exist on this date at this venue.");
    emitFromChild(time, "wt-change", { value: "03:30" });
    await form(el).updateComplete;
    expect(time.error).toBe("");
  });

  it("keeps the form open and shows the error when a create fails", async () => {
    const api = stubApi({ createBooking: vi.fn().mockRejectedValue({ code: "booking.invalid" }) });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "add-booking");
    emitFromChild(form(el), "create-booking", {
      bookingDate: "2026-08-20",
      bookingTime: "20:00",
      partySize: 4,
      contactName: "Morgan",
      contactPhone: null,
      notes: null,
      tableId: null,
    });
    await flush(el);
    expect(form(el).open).toBe(true);
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    expect(
      (await formMessageOf(form(el).shadowRoot!.querySelector("wt-form-actions")!))?.textContent,
    ).toContain(codeMessage("booking.invalid", "es-ES"));
  });

  it("keeps the form open and shows the error when an update fails", async () => {
    const api = stubApi({
      updateBooking: vi.fn().mockRejectedValue({ code: "booking.not_found" }),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "edit-bk-early");
    emitFromChild(form(el), "update-booking", { id: "bk-early", patch: { partySize: 6 } });
    await flush(el);
    expect(form(el).open).toBe(true);
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    expect(
      (await formMessageOf(form(el).shadowRoot!.querySelector("wt-form-actions")!))?.textContent,
    ).toContain(codeMessage("booking.not_found", "es-ES"));
  });

  it.each([
    ["en", "That table no longer exists"],
    ["es", "Esa mesa ya no existe"],
  ])("puts table.not_found with its actual tableId under Table (%s)", async (locale, sentence) => {
    const before = currentLocale();
    try {
      setLocale(locale);
      const api = stubApi({
        createBooking: vi
          .fn()
          .mockRejectedValue({ code: "table.not_found", params: { tableId: "t-1" } }),
      });
      const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      await flush(el);
      await click(el, "add-booking");
      emitFromChild(form(el), "create-booking", { ...booking(), tableId: "t-1" });
      await flush(el);
      const table = form(el).shadowRoot!.querySelector("wt-combobox")!;
      expect(table.error).toBe(sentence);
      expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    } finally {
      setLocale(before);
    }
  });

  it.each([
    ["en", "This booking's status changed while this page was open, so that change can't be made."],
    [
      "es",
      "El estado de esta reserva ha cambiado mientras esta página estaba abierta, así que no se puede hacer ese cambio.",
    ],
  ])(
    "words an edit refused for the booking's state as a refused change (%s)",
    async (locale, sentence) => {
      const before = currentLocale();
      try {
        setLocale(locale);
        const api = stubApi({
          updateBooking: vi.fn().mockRejectedValue({ code: "booking.invalid_transition" }),
        });
        const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
        await flush(el);
        await click(el, "edit-bk-early");
        emitFromChild(form(el), "update-booking", { id: "bk-early", patch: { partySize: 6 } });
        await flush(el);
        expect(
          (
            await formMessageOf(form(el).shadowRoot!.querySelector("wt-form-actions")!)
          )?.textContent?.trim(),
        ).toBe(sentence);
      } finally {
        setLocale(before);
      }
    },
  );

  it.each([
    ["en", "Dinner", "2 isn't on Dinner's floor plan."],
    ["es", "Cena", "2 no está en el plano de Cena."],
    ["gl-ES", "Cea", "2 non figura no plano de Cea."],
  ])(
    "keeps a draft after a layout refusal and lets staff retry (%s)",
    async (locale, layoutName, message) => {
      setLocale(locale);
      const refusal = {
        code: "booking.table_off_layout",
        params: { field: "tableId", layoutName, tableName: "2" },
      };
      const updateBooking = vi
        .fn()
        .mockRejectedValueOnce(refusal)
        .mockRejectedValueOnce(refusal)
        .mockResolvedValueOnce(undefined);
      const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
        api: stubApi({
          updateBooking,
          listTables: vi.fn().mockResolvedValue([{ ...TABLES[1], label: "2" }]),
        }),
      });
      await flush(el);
      await click(el, "edit-bk-early");
      const editor = form(el);
      const table = editor.shadowRoot!.querySelector("wt-combobox")!;
      const name = editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        "[data-test=contact-name]",
      )!;
      const time = editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
        "[data-test=booking-time]",
      )!;
      const save =
        editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
          "[data-test=confirm]",
        )!;
      emitFromChild(name, "wt-change", { value: "Taylor Morgan" });
      emitFromChild(time, "wt-change", { value: "21:30" });
      await editor.updateComplete;
      save.shadowRoot!.querySelector("button")!.focus();
      expect(editor.shadowRoot!.activeElement).toBe(save);
      save.click();
      await flush(el);

      expect(editor.open).toBe(true);
      expect(name.value).toBe("Taylor Morgan");
      expect(table.error).toBe(message);
      await expect
        .poll(() => table.shadowRoot!.activeElement)
        .toBe(table.shadowRoot!.querySelector('[role="combobox"]'));
      expect(save.disabled).toBe(false);

      emitFromChild(time, "wt-change", { value: "21:45" });
      await editor.updateComplete;
      expect(table.error).toBe("");
      save.shadowRoot!.querySelector("button")!.focus();
      save.click();
      await flush(el);
      expect(table.error).toBe(message);
      await expect
        .poll(() => table.shadowRoot!.activeElement)
        .toBe(table.shadowRoot!.querySelector('[role="combobox"]'));

      emitFromChild(time, "wt-change", { value: "13:30" });
      await editor.updateComplete;
      expect(table.error).toBe("");
      save.click();
      await flush(el);
      expect(updateBooking).toHaveBeenLastCalledWith("bk-early", {
        contactName: "Taylor Morgan",
      });
      expect(updateBooking.mock.lastCall![1]).not.toHaveProperty("tables");
      expect(editor.open).toBe(false);
    },
  );

  const refusedTable = {
    code: "table.not_found",
    params: { tableId: "t-1", field: "tableId" },
    status: 409,
  };
  it.each([
    [
      "a create's",
      { createBooking: vi.fn().mockRejectedValue(refusedTable) },
      "add-booking",
      "create-booking",
      { ...booking(), tableId: "t-1" },
    ],
    [
      "an update's",
      { updateBooking: vi.fn().mockRejectedValue(refusedTable) },
      "edit-bk-early",
      "update-booking",
      { id: "bk-early", patch: { tableId: "t-1" } },
    ],
  ] as const)(
    "shows %s refusal naming the table under the form's Table field, not on the screen",
    async (_, overrides, opener, event, detail) => {
      const api = stubApi(overrides);
      const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      await flush(el);
      await click(el, opener);
      emitFromChild(form(el), event, detail);
      await flush(el);
      await form(el).updateComplete;
      expect(form(el).open).toBe(true);
      const table = form(el).shadowRoot!.querySelector<HTMLElement & { error: string }>(
        "[data-test=booking-table]",
      )!;
      expect(table.error).toBe(codeMessage("table.not_found"));
      expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    },
  );

  it("shows the error when a lifecycle move fails (no-show)", async () => {
    const api = stubApi({
      markNoShow: vi.fn().mockRejectedValue({ code: "booking.invalid_transition" }),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "no-show-bk-late");
    await flush(el);
    expect(actionWarning(el)?.message).toBe(
      "El estado de esta reserva ha cambiado mientras esta página estaba abierta, así que no se puede hacer ese cambio.",
    );
  });

  const staleStatus = { code: "booking.invalid_transition" };
  const refusedMoves = [
    ["a seat", "seatBooking", "seat-bk-early", "bk-early", "seated"],
    ["a no-show", "markNoShow", "no-show-bk-late", "bk-late", "no_show"],
  ] as const;

  it.each(refusedMoves)(
    "re-reads the list after %s refused for a changed status, keeping the refusal",
    async (_, method, button, id, status) => {
      const api = stubApi({ [method]: vi.fn().mockRejectedValue(staleStatus) });
      const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      await flush(el);
      vi.mocked(api.listBookings).mockResolvedValue(
        BOOKINGS.map((b) => (b.id === id ? { ...b, status } : b)),
      );
      await click(el, button);
      await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
      await flush(el);
      expect(q(el, button)).toBeNull();
      expect(actionWarning(el)?.message).toContain(
        codeMessage("booking.invalid_transition", "es-ES"),
      );
    },
  );

  it.each(refusedMoves)(
    "keeps the refusal of %s when the re-read after it fails",
    async (_, method, button) => {
      const api = stubApi({ [method]: vi.fn().mockRejectedValue(staleStatus) });
      const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      await flush(el);
      vi.mocked(api.listBookings).mockRejectedValue({ code: "connection.failed" });
      await click(el, button);
      await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
      await flush(el);
      expect(el.shadowRoot!.querySelector(".read-kept > [data-first-read-failed]")).not.toBeNull();
      const panel = el.shadowRoot!.querySelector("[data-first-read-failed]")!;
      expect(
        panel.nextElementSibling!.getBoundingClientRect().top -
          panel.getBoundingClientRect().bottom,
      ).toBeCloseTo(12);

      expect(actionWarning(el)?.message).toContain(
        codeMessage("booking.invalid_transition", "es-ES"),
      );
      actionWarning(el)!.dispatchEvent(new CustomEvent("wt-close"));
      await el.updateComplete;
      expect(actionWarning(el)).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-first-read-failed]")).not.toBeNull();
    },
  );

  it.each([
    ["re-read succeeds", true],
    ["re-read fails", false],
  ] as const)(
    "keeps an edit refused for a changed status open with its refusal when the %s",
    async (_, rereadSucceeds) => {
      const api = stubApi({ updateBooking: vi.fn().mockRejectedValue(staleStatus) });
      const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      await flush(el);
      await click(el, "edit-bk-early");
      if (rereadSucceeds)
        vi.mocked(api.listBookings).mockResolvedValue(
          BOOKINGS.map((b) => (b.id === "bk-early" ? { ...b, status: "seated" as const } : b)),
        );
      else vi.mocked(api.listBookings).mockRejectedValue({ code: "connection.failed" });
      emitFromChild(form(el), "update-booking", { id: "bk-early", patch: { partySize: 6 } });
      await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(2));
      await flush(el);
      if (rereadSucceeds) expect(q(el, "edit-bk-early")).toBeNull();
      expect(form(el).open).toBe(true);
      expect(form(el).busy).toBe(false);
      expect(
        (await formMessageOf(form(el).shadowRoot!.querySelector("wt-form-actions")!))?.textContent,
      ).toContain(codeMessage("booking.invalid_transition", "es-ES"));
    },
  );

  it.each([
    ["a seat", "seatBooking", "seat-bk-early"],
    ["a no-show", "markNoShow", "no-show-bk-late"],
  ] as const)("does not re-read after %s refused for another reason", async (_, method, button) => {
    const api = stubApi({ [method]: vi.fn().mockRejectedValue({ code: "booking.not_found" }) });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, button);
    await flush(el);
    await flush(el);
    expect(actionWarning(el)?.message).toContain(codeMessage("booking.not_found", "es-ES"));
    expect(api.listBookings).toHaveBeenCalledTimes(1);
  });

  it("does not re-read after an edit refused for another reason", async () => {
    const api = stubApi({
      updateBooking: vi.fn().mockRejectedValue({ code: "booking.not_found" }),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "edit-bk-early");
    emitFromChild(form(el), "update-booking", { id: "bk-early", patch: { partySize: 6 } });
    await flush(el);
    await flush(el);
    expect(form(el).open).toBe(true);
    expect(vi.mocked(api.listBookings).mock.calls).toEqual([[today()]]);
  });

  it("single-flights the create: a second create while one is in flight is dropped", async () => {
    let resolve!: () => void;
    const createBooking = vi
      .fn()
      .mockImplementation(
        () => new Promise<{ id: string }>((r) => (resolve = () => r({ id: "x" }))),
      );
    const api = stubApi({ createBooking });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "add-booking");
    const detail = {
      bookingDate: "2026-08-20",
      bookingTime: "20:00",
      partySize: 4,
      contactName: "Morgan",
      contactPhone: null,
      notes: null,
      tableId: null,
    };
    emitFromChild(form(el), "create-booking", detail);
    emitFromChild(form(el), "create-booking", detail);
    await el.updateComplete;
    expect(createBooking).toHaveBeenCalledTimes(1);
    expect(form(el).busy).toBe(true);
    resolve();
    await flush(el);
    expect(form(el).busy).toBe(false);
  });

  it("surfaces table_required (no API call, no confirm) when a table-less booking has no tables to offer", async () => {
    // With no table assigned and none to offer, seating can only fail server-side, so the screen
    // surfaces the error locally rather than present a confirm.
    const api = stubApi({ listTables: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "seat-bk-late"); // no table assigned, and no tables to offer
    await flush(el);
    expect(api.seatBooking).not.toHaveBeenCalled();
    expect(bookingRows(el).querySelector("[data-test=confirm-seat-bk-late]")).toBeNull();
    expect(actionWarning(el)?.message).toContain(codeMessage("booking.table_required", "es-ES"));
    setLocale("en-GB");
    await expect
      .poll(() => actionWarning(el)?.message)
      .toBe("There is no table to seat this booking.");
  });

  it("ignores an edit for a booking no longer in the list (a stale click)", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    // Hold the row's Edit button, then let a live refresh drop that booking from the list: the held
    // button still carries the old id, which the screen must resolve against what it holds now.
    const edit = q(el, "edit-bk-early")!;
    vi.mocked(api.listBookings).mockResolvedValue([]);
    liveData.invalidate([{ type: "bookings", id: "bk-early" }]);
    await vi.waitFor(() => expect(q(el, "edit-bk-early")).toBeNull());
    edit.click();
    await el.updateComplete;
    expect(form(el).open).toBe(false);
    expect(form(el).booking).toBeNull();
  });

  it("single-flights an update: a second update while one is in flight is dropped", async () => {
    let resolve!: () => void;
    const updateBooking = vi
      .fn()
      .mockImplementation(() => new Promise<void>((r) => (resolve = () => r())));
    const api = stubApi({ updateBooking });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "edit-bk-early");
    emitFromChild(form(el), "update-booking", { id: "bk-early", patch: { partySize: 6 } });
    emitFromChild(form(el), "update-booking", { id: "bk-early", patch: { partySize: 6 } });
    await el.updateComplete;
    expect(updateBooking).toHaveBeenCalledTimes(1);
    expect(form(el).busy).toBe(true);
    resolve();
    await flush(el);
    expect(form(el).busy).toBe(false);
    // A successful update closes the form, so re-open it the way a person would before the next one:
    // the gate reopens once the first update settles.
    expect(form(el).open).toBe(false);
    await click(el, "edit-bk-early");
    expect(form(el).open).toBe(true);
    emitFromChild(form(el), "update-booking", { id: "bk-early", patch: { partySize: 7 } });
    await el.updateComplete;
    expect(updateBooking).toHaveBeenCalledTimes(2);
    expect(updateBooking).toHaveBeenLastCalledWith("bk-early", { partySize: 7 });
    resolve();
    await flush(el);
  });

  it("single-flights a seat: a second Seat click while one is in flight is dropped", async () => {
    let resolve!: () => void;
    const seatBooking = vi
      .fn()
      .mockImplementation(
        () => new Promise<{ tabId: string }>((r) => (resolve = () => r({ tabId: "tab-9" }))),
      );
    const api = stubApi({ seatBooking });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "seat-bk-early"); // bk-early has a table → seats straight away
    await click(el, "seat-bk-early");
    expect(seatBooking).toHaveBeenCalledTimes(1);
    resolve();
    await flush(el);
    // The gate reopens once the first seat settles.
    await click(el, "seat-bk-early");
    expect(seatBooking).toHaveBeenCalledTimes(2);
  });

  it("single-flights a lifecycle move: a second click while one is in flight is dropped", async () => {
    let resolve!: () => void;
    const markNoShow = vi
      .fn()
      .mockImplementation(() => new Promise<void>((r) => (resolve = () => r())));
    const api = stubApi({ markNoShow });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "no-show-bk-late");
    await click(el, "no-show-bk-late");
    expect(markNoShow).toHaveBeenCalledTimes(1);
    resolve();
    await flush(el);
    await click(el, "no-show-bk-late");
    expect(markNoShow).toHaveBeenCalledTimes(2);
  });

  it("renders exactly one h1 (its own title)", async () => {
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi(),
    });
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("h1").length).toBe(1);
  });
});

it("refreshes the selected day's bookings after an external change", async () => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
  await flush(el);
  expect((el as unknown as { bookings: Booking[] }).bookings).toHaveLength(2);
  vi.mocked(api.listBookings).mockResolvedValue([]);
  liveData.invalidate([{ type: "bookings", id: "booking" }]);
  await vi.waitFor(() => expect((el as unknown as { bookings: Booking[] }).bookings).toEqual([]));
});

it.each([
  "opening_hours",
  "menu_periods",
  "departments",
  "seasons",
  "special_days",
  "special_day_dates",
  "settings.business_day",
  "settings.venue",
  "day_cutover_changes",
  "taxpayer",
  "settings.online_booking",
  "booking_profiles",
  "booking_paint_days",
  "booking_paint_blocks",
])("regroups the open diary when %s changes", async (type) => {
  setLocale("en-GB");
  const liveData = new LiveData();
  const diary = {
    department: "Terrace",
    period: "Dinner",
    timeZone: "UTC",
  };
  const listBookings = vi.fn().mockResolvedValue([booking({ diary })]);
  const api = Object.assign(stubApi({ listBookings }), { liveData });
  const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
  const heading = () => el.shadowRoot!.querySelector(".list h2")?.textContent;
  await vi.waitFor(() => expect(heading()).toContain("Dinner"));
  listBookings.mockResolvedValue([booking({ diary: { ...diary, period: null } })]);
  liveData.invalidate([{ type }]);
  await vi.waitFor(() => expect(heading()).toContain("Other times"));
});

it.each([
  "booking_advances",
  "bill_advances",
  "advance_outcomes",
  "sale_reissues",
  "refunds",
  "print_jobs",
  "outgoing_mail",
])(
  "re-reads the day's bookings when a booking payment's or email's %s change, so its row follows",
  async (type) => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    expect((el as unknown as { bookings: Booking[] }).bookings).toHaveLength(2);
    vi.mocked(api.listBookings).mockResolvedValue([]);
    liveData.invalidate([{ type, id: "row" }]);
    await vi.waitFor(() => expect((el as unknown as { bookings: Booking[] }).bookings).toEqual([]));
  },
);

it.each(["settings.venue_printers", "printers"])(
  "re-reads the day's bookings when %s change, so where a correction prints, and the printer's name, follow",
  async (type) => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    expect((el as unknown as { bookings: Booking[] }).bookings).toHaveLength(2);
    vi.mocked(api.listBookings).mockResolvedValue([]);
    liveData.invalidate([{ type }]);
    await vi.waitFor(() => expect((el as unknown as { bookings: Booking[] }).bookings).toEqual([]));
  },
);

it("re-reads the day's bookings when a table changes, so a renamed table's row follows", async () => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
  await flush(el);
  vi.mocked(api.listBookings).mockResolvedValue([
    booking({ id: "bk-early", contactName: "Taylor", tables: [{ id: "t-2", name: "Window" }] }),
  ]);
  liveData.invalidate([{ type: "dining_tables", id: "t-2" }]);
  await vi.waitFor(() =>
    expect(bookingRows(el).querySelector("[data-test=row-table]")?.textContent!.trim()).toBe(
      "Window",
    ),
  );
});

it("refreshes the tables through the api's background copy after an external change", async () => {
  const liveData = new LiveData();
  const background = stubApi({ listTables: vi.fn().mockResolvedValue([TABLES[0]]) });
  const api = Object.assign(stubApi(), { liveData, background });
  const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
  await flush(el);
  expect(api.listTables).toHaveBeenCalledTimes(1);
  liveData.invalidate([{ type: "dining_tables", id: "t-2" }]);
  await vi.waitFor(() =>
    expect((el as unknown as { tables: DashboardTable[] }).tables).toEqual([TABLES[0]]),
  );
  // The initial read went through the api itself; the refresh went through `background` alone.
  expect(api.listTables).toHaveBeenCalledTimes(1);
  expect(background.listTables).toHaveBeenCalledTimes(1);
});

it.each([
  { type: "dining_tables", id: "t-2" },
  { type: "party_tables", id: "p-1" },
])("refreshes the tables with no background copy after a change to $type", async (change) => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
  await flush(el);
  expect(api.listTables).toHaveBeenCalledTimes(1);
  vi.mocked(api.listTables).mockResolvedValue([TABLES[0]!]);
  liveData.invalidate([change]);
  await vi.waitFor(() =>
    expect((el as unknown as { tables: DashboardTable[] }).tables).toEqual([TABLES[0]]),
  );
  expect(api.listTables).toHaveBeenCalledTimes(2);
});

it("clears a failed load's message once the server answers again", async () => {
  const liveData = new LiveData();
  const api = Object.assign(
    stubApi({ listBookings: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
    { liveData },
  );
  const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent).toContain(
      readStateCopy("es-ES").unreachable,
    ),
  );
  vi.mocked(api.listBookings).mockResolvedValue(BOOKINGS);
  liveData.refresh();
  await vi.waitFor(() =>
    expect(bookingRows(el).querySelectorAll("tr[data-row-key]")).toHaveLength(2),
  );
  expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
});

it("keeps a failed move's connection message through a later failed refresh and the recovery", async () => {
  const liveData = new LiveData();
  const api = Object.assign(
    stubApi({ markNoShow: vi.fn().mockRejectedValue({ code: "connection.failed" }) }),
    { liveData },
  );
  const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
  await flush(el);
  vi.mocked(api.listBookings).mockRejectedValue({ code: "connection.failed" });
  liveData.refresh();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[role=alert]")).not.toBeNull());
  await click(el, "no-show-bk-late");
  await vi.waitFor(() => expect(api.markNoShow).toHaveBeenCalledOnce());
  await flush(el);
  liveData.refresh();
  await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(3));
  await flush(el);
  vi.mocked(api.listBookings).mockResolvedValue(BOOKINGS);
  liveData.refresh();
  await vi.waitFor(() => expect(api.listBookings).toHaveBeenCalledTimes(4));
  await flush(el);
  expect(actionWarning(el)?.message).toContain(codeMessage("connection.failed", "es-ES"));
});

it.each([
  [
    "create",
    async (el: BookingsScreen) => {
      await click(el, "add-booking");
      emitFromChild(form(el), "create-booking", {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 4,
        contactName: "Morgan",
        contactPhone: null,
        notes: null,
        tableId: null,
      });
    },
  ],
  [
    "update",
    async (el: BookingsScreen) => {
      await click(el, "edit-bk-early");
      emitFromChild(form(el), "update-booking", { id: "bk-early", patch: { partySize: 6 } });
    },
  ],
  ["seat", (el: BookingsScreen) => click(el, "seat-bk-early")],
  ["no-show", (el: BookingsScreen) => click(el, "no-show-bk-late")],
] as const)(
  "clears a reload's failure after a saved %s once the server answers again",
  async (_name, act) => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    vi.mocked(api.listBookings).mockRejectedValue({ code: "connection.failed" });
    await act(el);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent).toContain(
        readStateCopy("es-ES").unreachable,
      ),
    );
    vi.mocked(api.listBookings).mockResolvedValue(BOOKINGS);
    liveData.refresh();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull());
  },
);

it.each(["dining_tables", "floor_zones"])(
  "refreshes table choices after %s changes",
  async (type) => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    vi.mocked(api.listTables).mockResolvedValue([]);
    liveData.invalidate([{ type, id: "changed" }]);
    await vi.waitFor(() => expect(api.listTables).toHaveBeenCalledTimes(2));
    await click(el, "seat-bk-late");
    await flush(el);
    expect(api.seatBooking).not.toHaveBeenCalled();
    expect(bookingRows(el).querySelector("[data-test=confirm-seat-bk-late]")).toBeNull();
    expect(actionWarning(el)?.message).toContain(codeMessage("booking.table_required", "es-ES"));
  },
);

it("moves an open seat picker to the first free table when a refresh drops its table", async () => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
  await flush(el);
  await click(el, "seat-bk-late");
  await chooseOption(bookingRows(el).querySelector("wt-combobox[name=seat-table]")!, "t-2");
  await el.updateComplete;
  vi.mocked(api.listTables).mockResolvedValue([TABLES[0]!]);
  liveData.invalidate([{ type: "dining_tables", id: "t-2" }]);
  await vi.waitFor(() => expect(api.listTables).toHaveBeenCalledTimes(2));
  await flush(el);
  await click(el, "confirm-seat-bk-late");
  await flush(el);
  expect(api.seatBooking).toHaveBeenCalledWith("bk-late", { tableId: TABLES[0]!.id });
});

it("closes an open seat picker and asks for a table when a refresh leaves none", async () => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
  await flush(el);
  await click(el, "seat-bk-late");
  await el.updateComplete;
  expect(bookingRows(el).querySelector("[data-test=confirm-seat-bk-late]")).not.toBeNull();
  vi.mocked(api.listTables).mockResolvedValue([]);
  liveData.invalidate([{ type: "dining_tables", id: "changed" }]);
  await vi.waitFor(() => expect(api.listTables).toHaveBeenCalledTimes(2));
  await flush(el);
  expect(bookingRows(el).querySelector("[data-test=confirm-seat-bk-late]")).toBeNull();
  expect(actionWarning(el)?.message).toContain(codeMessage("booking.table_required", "es-ES"));
  expect(api.seatBooking).not.toHaveBeenCalled();
});

let previousLocale: string;
beforeEach(async () => {
  await page.viewport(1280, 900);
  previousLocale = currentLocale();
  setLocale("es-ES");
});
afterEach(() => setLocale(previousLocale));

it("updates the default seating table after the page language changes", async () => {
  const previous = currentLocale();
  try {
    setLocale("en-GB");
    const api = stubApi({
      listTables: vi.fn().mockResolvedValue([
        { ...TABLES[0], id: "gnocchi", label: "Ñoquis" },
        { ...TABLES[1], id: "nut", label: "Nuez" },
      ]),
    });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    setLocale("es-ES");
    await el.updateComplete;
    await click(el, "seat-bk-late");
    const field = bookingRows(el).querySelector<HTMLElement & { value: string }>(
      "[data-test=seat-table-bk-late]",
    );
    expect(field?.value).toBe("nut");
  } finally {
    setLocale(previous);
  }
});

describe("the table each booking row shows", () => {
  async function rowTables(
    locale: string,
    bookings: Booking[],
  ): Promise<Record<string, string | null>> {
    const before = currentLocale();
    setLocale(locale);
    try {
      const api = stubApi({ listBookings: vi.fn().mockResolvedValue(bookings) });
      const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      await flush(el);
      const rows = [...bookingRows(el).querySelectorAll("tr[data-row-key]")];
      return Object.fromEntries(
        rows.map((row) => [
          row.querySelector("[data-test=row-name]")!.textContent!.trim(),
          row.querySelector("[data-test=row-table]")?.textContent!.trim() ?? null,
        ]),
      );
    } finally {
      setLocale(before);
    }
  }

  it("shows the table name the server sent, whether or not the table is on the seating list", async () => {
    const shown = await rowTables("en-GB", [
      booking({ id: "bk-a", contactName: "Ana", tables: [{ id: "t-1", name: "Window" }] }),
      booking({ id: "bk-b", contactName: "Bea", tables: [{ id: "t-off-floor", name: "Patio" }] }),
    ]);
    expect(shown).toEqual({ Ana: "Window", Bea: "Patio" });
  });

  it("warns when the booking has no table in a venue with tables", async () => {
    const shown = await rowTables("en-GB", [
      booking({ id: "bk-a", contactName: "Ana", tables: [] }),
    ]);
    expect(shown).toEqual({ Ana: "No table" });
  });

  it("warns when a waiting booking's only table was removed, and names it once they have come", async () => {
    const removed = { id: null, name: "Window" };
    const shown = await rowTables("en-GB", [
      booking({ id: "bk-a", contactName: "Ana", tables: [removed] }),
      booking({ id: "bk-b", contactName: "Bea", tables: [removed, { id: "t-1", name: "Patio" }] }),
      booking({ id: "bk-c", contactName: "Cai", status: "completed", tables: [removed] }),
    ]);
    expect(shown).toEqual({ Ana: "No table", Bea: "Window, Patio", Cai: "Window" });
  });

  it("shows no table when the table's name is empty", async () => {
    const shown = await rowTables("en-GB", [
      booking({ id: "bk-a", contactName: "Ana", tables: [{ id: "t-1", name: "" }] }),
    ]);
    expect(shown).toEqual({ Ana: null });
  });

  it("names the table in Spanish", async () => {
    const shown = await rowTables("es-ES", [
      booking({ id: "bk-a", contactName: "Ana", tables: [{ id: "t-1", name: "Terrace 7" }] }),
    ]);
    expect(shown).toEqual({
      Ana: "Terrace 7",
    });
  });
});

describe("the table picker of Seat", () => {
  type Picker = HTMLElementTagNameMap["wt-combobox"];
  const picker = (el: BookingsScreen) =>
    (el.shadowRoot!.querySelector<Picker>("wt-combobox[name=seat-table]") ??
      bookingRows(el).querySelector<Picker>("wt-combobox[name=seat-table]"))!;
  const tables = [
    { ...TABLES[0]!, label: "Main dining 1" },
    { ...TABLES[1]!, label: "Main dining 2", inUse: true as const },
  ];

  it.each([
    ["en", "en"],
    ["es", "es"],
    ["gl-ES", "gl-ES"],
    ["eu-ES", "eu-ES"],
    ["ca-ES", "ca-ES"],
    ["ca-ES-valencia", "ca-ES"],
  ] as const)("says which table is in use, in %s", async (locale, words) => {
    setLocale(locale);
    const description = BOOKINGS_STRINGS[words]["booking.table_in_use"];
    expect(description).toMatch(/\p{L}/u);
    if (words !== "en") expect(description).not.toBe("In use");
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi({ listTables: vi.fn().mockResolvedValue(tables) }),
    });
    await flush(el);
    await click(el, "seat-bk-late");
    expect(picker(el).options).toEqual([
      { value: "t-1", label: "Main dining 1" },
      { value: "t-2", label: "Main dining 2", description, disabled: true },
    ]);
  });

  /** The box as it answers: a table in use is refused. */
  const boxWith = (listed: DashboardTable[]) => {
    const liveData = new LiveData();
    const answers = { tables: listed };
    const api = Object.assign(
      stubApi({
        listTables: vi.fn(async () => answers.tables),
        seatBooking: vi.fn(async (_id: string, body?: { tableId?: string }) => {
          if (answers.tables.find(({ id }) => id === body?.tableId)?.inUse)
            throw Object.assign(new Error(), { code: "tab.already_open" });
          return { tabId: "tab-9" };
        }),
      }),
      { liveData },
    );
    return {
      api,
      async change(next: DashboardTable[]) {
        const reads = vi.mocked(api.listTables).mock.calls.length;
        answers.tables = next;
        liveData.invalidate([{ type: "party_tables", id: "changed" }]);
        await vi.waitFor(() => expect(api.listTables).toHaveBeenCalledTimes(reads + 1));
      },
    };
  };
  const [free, used] = tables as [DashboardTable, DashboardTable];

  it("does not let a table in use be chosen", async () => {
    setLocale("en");
    const { api } = boxWith([free, used]);
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "seat-bk-late");
    await picker(el).updateComplete;
    await userEvent.click(picker(el));
    const row = page.getByRole("option", { name: "Main dining 2" });
    await expect.element(row).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(row, { force: true });
    await el.updateComplete;
    expect(picker(el).value).toBe("t-1");
    await userEvent.keyboard("{Escape}");
    await click(el, "confirm-seat-bk-late");
    await flush(el);
    expect(api.seatBooking).toHaveBeenCalledExactlyOnceWith("bk-late", { tableId: "t-1" });
  });

  it("starts on the first free table", async () => {
    const { api } = boxWith([
      { ...free, inUse: true },
      { ...used, inUse: undefined },
    ] as DashboardTable[]);
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "seat-bk-late");
    expect(picker(el).value).toBe("t-2");
    await click(el, "confirm-seat-bk-late");
    await flush(el);
    expect(api.seatBooking).toHaveBeenCalledExactlyOnceWith("bk-late", { tableId: "t-2" });
  });

  it("says there is no table, and opens no list, when every table is in use", async () => {
    setLocale("en");
    const { api } = boxWith([{ ...free, inUse: true }, used]);
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "seat-bk-late");
    await flush(el);
    expect(picker(el)).toBeNull();
    expect(actionWarning(el)?.message).toBe("There is no table to seat this booking.");
    expect(api.seatBooking).not.toHaveBeenCalled();
  });

  it("takes the message away once a table is free, and not before", async () => {
    setLocale("en");
    const busy = { ...free, inUse: true as const };
    const { api, change } = boxWith([busy, used]);
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "seat-bk-late");
    await flush(el);
    const message = "There is no table to seat this booking.";
    expect(actionWarning(el)?.message).toBe(message);
    await change([used, busy]);
    await flush(el);
    expect(actionWarning(el)?.message).toBe(message);
    await change([busy, { ...used, inUse: undefined } as never]);
    await flush(el);
    expect(actionWarning(el)).toBeNull();
    await click(el, "seat-bk-late");
    expect(picker(el).value).toBe("t-2");
  });

  it("keeps another action's refusal that replaced the message when a table is freed", async () => {
    setLocale("en");
    const { api, change } = boxWith([{ ...free, inUse: true }, used]);
    let refuse!: (error: unknown) => void;
    vi.mocked(api.markNoShow).mockReturnValue(new Promise((_, reject) => (refuse = reject)));
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "no-show-bk-early");
    await click(el, "seat-bk-late");
    expect(actionWarning(el)?.message).toBe("There is no table to seat this booking.");
    refuse(Object.assign(new Error(), { code: "booking.not_found" }));
    await flush(el);
    expect(actionWarning(el)?.message).toBe(codeMessage("booking.not_found"));
    await change([free, used]);
    await flush(el);
    expect(actionWarning(el)?.message).toBe(codeMessage("booking.not_found"));
    await click(el, "seat-bk-late");
    expect(picker(el).value).toBe("t-1");
  });

  it("keeps the box's refusal to seat another booking when a table is freed", async () => {
    setLocale("en");
    const { api, change } = boxWith([{ ...free, inUse: true }, used]);
    let refuse!: (error: unknown) => void;
    vi.mocked(api.seatBooking).mockReturnValue(new Promise((_, reject) => (refuse = reject)));
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    const message = "There is no table to seat this booking.";
    await click(el, "seat-bk-early");
    await click(el, "seat-bk-late");
    expect(actionWarning(el)?.message).toBe(message);
    refuse(Object.assign(new Error(), { code: "booking.table_required" }));
    await flush(el);
    expect(actionWarning(el)?.message).toBe(message);
    await change([free, used]);
    await flush(el);
    expect(actionWarning(el)?.message).toBe(message);
  });

  it("keeps the chosen table when a party sits there meanwhile, and shows the box's refusal", async () => {
    setLocale("en");
    const { api, change } = boxWith([free, { ...used, inUse: undefined } as never]);
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "seat-bk-late");
    await change([{ ...free, inUse: true }, tables[1]!]);
    await vi.waitFor(() => expect(picker(el).options[0]!.disabled).toBe(true));
    expect(picker(el).value).toBe("t-1");
    await click(el, "confirm-seat-bk-late");
    await flush(el);
    expect(api.seatBooking).toHaveBeenCalledExactlyOnceWith("bk-late", { tableId: "t-1" });
    expect(actionWarning(el)?.message).toBe(codeMessage("tab.already_open"));
    expect(picker(el).value).toBe("t-1");
  });

  it("goes to the first free table when the chosen one is taken off the floor", async () => {
    const { api, change } = boxWith([free, used]);
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "seat-bk-late");
    await change([used, { ...free, id: "t-3", label: "Main dining 3" }]);
    await vi.waitFor(() => expect(picker(el).value).toBe("t-3"));
    await change([used]);
    await vi.waitFor(() => expect(picker(el)).toBeNull());
    expect(actionWarning(el)?.message).toContain(codeMessage("booking.table_required"));
  });

  describe("with tables in two departments", () => {
    const room = { id: "room", name: "Room" };
    const bar = { id: "bar", name: "Bar" };
    const inRoom = { ...free, department: room };
    const inBar = { ...free, id: "t-bar", label: "Bar 1", department: bar };
    const busy = (table: DashboardTable): DashboardTable => ({ ...table, inUse: true });
    const message = "There is no table to seat this booking.";
    /** Two bookings with no table, Morgan's in Room and Nora's in Bar. */
    const onScreen = async (listed: DashboardTable[]) => {
      setLocale("en");
      const { api, change } = boxWith(listed);
      const diary = { period: null, timeZone: "UTC", department: "Bar" };
      const nora = booking({ id: "bk-bar", contactName: "Nora", departmentId: "bar", diary });
      const morgan = {
        ...BOOKINGS[0]!,
        departmentId: "room",
        diary: { ...diary, department: "Room" },
      };
      vi.mocked(api.listBookings).mockResolvedValue([morgan, nora]);
      const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
      await flush(el);
      return {
        el,
        async change(next: DashboardTable[]) {
          await change(next);
          await flush(el);
        },
        /** Morgan's booking leaves the list, or comes back to it. */
        async morganListed(there: boolean) {
          vi.mocked(api.listBookings).mockResolvedValue(there ? [morgan, nora] : [nora]);
          api.liveData.invalidate([{ type: "bookings" }]);
          await vi.waitFor(() =>
            expect(bookingRows(el).querySelector("[data-test=seat-bk-late]") !== null).toBe(there),
          );
        },
      };
    };

    it("takes the message away only once a table of the booking's own department is free", async () => {
      const { el, change } = await onScreen([busy(inRoom), busy(inBar)]);
      await click(el, "seat-bk-late");
      expect(actionWarning(el)?.message).toBe(message);
      await change([busy(inRoom), inBar]);
      expect(actionWarning(el)?.message).toBe(message);
      await change([inRoom, inBar]);
      expect(actionWarning(el)).toBeNull();
    });

    it("judges the message by the booking last asked about", async () => {
      const { el, change } = await onScreen([busy(inRoom), busy(inBar)]);
      await click(el, "seat-bk-late");
      await click(el, "seat-bk-bar");
      await change([inRoom, busy(inBar)]);
      expect(actionWarning(el)?.message).toBe(message);
      await change([busy(inRoom), inBar]);
      expect(actionWarning(el)).toBeNull();
    });

    it("never moves an open list to another department's table, and says when its own has none", async () => {
      const { el, change } = await onScreen([inBar, inRoom]);
      await click(el, "seat-bk-late");
      expect(picker(el).options.map(({ value }) => value)).toEqual(["t-1"]);
      expect(picker(el).value).toBe("t-1");
      await change([inBar, { ...inRoom, id: "t-3" }]);
      expect(picker(el).value).toBe("t-3");
      await change([inBar]);
      expect(picker(el)).toBeNull();
      expect(actionWarning(el)?.message).toBe(message);
      await change([busy(inBar)]);
      await change([inBar]);
      expect(actionWarning(el)?.message).toBe(message);
      await change([inBar, inRoom]);
      expect(actionWarning(el)).toBeNull();
    });

    it("judges the message by the same department once its booking has left the list", async () => {
      const { el, change, morganListed } = await onScreen([busy(inRoom), busy(inBar)]);
      await click(el, "seat-bk-late");
      await morganListed(false);
      expect(actionWarning(el)?.message).toBe(message);
      await change([busy(inRoom), inBar]);
      expect(actionWarning(el)?.message).toBe(message);
      await change([inRoom, inBar]);
      expect(actionWarning(el)).toBeNull();
    });

    it("says nothing about an open window whose booking has left the list", async () => {
      const { el, change, morganListed } = await onScreen([inRoom, inBar]);
      await click(el, "seat-bk-late");
      expect(picker(el).value).toBe("t-1");
      await morganListed(false);
      expect(picker(el)).toBeNull();
      await change([busy(inRoom), inBar]);
      expect(actionWarning(el)).toBeNull();
      await change([inBar]);
      expect(actionWarning(el)).toBeNull();
    });

    it("does not open the list again on a table no longer offered when the booking comes back", async () => {
      const { el, change, morganListed } = await onScreen([inRoom, inBar]);
      await click(el, "seat-bk-late");
      expect(picker(el).value).toBe("t-1");
      await morganListed(false);
      await change([{ ...inRoom, id: "t-3" }, inBar]);
      await morganListed(true);
      expect(picker(el)).toBeNull();
    });
  });

  it("still seats a booking that names its table at once", async () => {
    const { api } = boxWith([free, { ...TABLES[1]! }]);
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    await click(el, "seat-bk-early");
    await flush(el);
    expect(picker(el)).toBeNull();
    expect(api.seatBooking).toHaveBeenCalledExactlyOnceWith("bk-early");
  });

  it("says it in the phone's window too", async () => {
    const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi({ listTables: vi.fn().mockResolvedValue(tables) }),
    });
    await flush(el);
    await click(el, "seat-bk-late");
    host.style.inlineSize = "390px";
    await expect.poll(() => picker(el).closest("wt-modal")).not.toBeNull();
    expect(picker(el).options[1]!.description).toBe(t("booking.table_in_use"));
  });

  it("shows a clipped Spanish selection in full and keeps the gap out of Edit", async () => {
    setLocale("es");
    const label = "Terrace window 1";
    const api = stubApi({ listTables: vi.fn().mockResolvedValue([{ ...tables[0]!, label }]) });
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    await flush(el);
    const errors: string[] = [];
    const capture = (event: ErrorEvent) => errors.push(event.message);
    const observer = new ResizeObserver(() => {});
    observer.observe(el);
    window.addEventListener("error", capture);
    onTestFinished(() => {
      observer.disconnect();
      window.removeEventListener("error", capture);
    });
    await click(el, "seat-bk-late");
    const field = picker(el);
    await field.updateComplete;
    const prompt = field.parentElement!;
    const value = field.shadowRoot!.querySelector<HTMLElement>('[part="value"]')!;
    expect(value.scrollWidth).toBeGreaterThan(value.clientWidth);
    const box = field.getBoundingClientRect();
    expect.soft(bookingRows(el).elementFromPoint(box.x + 8, box.top - 3)).toBe(prompt);
    expect.soft(bookingRows(el).elementFromPoint(box.x + 8, box.bottom + 3)).toBe(prompt);
    await expect.poll(() => prompt.innerText).toContain(label);
    await new Promise(requestAnimationFrame);
    expect(errors).toEqual([]);
    expect(prompt.scrollWidth).toBeLessThanOrEqual(prompt.clientWidth);
    expect(
      field
        .shadowRoot!.querySelector("[aria-labelledby]")!
        .getAttribute("aria-labelledby")!
        .split(" "),
    ).toContain(value.id);
    expect
      .soft(prompt.querySelector('[part="seat-name"]')!.getAttribute("aria-hidden"))
      .toBe("true");
    const root = document.documentElement.style;
    const before = root.fontSize;
    onTestFinished(() => {
      root.fontSize = before;
    });
    root.fontSize = "125%";
    expect(field.getBoundingClientRect().width).toBeGreaterThan(box.width);
  });

  it("is wide enough at 1280 px to read its label and value", async () => {
    setLocale("en");
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi({ listTables: vi.fn().mockResolvedValue(tables) }),
    });
    await flush(el);
    await click(el, "seat-bk-late");
    await picker(el).updateComplete;
    const root = picker(el).shadowRoot!;
    const texts = [...root.querySelectorAll<HTMLElement>("*")].filter(
      (node) =>
        node.checkVisibility() &&
        [...node.childNodes].some(
          (child) =>
            child.nodeType === Node.TEXT_NODE &&
            ["Table", "Main dining 1"].includes(child.textContent!.trim()),
        ),
    );
    expect(texts.map((node) => node.textContent!.trim()).sort()).toEqual([
      "Main dining 1",
      "Table",
    ]);
    for (const node of texts)
      expect(node.scrollWidth, node.textContent!).toBeLessThanOrEqual(node.clientWidth);
    expect(picker(el).parentElement!.innerText).not.toContain("Main dining 1");
    const cell = picker(el).closest("td")!;
    const style = getComputedStyle(cell);
    const available =
      cell.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    expect(picker(el).getBoundingClientRect().width).toBeCloseTo(available, 0);
  });
});

describe("the way to Find a customer", () => {
  it.each(["en-GB", "ca-ES-valencia"])("is a field that is one link, in %s", async (locale) => {
    const words = t("booking.find_customer", locale);
    setLocale(locale);
    onTestFinished(() => setLocale("en-GB"));
    startAt("/bookings");
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
      api: stubApi(),
    });
    const open = vi.fn();
    onTestFinished(captureAppLinks(el, () => true, open));
    const link = page.getByRole("link", { name: words, exact: true });
    const field = link.element().querySelector("wt-input")!;
    expect(field.shadowRoot!.querySelector("input")).toMatchObject({
      type: "search",
      placeholder: words,
    });
    expect(field.shadowRoot!.querySelector("wt-icon")!.name).toBe("menu-search");
    expect(getComputedStyle(link.element()).textDecorationLine).toBe("none");
    await userEvent.click(link);
    expect(open).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ pathname: "/find" }));
    (link.element() as HTMLElement).focus();
    await userEvent.tab();
    expect(link.element().matches(":focus-within")).toBe(false);
  });

  it.each([
    [390, "under"],
    [1280, "beside"],
  ] as const)("stands at %i px %s the date", async (width, where) => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(width, 844);
    const api = stubApi();
    const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    const box = (selector: string) =>
      el.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
    const [date, field] = [box(".picker"), box(".find-customer")];
    const whole = el.getBoundingClientRect();
    expect(field.right).toBeCloseTo(whole.right, 0);
    expect(field.height).toBeGreaterThanOrEqual(44);
    if (where === "beside") {
      expect(field.bottom).toBeCloseTo(date.bottom, 0);
      expect(field.left).toBeGreaterThan(date.right);
    } else {
      expect(field.top).toBeGreaterThan(date.bottom);
      expect(field.left).toBeCloseTo(whole.left, 0);
    }
  });
});

describe("Bookings by table", () => {
  const guest = booking({
    departmentId: "main",
    arrivesAt: "2026-08-20T20:00:00Z",
    untilAt: "2026-08-20T21:30:00Z",
    diary: { department: "Main", period: "Dinner", timeZone: "UTC" },
  });
  const bench = { ids: ["b"], name: "Bench", seats: 4 };
  const windowTable = { ids: ["a"], name: "Window", seats: 2 };
  const day = {
    timeZone: "UTC",
    bookings: [guest],
    rooms: [
      {
        id: "main",
        name: "Main",
        periods: [
          {
            name: "Lunch",
            zones: [{ id: "z", name: "Garden", tables: [bench] }],
            startsAt: "2026-08-20T12:00:00Z",
            endsAt: "2026-08-20T14:00:00Z",
          },
          {
            name: "Dinner",
            zones: [{ id: "z", name: "Garden", tables: [windowTable] }],
            startsAt: "2026-08-20T19:00:00Z",
            endsAt: "2026-08-20T23:00:00Z",
          },
        ],
        zones: [{ id: "z", name: "Garden", tables: [bench, windowTable] }],
      },
    ],
  };
  async function show(address: string, data = day) {
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-08-20T19:00:00Z"));
    onTestFinished(() => {
      now.mockRestore();
    });
    setLocale("en-GB");
    startAt(address);
    const liveData = new LiveData();
    const api = Object.assign(stubApi({ tablesDay: async () => ({ ...data }) }), { liveData });
    const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
    host.style.inlineSize = "1000px";
    const root = el.shadowRoot!;
    const timeline = () => root.querySelector("wt-booking-timeline")?.shadowRoot;
    return { el, now, root, host, timeline, liveData };
  }

  it.each(["dining_tables.today", "floor_zones.today"])("refreshes on %s", async (type) => {
    const data = structuredClone(day);
    const { timeline, liveData } = await show("/bookings/view/tables", data);
    await expect.poll(() => timeline()?.textContent).toContain("Window");
    data.rooms = structuredClone(day.rooms);
    data.rooms[0]!.periods[1]!.zones[0]!.tables = [bench];
    liveData.invalidate([{ type }]);
    await expect.poll(() => timeline()?.textContent).toContain("Bench");
  });

  it("keeps the open service when bookings refresh after closing", async () => {
    const data = structuredClone(day);
    const periods = data.rooms[0]!.periods;
    periods.push({
      ...periods[1]!,
      name: "Late",
      startsAt: "2026-08-20T23:00:00Z",
      endsAt: "2026-08-21T02:00:00Z",
    });
    const { timeline, liveData, now } = await show("/bookings/view/tables", data);
    await expect.poll(() => timeline()?.textContent).toContain("Morgan");
    now.mockReturnValue(Date.parse("2026-08-20T23:01:00Z"));
    data.bookings = [{ ...guest, contactName: "Rosa" }];
    liveData.invalidate([{ type: "bookings" }]);
    await expect.poll(() => timeline()?.textContent).toContain("Rosa");
  });

  it("shows a single service as text and skips a counter without tables or guests", async () => {
    const data = structuredClone(day);
    const room = data.rooms[0]!;
    room.periods.shift();
    data.rooms.push({
      ...room,
      id: "counter",
      name: "Counter",
      zones: [],
      periods: [{ ...room.periods[0]!, zones: [] }],
    });
    const { timeline } = await show("/bookings/view/tables", data);
    await expect.poll(() => timeline()?.textContent).toContain("Morgan");
    expect(timeline()!.textContent).toContain("Dinner");
    expect(timeline()!.querySelector("wt-segmented-control,wt-combobox")).toBeNull();
    expect(timeline()!.textContent).not.toContain("Counter");
  });

  it("orders the service buttons by opening time even when Dinner comes first in the reply", async () => {
    const data = structuredClone(day);
    data.rooms[0]!.periods.reverse();
    const { timeline } = await show("/bookings/view/tables", data);
    await expect.poll(() => timeline()?.textContent).toContain("Morgan");
    const picker = timeline()!.querySelector("wt-segmented-control")!;
    expect(picker.options.map((o) => o.label)).toEqual(["Lunch", "Dinner"]);
  });

  it.each(["1 booking has no table", "2 bookings have no table"])(
    "names the other service when %s",
    async (message) => {
      const unassigned = { ...guest, tables: [] };
      const { timeline } = await show("/bookings/view/tables", {
        ...day,
        bookings: [
          unassigned,
          ...(message.startsWith("2") ? [{ ...unassigned, id: "second" }] : []),
          { ...unassigned, id: "gone", status: "cancelled" },
          { ...guest, id: "placed", tables: [{ id: "a", name: "Window" }] },
        ],
      });
      await expect.poll(() => timeline()?.textContent).toContain("Morgan");
      expect(timeline()!.textContent).not.toContain(message);
      timeline()!
        .querySelector("wt-segmented-control")!
        .shadowRoot!.querySelector("button")!
        .click();
      await expect.poll(() => timeline()?.textContent).toContain("Bench");
      expect(timeline()!.textContent).toContain("Dinner · " + message);
    },
  );

  it("counts a waiting booking whose only table was removed in the other service's line", async () => {
    const removed = { ...guest, tables: [{ id: null, name: "Old" }] };
    const { timeline } = await show("/bookings/view/tables", { ...day, bookings: [removed] });
    await expect.poll(() => timeline()?.querySelector("wt-segmented-control")).toBeTruthy();
    timeline()!.querySelector("wt-segmented-control")!.shadowRoot!.querySelector("button")!.click();
    await expect.poll(() => timeline()?.textContent).toContain("1 booking has no table");
  });

  it("lists services by time in the open dropdown and distinguishes repeated names", async () => {
    const data = structuredClone(day);
    const room = data.rooms[0]!;
    room.periods = [12, 14, 16, 18, 20].map((hour) => ({
      ...room.periods[0]!,
      name: hour === 20 ? "Dinner" : "Lunch",
      startsAt: "2026-08-20T" + hour + ":00:00Z",
      endsAt: "2026-08-20T" + (hour + 2) + ":00:00Z",
    }));
    const { timeline } = await show("/bookings/view/tables", data);
    await expect.poll(() => timeline()?.textContent).toContain("Bench");
    const picker = timeline()!.querySelector("wt-combobox")!;
    const labels = ["Lunch · 12:00", "Lunch · 14:00", "Lunch · 16:00", "Lunch · 18:00", "Dinner"];
    expect(picker.options.map((o) => o.label)).toEqual(labels);
    const root = picker.shadowRoot!;
    root.querySelector<HTMLButtonElement>('[role="combobox"]')!.click();
    await picker.updateComplete;
    expect(
      Array.from(root.querySelectorAll('[role="option"]'), (row) => row.textContent.trim()),
    ).toEqual(labels);
  });

  it("shows loading shapes and the wait notice when switching from List to a slow Tables read", async () => {
    const { root, el, timeline } = await show("/bookings");
    await expect.poll(() => root.querySelector("wt-data-table")).toBeTruthy();
    let finish!: () => void;
    el.api.tablesDay = () =>
      new Promise((resolve) => {
        finish = () => resolve(day);
      });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      root
        .querySelector("wt-segmented-control")!
        .shadowRoot!.querySelector<HTMLButtonElement>('button[value="tables"]')!
        .click();
      await vi.advanceTimersByTimeAsync(5000);
      expect.soft(root.querySelector(".list wt-placeholder")).toBeTruthy();
      expect(root.textContent).toContain("Still waiting for the box");
    } finally {
      vi.useRealTimers();
      finish();
    }
    await expect.poll(() => timeline()?.textContent).toContain("Morgan");
    expect(root.querySelector(".list wt-placeholder")).toBeNull();
  });

  it("squares the cut edge and keeps empty tables compact", async () => {
    const { timeline } = await show("/bookings/view/tables", {
      ...day,
      bookings: [{ ...guest, untilAt: "2026-08-20T23:30:00Z" }],
    });
    await expect.poll(() => timeline()?.textContent).toContain("Morgan");
    const style = getComputedStyle(timeline()!.querySelector('button[slot="opener"]')!);
    expect.soft(style.borderTopLeftRadius).toBe("8px");
    expect.soft(style.borderTopRightRadius).toBe("0px");
    expect(timeline()!.querySelectorAll(".track")[1]!.clientHeight).toBe(42);
  });

  it("spans both tables when an earlier clash made the first row taller", async () => {
    const data = structuredClone(day);
    data.rooms[0]!.periods[1]!.zones[0]!.tables.push(bench);
    const earlier = { ...guest, tables: [{ id: "a", name: "Window" }] };
    data.bookings = [
      earlier,
      { ...earlier, id: "second" },
      {
        ...guest,
        id: "joined",
        contactName: "Robin",
        arrivesAt: "2026-08-20T21:30:00Z",
        untilAt: "2026-08-20T22:30:00Z",
        tables: [...earlier.tables, { id: "b", name: "Bench" }],
      },
    ];
    const { timeline } = await show("/bookings/view/tables", data);
    await expect.poll(() => timeline()?.textContent).toContain("Robin");
    const block = timeline()!.querySelector('button[aria-label^="Robin"]')!;
    const bottom = timeline()!.querySelectorAll(".track")[1]!.getBoundingClientRect().bottom;
    expect(block.getBoundingClientRect().bottom).toBeGreaterThan(bottom - 6);
    expect(block.querySelector("strong")!.getBoundingClientRect().top).toBeLessThan(
      block.getBoundingClientRect().top + 12,
    );
  });

  it("keeps the table and hour in view across a long service in a full room", async () => {
    const data = structuredClone(day);
    const dinner = data.rooms[0]!.periods[1]!;
    dinner.startsAt = "2026-08-20T11:00:00Z";
    dinner.zones[0]!.tables = Array.from({ length: 40 }, (_, i) => ({
      ids: [String(i)],
      name: "Table " + i,
      seats: 4,
    }));
    const { timeline, root } = await show("/bookings/view/tables", data);
    await expect.poll(() => timeline()?.textContent).toContain("Table 39");
    const grid = timeline()!.querySelector<HTMLElement>(".scroll")!;
    const hour = grid.querySelector(".axis")!;
    const table = grid.querySelectorAll(".name")[20]!;
    const { top } = hour.getBoundingClientRect();
    const { left } = table.getBoundingClientRect();
    grid.querySelector<HTMLButtonElement>('button[slot="opener"]')!.focus();
    await userEvent.tab({ shift: true });
    expect.soft(grid.matches(":focus-visible")).toBe(true);
    expect.soft(parseFloat(getComputedStyle(grid).outlineOffset)).toBeLessThan(0);
    grid.scrollTo(500, 600);
    for (const cell of [table, hour.previousElementSibling!]) {
      expect.soft(parseFloat(getComputedStyle(cell).borderInlineEndWidth)).toBeGreaterThan(0);
    }
    expect.soft(grid.scrollTop).toBeGreaterThan(0);
    expect.soft(grid.scrollLeft).toBeGreaterThan(0);
    expect.soft(hour.getBoundingClientRect().top).toBe(top);
    expect.soft(table.getBoundingClientRect().left).toBe(left);
    const gap =
      root.querySelector("wt-segmented-control")!.getBoundingClientRect().left -
      root.querySelector(".picker")!.getBoundingClientRect().right;
    expect(gap).toBeCloseTo(12, 0);
  });

  it("keeps a short stay's guest count on a separate line below a long name", async () => {
    const { timeline } = await show("/bookings/view/tables", {
      ...day,
      bookings: [
        { ...guest, contactName: "Alexandra Montgomery", arrivesAt: "2026-08-20T21:00:00Z" },
      ],
    });
    await expect.poll(() => timeline()?.textContent).toContain("Alexandra");
    const block = timeline()!.querySelector<HTMLButtonElement>('button[slot="opener"]')!;
    expect(block.innerText.split("\n").map((line) => line.trim())).toContain("4 guests");
    expect(block.scrollHeight).toBeLessThanOrEqual(block.clientHeight);
  });

  it.each([
    ["booking.complete", "seated"],
    ["booking.no_show", "booked"],
    ["booking.cancel_booking", "booked"],
  ] as const)("returns focus to the heading when %s removes the block", async (label, state) => {
    const data = { ...day, bookings: [booking({ ...guest, status: state })] };
    const { root, timeline } = await show("/bookings/view/tables", data);
    await expect.poll(() => timeline()?.textContent).toContain("Morgan");
    await userEvent.click(timeline()!.querySelector('button[slot="opener"]')!);
    data.bookings = [];
    await page.getByRole("button", { name: t(label), exact: true }).click();
    await expect.poll(() => timeline()?.querySelector("wt-row-actions")).toBeNull();
    await expect.poll(() => root.activeElement?.localName).toBe("h1");
  });

  it("keeps the open menu on Morgan when an earlier booking arrives", async () => {
    const data = { ...day, bookings: [guest] };
    const { timeline, liveData } = await show("/bookings/view/tables", data);
    await expect.poll(() => timeline()?.textContent).toContain("Morgan");
    const menu = timeline()!.querySelector("wt-row-actions")!;
    menu.querySelector<HTMLButtonElement>("button")!.click();
    await expect.poll(() => menu.shadowRoot!.querySelector(":popover-open")).toBeTruthy();
    data.bookings = [
      {
        ...guest,
        id: "earlier",
        contactName: "Rosa",
        arrivesAt: "2026-08-20T19:00:00Z",
        untilAt: guest.arrivesAt,
      },
      guest,
    ];
    liveData.invalidate([{ type: "bookings", id: "earlier" }]);
    await expect.poll(() => timeline()?.textContent).toContain("Rosa");
    expect(menu.querySelector('[data-test="record-payment-bk-1"]')).toBeTruthy();
    expect(menu.shadowRoot!.querySelector(":popover-open")).toBeTruthy();
  });

  it("removes Seat from a block when the business day ends", async () => {
    const seatDay = { startAt: "2026-08-20T04:00:00Z", endAt: "2026-08-21T04:00:00Z" };
    const { el, now, timeline } = await show("/bookings/view/tables", {
      ...day,
      bookings: [{ ...guest, seatDay }],
    });
    const seat = () => timeline()?.querySelector("[data-test=seat-bk-1]");
    await expect.poll(seat).toBeTruthy();
    now.mockReturnValue(Date.parse(seatDay.endAt));
    el.requestUpdate();
    await flush(el);
    expect(seat()).toBeNull();
  });

  it("keeps a clash visible under the guest names on separate lanes", async () => {
    const tables = [
      { id: "a", name: "Window" },
      { id: "b", name: "Outside terrace by the garden" },
    ];
    const { timeline } = await show("/bookings/view/tables", {
      ...day,
      bookings: [
        { ...guest, tables },
        { ...guest, id: "other", contactName: "Rosa Bravo", tables },
      ],
    });
    await expect.poll(() => timeline()?.querySelectorAll('button[slot="opener"]').length).toBe(4);
    const [saved, windowTrack] = timeline()!.querySelectorAll(".track");
    const outside = saved!.querySelectorAll<HTMLButtonElement>('button[slot="opener"]');
    expect(outside).toHaveLength(2);
    for (const block of outside)
      expect(block.textContent).toContain("Outside terrace by the garden is booked twice");
    const [first, second] =
      windowTrack!.querySelectorAll<HTMLButtonElement>('button[slot="opener"]');
    expect(first!.getBoundingClientRect().bottom).toBeLessThan(second!.getBoundingClientRect().top);
    for (const block of [first!, second!]) {
      expect(block.textContent).toContain("Window is booked twice");
      expect(block.scrollWidth).toBeLessThanOrEqual(block.clientWidth);
      expect(block.scrollHeight).toBeLessThanOrEqual(block.clientHeight);
    }
  });

  it("shows a guest's request at its table, named as one, with nothing to press", async () => {
    const request = { ...guest, status: "requested" as const };
    const { timeline } = await show("/bookings/view/tables", {
      ...day,
      bookings: [
        { ...request, tables: [{ id: "a", name: "Window" }] },
        { ...request, id: "removed", tables: [{ id: null, name: "Old" }] },
      ],
    });
    await expect.poll(() => timeline()?.querySelectorAll(".block")).toHaveLength(2);
    const [waiting, placed] = timeline()!.querySelectorAll<HTMLElement>(".block");
    expect(waiting!.closest(".row")!.textContent).toContain("No table");
    expect(placed!.closest(".row")!.textContent).toContain("Window");
    expect(placed!.innerText).toContain("Morgan");
    expect(placed!.innerText).toContain("Requested · 4 guests");
    expect(placed!.innerText).not.toContain("4 guests ·");
    expect(placed!.querySelector("[aria-label]")!.ariaLabel).toContain("Requested");
    expect(timeline()!.querySelector(".block :is(button, wt-row-actions)")).toBeNull();
    timeline()!.querySelector("wt-segmented-control")!.shadowRoot!.querySelector("button")!.click();
    await expect.poll(() => timeline()?.textContent).toContain("Dinner · 1 booking has no table");
  });

  it("puts Requested before the clash on a request, and a seated booking's status last", async () => {
    const tables = [{ id: "a", name: "Window" }];
    const { timeline } = await show("/bookings/view/tables", {
      ...day,
      bookings: [
        { ...guest, tables, status: "requested" },
        { ...guest, id: "seated", tables, status: "seated" },
      ],
    });
    await expect.poll(() => timeline()?.querySelectorAll(".block")).toHaveLength(2);
    const text = [...timeline()!.querySelectorAll<HTMLElement>(".block")].map((b) => b.innerText);
    expect(text.join("\n")).toContain("Requested · Window is booked twice · 4 guests");
    expect(text.join("\n")).toContain("Window is booked twice · 4 guests · Seated");
  });

  it("draws a request on two joined tables over the half-hour lines", async () => {
    const tables = [
      { id: "a", name: "Window" },
      { id: "b", name: "Bench" },
    ];
    const zones = [{ id: "z", name: "Garden", tables: [windowTable, bench] }];
    const [main] = day.rooms;
    const { timeline } = await show("/bookings/view/tables", {
      ...day,
      bookings: [{ ...guest, tables, status: "requested" }],
      rooms: [{ ...main!, periods: main!.periods.map((p) => ({ ...p, zones })) }],
    });
    await expect.poll(() => timeline()?.querySelector(".block")).toBeTruthy();
    const block = timeline()!.querySelector(".block")!;
    const { left, top, width, height } = block.getBoundingClientRect();
    const hit = timeline()!.elementFromPoint(left + width / 2, top + (height * 3) / 4);
    expect(hit?.closest(".block")).toBe(block);
  });

  it("lists a guest's request that no service holds below the tables", async () => {
    const outside = { arrivesAt: "2026-08-20T16:00:00Z", untilAt: "2026-08-20T17:00:00Z" };
    const { root } = await show("/bookings/view/tables", {
      ...day,
      bookings: [guest, { ...guest, ...outside, id: "asks", status: "requested" }],
    });
    await expect
      .poll(() => root.querySelector("wt-data-table")?.shadowRoot!.textContent)
      .toContain("Requested");
  });

  it("keeps a room without tables for a guest's request", async () => {
    const [main] = day.rooms;
    const { timeline } = await show("/bookings/view/tables", {
      ...day,
      bookings: [{ ...guest, status: "requested" }],
      rooms: [{ ...main!, periods: main!.periods.map((p) => ({ ...p, zones: [] })) }],
    });
    await expect.poll(() => timeline()?.textContent).toContain("Morgan");
  });

  it("keeps the menu on the same table when an unassigned party adds a row", async () => {
    const data = { ...day, bookings: [{ ...guest, tables: [{ id: "a", name: "Window" }] }] };
    const { timeline, liveData } = await show("/bookings/view/tables", data);
    await expect.poll(() => timeline()?.textContent).toContain("Morgan");
    const menu = timeline()!.querySelector("wt-row-actions")!;
    menu.querySelector<HTMLButtonElement>("button")!.click();
    await expect.poll(() => menu.shadowRoot!.querySelector(":popover-open")).toBeTruthy();
    data.bookings = [...data.bookings, { ...guest, id: "new", contactName: "Rosa", tables: [] }];
    liveData.invalidate([{ type: "bookings", id: "new" }]);
    await expect.poll(() => timeline()?.textContent).toContain("Rosa");
    expect(menu.isConnected).toBe(true);
    expect(menu.shadowRoot!.querySelector(":popover-open")).toBeTruthy();
  });

  it("shows active parties outside every service below the grid", async () => {
    const early = {
      ...guest,
      id: "early",
      contactName: "Jo",
      arrivesAt: "2026-08-20T15:00:00Z",
      untilAt: "2026-08-20T16:00:00Z",
      diary: { department: "Main", period: null, timeZone: "UTC" },
    };
    const { root, timeline } = await show("/bookings/view/tables", {
      ...day,
      bookings: [guest, early, { ...early, id: "gone", contactName: "Alex", status: "cancelled" }],
    });
    await expect.poll(() => timeline()?.textContent).toContain("Morgan");
    expect(root.querySelector("h2")?.textContent).toContain("Other times");
    const list = root.querySelector("wt-data-table")!.shadowRoot!;
    expect(list.textContent).toContain("Jo");
    expect(list.textContent).not.toContain("Alex");
    expect(list.textContent).not.toContain("Morgan");
  });

  it("names the department when only its bookings fall outside service hours", async () => {
    const { root } = await show("/bookings/view/tables", {
      ...day,
      rooms: [...day.rooms, { ...day.rooms[0]!, id: "bar", name: "Bar" }],
      bookings: [
        guest,
        {
          ...guest,
          id: "early",
          departmentId: "bar",
          arrivesAt: "2026-08-20T15:00:00Z",
          untilAt: "2026-08-20T16:00:00Z",
          diary: { department: "Bar", period: null, timeZone: "UTC" },
        },
      ],
    });
    await expect.poll(() => root.querySelector("h2")?.textContent).toContain("Other times");
    expect(root.querySelector("h2")?.textContent).toContain("Bar · Other times");
  });

  it("keeps the bookings list available on days without service hours", async () => {
    const { root } = await show("/bookings/view/tables", {
      ...day,
      rooms: day.rooms.map((room) => ({ ...room, periods: [] })),
    });
    await expect
      .poll(() => root.querySelector("wt-data-table")?.shadowRoot?.textContent)
      .toContain("Morgan");
    expect(root.querySelector("wt-segmented-control")!.value).toBe("list");
    const control = root.querySelector("wt-segmented-control")!.shadowRoot!;
    control.querySelector<HTMLButtonElement>('button[value="tables"]')!.click();
    await expect
      .poll(() => control.querySelector('[aria-checked="true"]')?.textContent?.trim())
      .toBe("List");
  });

  it("restores Tables, opens the guest menu by keyboard and keeps the list on a phone", async () => {
    const { root, host, timeline } = await show("/bookings/view/tables");
    await expect.poll(() => timeline()?.textContent).toContain("Window");
    const block = timeline()!.querySelector<HTMLButtonElement>('button[slot="opener"]')!;
    const label = block.getAttribute("aria-label")!;
    for (const word of ["Morgan", "4 guests", "No table", "20:00", "21:30", "Booked"])
      expect(label).toContain(word);
    expect
      .soft(timeline()!.querySelector('[role="region"]')?.getAttribute("aria-label"))
      .toBe("Bookings by table");
    expect.soft(block.getAttribute("aria-haspopup")).toBe("menu");
    expect.soft(block.getAttribute("aria-expanded")).toBe("false");
    block.focus();
    await userEvent.keyboard("{Enter}");
    const menu = block.closest("wt-row-actions")!;
    await expect.poll(() => menu.shadowRoot!.querySelector(":popover-open")).toBeTruthy();
    expect(menu.querySelector('[data-test="record-payment-bk-1"]')).toBeTruthy();
    expect.soft(block.getAttribute("aria-expanded")).toBe("true");
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => block.getAttribute("aria-expanded"), { timeout: 500 }).toBe("false");
    host.style.inlineSize = "390px";
    await expect.poll(() => root.querySelector("wt-data-table")).toBeTruthy();
    expect(root.querySelector("wt-segmented-control")).toBeNull();
    expect(timeline()).toBeUndefined();
  });

  it("keeps the view in the address and shows free tables for a period with no guests", async () => {
    const { root, timeline } = await show("/bookings");
    const choice = (value: string) =>
      root
        .querySelector("wt-segmented-control")
        ?.shadowRoot?.querySelector<HTMLButtonElement>(`button[value="${value}"]`);
    await expect.poll(() => choice("tables")).toBeTruthy();
    choice("tables")!.click();
    await expect.poll(() => timeline()?.textContent).toContain("Morgan");
    expect(location.pathname).toBe("/bookings/view/tables");
    timeline()!
      .querySelector("wt-segmented-control")!
      .shadowRoot!.querySelector<HTMLButtonElement>("button")!
      .click();
    await expect.poll(() => timeline()?.textContent).toContain("12:30");
    expect(timeline()!.textContent).toContain("Garden");
    expect(timeline()!.textContent).toContain("Bench");
    expect(timeline()!.textContent).not.toContain("Window");
    expect(timeline()!.textContent).not.toContain("Morgan");
    expect(timeline()!.textContent).not.toContain("No table");
    choice("list")!.click();
    await expect.poll(() => location.pathname).toBe("/bookings");
    expect(root.querySelector("wt-data-table")).toBeTruthy();
    choice("tables")!.click();
    await expect.poll(() => timeline()?.querySelector(".track")).toBeTruthy();
    expect(timeline()!.textContent).toContain("Bench");
  });
});

it("refreshes connected cards for a booking but not a timer or printer change", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const liveData = new LiveData();
  const listRequests = vi.fn().mockResolvedValue([]);
  const api = Object.assign(stubApi({ listRequests }), { liveData });
  const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", { api });
  await flush(el);
  liveData.setConnected(true);
  await vi.advanceTimersByTimeAsync(60_000);
  liveData.invalidate([{ type: "print_jobs" }]);
  await liveData.settled(["bookings:requests"]);
  expect(listRequests).toHaveBeenCalledTimes(1);
  liveData.invalidate([{ type: "bookings" }]);
  await expect.poll(() => listRequests.mock.calls.length).toBe(2);
});
