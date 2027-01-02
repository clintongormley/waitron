import { setLocale } from "@waitron/dashboard-kit";
import { allergenName } from "@waitron/shared";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { Booking, BookingApi, DashboardTable } from "./client.js";
import type { BookingsScreen } from "./bookings-screen.js";
import "./bookings-screen.js";
import { BOOKINGS_STRINGS } from "./strings.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

const NOW = Date.now();
const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const diary = { department: "Restaurant", period: "Dinner", timeZone: "UTC" };

function booking(over: Partial<Booking> = {}): Booking {
  return {
    id: "bk-1",
    departmentId: "d-1",
    bookingDate: "2026-08-20",
    bookingTime: "20:30",
    arrivesAt: "2026-08-20T20:30:00Z",
    untilAt: "2026-08-20T22:30:00Z",
    partySize: 4,
    contactName: "Morgan",
    contactPhone: null,
    notes: null,
    tables: [{ id: "t-4", name: "Table 4" }],
    tabId: null,
    status: "booked",
    payments: [],
    diary,
    ...over,
  };
}
const sitting = (over: Partial<Booking>, time: string, department = "Restaurant") =>
  booking({ ...over, diary: { ...diary, department, sitting: time } });

beforeEach(() => {
  setLocale("en-GB");
  history.replaceState(null, "", "/bookings");
});
afterEach(cleanupWidgets);

const words = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();

async function list(bookings: Booking[], width = 1280, venueTables: DashboardTable[] = []) {
  const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
    api: {
      listRequests: async () => [],
      listPauses: async () => [],
      listTables: async () => venueTables,
      listBookings: async () => bookings,
    } as unknown as BookingApi,
  });
  host.style.inlineSize = `${width}px`;
  const part = width === 390 ? "phone-row" : "row-name";
  const tables = () =>
    [...el.shadowRoot!.querySelectorAll("wt-data-table")].map((table) => table.shadowRoot!);
  await expect
    .poll(() => tables()[0]?.querySelector(`[part="${part}"], [data-test="${part}"]`))
    .toBeTruthy();
  const row = (id: string) =>
    tables()
      .map((table) => table.querySelector(`[data-row-key="${id}"]`))
      .find(Boolean)!;
  return {
    el,
    row,
    headings: () => [...el.shadowRoot!.querySelectorAll(".list h2")].map(words),
    columns: () =>
      tables().map((table) => [...table.querySelectorAll("thead th")].map(words).slice(0, -1)),
  };
}

async function timeline(bookings: Booking[]) {
  history.replaceState(null, "", "/bookings/view/tables");
  const tables = [{ ids: ["t-4"], name: "Table 4", seats: 4 }];
  const zones = [{ id: "z", name: "Garden", tables }];
  const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
    api: {
      listRequests: async () => [],
      listPauses: async () => [],
      listTables: async () => [],
      listBookings: async () => bookings,
      tablesDay: async () => ({
        timeZone: "UTC",
        bookings,
        rooms: [
          {
            id: "d-1",
            name: "Restaurant",
            zones,
            periods: [
              {
                name: "Dinner",
                zones,
                startsAt: "2026-08-20T19:00:00Z",
                endsAt: "2026-08-20T23:30:00Z",
              },
            ],
          },
        ],
      }),
    } as unknown as BookingApi,
  });
  host.style.inlineSize = "1280px";
  const block = () =>
    el
      .shadowRoot!.querySelector("wt-booking-timeline")
      ?.shadowRoot?.querySelector<HTMLButtonElement>('button[slot="opener"]');
  await expect.poll(block).toBeTruthy();
  return { block: () => block()! };
}

it("says who booked each party, Staff when the box does not say", async () => {
  const { row, columns } = await list([
    booking({ id: "online", source: "online" }),
    booking({ id: "staff", source: "staff" }),
    booking({ id: "unsaid" }),
  ]);
  expect(columns()).toEqual([["Time", "Name", "Guests", "Table", "Booked by", "Status"]]);
  expect(
    ["online", "staff", "unsaid"].map((id) =>
      words(row(id).querySelector("[data-test=row-source]")!),
    ),
  ).toEqual(["Online", "Staff", "Staff"]);
});

it("says who booked after the tables on a phone, also without a table", async () => {
  const { row } = await list(
    [booking({ source: "online" }), booking({ id: "none", tables: [] })],
    390,
  );
  const detail = (id: string) => words(row(id).querySelector('[part="phone-row-detail"]')!);
  expect(detail("bk-1")).toBe("4 guests · Table 4 · Online");
  expect(detail("none")).toBe("4 guests · Staff");
});

it("puts a dot on each side of No table on a phone", async () => {
  const venueTables = [{ id: "t-4", label: "Table 4" }] as DashboardTable[];
  const { row } = await list([booking({ tables: [] })], 390, venueTables);
  await expect
    .poll(() => words(row("bk-1").querySelector('[part="phone-row-detail"]')!))
    .toBe("4 guests · No table · Staff");
});

it.each([1280, 390])("names the allergies of a guest who has some at %i px", async (width) => {
  const { row } = await list(
    [
      booking({ id: "two", allergens: ["nuts", "fish"] }),
      booking({ id: "none", allergens: [] }),
      booking({ id: "unasked", allergens: null }),
    ],
    width,
  );
  const line = row("two").querySelector('[part="booking-allergies"]')!;
  expect(words(line)).toBe("Allergic to: Nuts, Fish");
  const name = row("two").querySelector('[data-test="row-name"], [part="phone-row-title"]')!;
  expect(line.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    name.getBoundingClientRect().bottom - 1,
  );
  expect(words(row("none"))).not.toContain("Allergic");
  expect(words(row("unasked"))).not.toContain("Allergic");
});

it("uses the staff's own words for allergens in Spanish", async () => {
  setLocale("es");
  const { row } = await list([booking({ allergens: ["nuts"] })]);
  expect(words(row("bk-1").querySelector('[part="booking-allergies"]')!)).toBe(
    BOOKINGS_STRINGS.es["booking.allergic_to"].replace("{allergens}", allergenName("nuts", "es")),
  );
});

it.each([1280, 390])("marks only a booked party past its hold as Late at %i px", async (width) => {
  const { row } = await list(
    [
      booking({ id: "late", lateAt: at(-1) }),
      booking({ id: "coming", lateAt: at(30) }),
      booking({ id: "seated", status: "seated", lateAt: at(-1) }),
      booking({ id: "unsaid", lateAt: null }),
    ],
    width,
  );
  const mark = (id: string) => row(id).querySelector('[part="booking-late"]');
  expect(words(mark("late")!)).toBe("Late");
  expect(words(mark("late")!.parentElement!)).toMatch(/Morgan Late/);
  expect([mark("coming"), mark("seated"), mark("unsaid")]).toEqual([null, null, null]);
});

it("keeps the Spanish words for Late on one line in a narrow name column", async () => {
  setLocale("es");
  const { row } = await list([booking({ contactName: "Lucia Ferrer", lateAt: at(-1) })], 918);
  const late = row("bk-1").querySelector('[part="booking-late"]')!;
  expect(words(late)).toBe(BOOKINGS_STRINGS.es["booking.late"]);
  expect(late.getClientRects()).toHaveLength(1);
});

it("turns Late by itself in an open list", async () => {
  const { row } = await list([booking({ lateAt: new Date(Date.now() + 700).toISOString() })]);
  expect(words(row("bk-1"))).not.toContain("Late");
  await expect.poll(() => words(row("bk-1")), { timeout: 3_000 }).toContain("Late");
});

it("turns Late by itself in an open timeline, in the block and its spoken label", async () => {
  const { block } = await timeline([booking({ lateAt: new Date(Date.now() + 700).toISOString() })]);
  expect(words(block())).not.toContain("Late");
  await expect.poll(() => words(block()), { timeout: 3_000 }).toContain("Morgan Late");
  expect(block().ariaLabel).toBe("Morgan, Late, 4 guests, Table 4, 20:30–22:30, Booked");
});

it("shows allergies inside the block, whole, and in its spoken label", async () => {
  const { block } = await timeline([booking({ allergens: ["nuts"], lateAt: at(-1) })]);
  const line = block().querySelector<HTMLElement>(".allergies")!;
  expect(words(line)).toBe("Allergic to: Nuts");
  expect(block().scrollHeight).toBeLessThanOrEqual(block().clientHeight);
  expect(line.getBoundingClientRect().right).toBeLessThanOrEqual(
    block().getBoundingClientRect().right,
  );
  expect(block().ariaLabel).toBe(
    "Morgan, Late, Allergic to: Nuts, 4 guests, Table 4, 20:30–22:30, Booked",
  );
});

it("shows no end time for a booking kept until the end of the service", async () => {
  const party = booking({ openEnded: true });
  const wide = await list([party, booking({ id: "ends" })]);
  expect(words(wide.row("bk-1").querySelector("[data-test=row-time]")!)).toBe("20:30");
  expect(words(wide.row("ends").querySelector("[data-test=row-time]")!)).toBe("20:30–22:30");
  cleanupWidgets();
  const phone = await list([party], 390);
  expect(words(phone.row("bk-1").querySelector('[part="phone-row-title"]')!)).toBe("20:30 Morgan");
  cleanupWidgets();
  const { block } = await timeline([party]);
  expect(block().ariaLabel).toBe("Morgan, 4 guests, Table 4, 20:30, Booked");
});

it("groups by sitting without the Time column, and by period where none is painted", async () => {
  const { headings, columns, row } = await list([
    booking({
      id: "lunch",
      bookingTime: "13:15",
      diary: { ...diary, period: "Lunch", sitting: null },
    }),
    sitting({ id: "first" }, "20:30"),
    sitting({ id: "between", bookingTime: "21:15", partySize: 2 }, "20:30"),
    sitting({ id: "gone", bookingTime: "21:20", status: "cancelled" }, "20:30"),
    sitting({ id: "last", bookingTime: "22:30" }, "22:30"),
  ]);
  expect(headings()).toEqual([
    "Lunch 1 booking, 4 guests",
    "20:30 2 bookings, 6 guests",
    "22:30 1 booking, 4 guests",
  ]);
  const rest = ["Name", "Guests", "Table", "Booked by", "Status"];
  expect(columns()).toEqual([["Time", ...rest], rest, rest]);
  expect(row("between").closest("table")).toBe(row("first").closest("table"));
});

it.each([1280, 390])(
  "says when a party in a sitting comes at another time, at %i px",
  async (width) => {
    const { row } = await list(
      [
        sitting({ id: "first" }, "20:30"),
        sitting({ id: "between", bookingTime: "21:15:00" }, "20:30"),
        sitting({ id: "seconds", bookingTime: "20:30:00" }, "20:30"),
        sitting(
          {
            id: "night",
            bookingTime: "00:15",
            bookingDate: "2026-08-21",
            businessDay: "2026-08-20",
          },
          "20:30",
        ),
      ],
      width,
    );
    const title = (id: string) =>
      row(id).querySelector(width === 390 ? '[part="phone-row-title"]' : "td")!;
    expect(["first", "between", "seconds", "night"].map((id) => words(title(id)))).toEqual([
      "Morgan",
      "21:15 Morgan",
      "Morgan",
      expect.stringMatching(/21.* 00:15 Morgan$/),
    ]);
    const [time, name] = title("between").querySelectorAll("strong");
    expect(getComputedStyle(time!).font).toBe(getComputedStyle(name!).font);
  },
);

it("keeps the same sitting of two departments apart, and a sitting outside every period in its place", async () => {
  const { headings } = await list([
    sitting({ id: "a" }, "20:30"),
    sitting({ id: "b", departmentId: "d-2" }, "20:30", "Terrace"),
    booking({ id: "other", bookingTime: "21:00", diary: { ...diary, period: null } }),
    booking({
      id: "c",
      bookingTime: "22:30",
      diary: { ...diary, period: null, sitting: "22:30" },
    }),
  ]);
  expect(headings()).toEqual([
    "Restaurant · 20:30 1 booking, 4 guests",
    "Terrace · 20:30 1 booking, 4 guests",
    "Restaurant · 22:30 1 booking, 4 guests",
    "Restaurant · Other times 1 booking, 4 guests",
  ]);
});

it("opens the request's day without duplicating it, then accepts it into the diary", async () => {
  const businessDay = "2028-08-20";
  const request = booking({
    businessDay,
    bookingDate: "2028-08-21",
    bookingTime: "00:30",
    status: "requested",
    contactPhone: "+44123456789",
    notes: "High chair",
    allergens: ["fish"],
  });
  let waiting = true;
  const { el, host } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
    api: {
      listTables: async () => [],
      listPauses: async () => [],
      listRequests: async () =>
        waiting
          ? [
              {
                id: request.id,
                departmentId: "d-1",
                businessDay,
                asks: "notice",
                createdAt: at(-3),
              },
            ]
          : [],
      listBookings: async (day: string) =>
        day === businessDay
          ? [
              waiting ? request : { ...request, status: "booked" },
              booking({ id: "other", contactName: "Sam" }),
            ]
          : [],
      answerRequest: async (row: Booking, action: string) => {
        if (row.id === request.id && action === "accept") waiting = false;
      },
    } as unknown as BookingApi,
  });
  host.style.inlineSize = "1280px";
  const root = el.shadowRoot!;
  const card = () => root.querySelector('[data-test="request-bk-1"]');
  await expect.poll(card).toBeTruthy();
  expect(words(card()!)).toContain("Table 4 is booked twice");
  expect(getComputedStyle(root.querySelector(".waiting")!).marginBottom).toBe("32px");
  const text = words(card()!);
  for (const detail of [
    "Morgan",
    "Mon 21 Aug",
    "00:30",
    "4 guests",
    "Short notice",
    "Table 4",
    "High chair",
    "Fish",
  ])
    expect(text).toContain(detail);
  expect(card()!.querySelector('a[href^="tel:"]')?.getAttribute("href")).toBe("tel:+44123456789");
  const link = card()!.querySelector<HTMLElement>('[data-test="request-day"]')!;
  expect(words(link)).toMatch(/Dinner on .*: 1 booking, 4 guests/);
  expect(words(link)).toContain("Dinner on Sun 20 Aug");
  expect(link.getAttribute("href")).toBe("/bookings/date/2028-08-20");
  link.click();
  const names = () =>
    [...root.querySelectorAll("wt-data-table")].flatMap((table) =>
      [...table.shadowRoot!.querySelectorAll('[data-test="row-name"]')].map(words),
    );
  await expect.poll(names).toEqual(["Sam"]);
  const accept = card()!.querySelector<HTMLElement>('[data-test="request-accept"]')!;
  accept.click();
  await el.updateComplete;
  expect(accept.hasAttribute("loading")).toBe(true);
  await expect.poll(names).toContain("Morgan");
  expect(card()).toBeNull();
});

async function openDecline(emailFailed?: true, keepAnother = false) {
  const request = booking({
    status: "requested",
    businessDay: "2026-08-20",
    contactPhone: "+4412345",
    email: "guest@example.org",
    emailFailed,
  });
  const other = keepAnother ? [{ ...request, id: "other", asks: "notice", createdAt: at(-3) }] : [];
  const answers: unknown[] = [];
  const { el } = await mountWidget<BookingsScreen>("dashboard-bookings-screen", {
    api: {
      listTables: async () => [],
      listPauses: async () => [],
      listRequests: async () =>
        answers.length ? other : [{ ...request, asks: "notice", createdAt: at(-3) }, ...other],
      listBookings: async () => (answers.length ? other : [request, ...other]),
      answerRequest: async (row: Booking, action: string, message?: string) => {
        answers.push([row.id, action, message]);
        if (emailFailed)
          throw Object.assign(new Error(), {
            code: "booking.already_answered",
            params: { by: { displayName: "Marta" }, answer: "accepted" },
          });
      },
    } as unknown as BookingApi,
  });
  const root = el.shadowRoot!;
  const decline = () => root.querySelector<HTMLElement>('[data-test="request-decline"]');
  await expect.poll(decline).toBeTruthy();
  decline()!.click();
  await el.updateComplete;
  const modal = root.querySelector("wt-modal")!;
  const confirm = () => modal.querySelector<HTMLElement>('[data-test="confirm-decline"]')!.click();
  return { root, modal, answers, confirm };
}

it("says no bookings without a guest total when only requests are waiting", async () => {
  const { root } = await openDecline(undefined, true);
  expect(words(root.querySelector('[data-test="request-day"]')!)).toMatch(/: no bookings$/);
});

it("sends the guest message only after confirming the decline", async () => {
  const { modal, answers, confirm, root } = await openDecline();
  expect(modal.heading).toContain("Morgan");
  expect(modal.descriptionSubtitle).toBe(true);
  const field = modal.querySelector("wt-textarea")!;
  expect(modal.innerText).toContain("guest@example.org");
  expect(field.maxlength).toBe(200);
  expect(answers).toEqual([]);
  field.value = "Try 19:00";
  await field.updateComplete;
  expect(modal.innerText).toContain("guest@example.org");
  confirm();
  await expect.poll(() => root.querySelector('[data-test="request-decline"]')).toBeNull();
  expect(answers).toEqual([["bk-1", "decline", "Try 19:00"]]);
});

it("offers a call after failed email and names the person who accepted first", async () => {
  const { modal, answers, confirm, root } = await openDecline(true);
  expect(words(modal)).toContain("Email to guest@example.org didn't arrive. Call the guest.");
  expect(modal.querySelector("wt-textarea")).toBeNull();
  expect(modal.querySelector("a")?.getAttribute("href")).toBe("tel:+4412345");
  await expect
    .poll(() => modal.querySelector("a")!.getBoundingClientRect().height)
    .toBeGreaterThanOrEqual(44);
  confirm();
  await expect
    .poll(() => root.querySelector("wt-banner")?.message)
    .toBe("Marta has already accepted Morgan’s request.");
  expect(answers).toEqual([["bk-1", "decline", undefined]]);
  expect(root.querySelector('[data-test="request-decline"]')).toBeNull();
});

it("keeps the pressed answer visible as sending while the box replies", async () => {
  const { modal, confirm, root } = await openDecline();
  const button = modal.querySelector('[data-test="confirm-decline"]')!;
  confirm();
  await Promise.resolve();
  expect(button.hasAttribute("loading")).toBe(true);
  expect(button.hasAttribute("disabled")).toBe(false);
  const accept = root.querySelector("[data-test=request-accept]")!;
  expect(accept.hasAttribute("loading")).toBe(false);
  expect(accept.hasAttribute("disabled")).toBe(true);
});

it("keeps the colleague’s answer between the heading and remaining requests", async () => {
  const { root, confirm } = await openDecline(true, true);
  const cardTop = () => root.querySelector(".waiting li")!.getBoundingClientRect().top;
  const before = cardTop();
  confirm();
  await expect
    .poll(
      () => root.querySelector(".waiting h2 ~ .list-refusal")?.querySelector("wt-banner")?.message,
    )
    .toContain("Morgan");
  expect(root.querySelectorAll(".waiting [data-test=request-accept]")).toHaveLength(1);
  expect(cardTop()).toBe(before);
});
