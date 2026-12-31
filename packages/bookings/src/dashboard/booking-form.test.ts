import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { chooseOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { codeMessage, currentLocale, setLocale } from "@waitron/dashboard-kit";
import { bookingStatusName, BOOKINGS_STRINGS } from "./strings.js";
import { BookingForm } from "./booking-form.js";
import type { Booking, BookingInput, DashboardTable } from "./client.js";

afterEach(cleanupWidgets);

const TABLES: DashboardTable[] = [
  { id: "t-1", label: "Table 1", zoneId: "z1", planTableId: null, createdAt: "2026-01-01" },
  { id: "t-2", label: "Table 2", zoneId: "z1", planTableId: null, createdAt: "2026-01-01" },
];

/** Base props: an open create form seeded to a known day, with the tables loaded for the picker. */
function baseProps(overrides: Partial<BookingForm> = {}): Partial<BookingForm> {
  return { open: true, tables: TABLES, defaultDate: "2026-08-20", ...overrides };
}

async function setInput(el: BookingForm, testId: string, value: string): Promise<void> {
  const input = el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${testId}]`)!;
  input.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await el.updateComplete;
}

async function setSelect(el: BookingForm, testId: string, value: string): Promise<void> {
  await chooseOption(el.shadowRoot!.querySelector(`[data-test=${testId}]`)!, value);
  await el.updateComplete;
}

type TableField = HTMLElement & {
  name: string;
  label: string;
  value: string;
  placeholder: string;
  search: string;
  required: boolean;
  searchPlaceholder: string;
  noResultsLabel: string;
  options: { value: string; label: string }[];
};

async function click(el: BookingForm, testId: string): Promise<void> {
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test=${testId}]`)!.click();
  await el.updateComplete;
}

function nextEvent<T>(el: BookingForm, type: string): Promise<CustomEvent<T>> {
  return new Promise((resolve) =>
    el.addEventListener(type, (e) => resolve(e as CustomEvent<T>), { once: true }),
  );
}

/** Fill the four required create fields with a valid reservation. */
async function fillValid(el: BookingForm): Promise<void> {
  await setInput(el, "booking-date", "2026-08-20");
  await setInput(el, "booking-time", "20:00");
  await setInput(el, "party-size", "4");
  await setInput(el, "contact-name", "Morgan");
}

const EDIT_BOOKING: Booking = {
  id: "bk-1",
  bookingDate: "2026-07-01",
  bookingTime: "13:30:00",
  partySize: 2,
  contactName: "Taylor",
  contactPhone: "600100200",
  notes: "Window",
  tables: [{ id: "t-2", name: "Table 2" }],
  tabId: null,
  status: "booked",
  payments: [],
};

describe("booking-form", () => {
  it("offers a deleted table only on its last day, or when it is the booking's or chosen", async () => {
    const tables = [TABLES[0]!, { ...TABLES[1]!, onlyOn: "2026-08-20" }];
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps({ tables }));
    const offered = () =>
      el
        .shadowRoot!.querySelector<TableField>("[data-test=booking-table]")!
        .options.map(({ value }) => value);
    expect(offered()).toEqual(["", "t-1", "t-2"]);
    await setInput(el, "booking-date", "2026-08-21");
    expect(offered()).toEqual(["", "t-1"]);
    await setInput(el, "booking-date", "2026-08-20");
    await setSelect(el, "booking-table", "t-2");
    await setInput(el, "booking-date", "2026-08-21");
    expect(offered()).toEqual(["", "t-1", "t-2"]);
    expect(el.shadowRoot!.querySelector<TableField>("[data-test=booking-table]")!.value).toBe(
      "t-2",
    );
    await setSelect(el, "booking-table", "t-1");
    expect(offered()).toEqual(["", "t-1"]);
    el.booking = EDIT_BOOKING;
    await el.updateComplete;
    expect(offered()).toEqual(["", "t-1", "t-2"]);
  });

  it("shows other bookings on the chosen day and table, even hours apart", async () => {
    setLocale("en");
    const listBookings = async (date: string) =>
      date === EDIT_BOOKING.bookingDate
        ? [
            EDIT_BOOKING,
            {
              ...EDIT_BOOKING,
              id: "other",
              contactName: "Ron",
              bookingTime: "21:00:00",
              partySize: 6,
            },
            { ...EDIT_BOOKING, id: "sat", contactName: "Eve", status: "seated" as const },
            { ...EDIT_BOOKING, id: "gone", contactName: "Jo", status: "cancelled" as const },
          ]
        : [];
    const { el } = await mountWidget<BookingForm>(
      "dashboard-booking-form",
      baseProps({ booking: EDIT_BOOKING, listBookings }),
    );
    const hint = () =>
      [...el.shadowRoot!.querySelectorAll("[part=also-booked]")].map((row) =>
        row.textContent?.replace(/\s+/g, " ").trim(),
      );
    await vi.waitFor(() =>
      expect(hint()).toEqual(["Also booked: 21:00 Ron, 6 guests · 13:30 Eve, 2 guests"]),
    );
    await setSelect(el, "booking-table", "t-1");
    await vi.waitFor(() => expect(hint()).toEqual([]));
    await setSelect(el, "booking-table", "t-2");
    await vi.waitFor(() =>
      expect(hint()).toEqual(["Also booked: 21:00 Ron, 6 guests · 13:30 Eve, 2 guests"]),
    );
    await setInput(el, "booking-date", "2026-07-02");
    await vi.waitFor(() => expect(hint()).toEqual([]));
  });

  it("opens Edit at the standard desktop width", async () => {
    await page.viewport(1024, 768);
    try {
      const { el } = await mountWidget<BookingForm>(
        "dashboard-booking-form",
        baseProps({ booking: EDIT_BOOKING }),
      );
      const window = el.shadowRoot!.querySelector("wt-modal")!;
      await window.updateComplete;
      const dialog = window.shadowRoot!.querySelector("dialog")!;
      expect(dialog.open).toBe(true);
      expect(dialog.getBoundingClientRect().width).toBe(672);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("heads a create with Add booking and confirms it with Save", async () => {
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
    expect([
      el.shadowRoot!.querySelector("wt-modal")!.getAttribute("heading"),
      el.shadowRoot!.querySelector("[data-test=confirm]")!.textContent!.trim(),
    ]).toEqual([BOOKINGS_STRINGS.es["booking.new"], BOOKINGS_STRINGS.es["action.save"]]);
  });

  it("seeds a create's date to defaultDate and starts otherwise blank", async () => {
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
    const date = el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
      "[data-test=booking-date]",
    )!;
    expect(date.value).toBe("2026-08-20");
    const time = el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
      "[data-test=booking-time]",
    )!;
    expect(time.value).toBe("");
  });

  it("offers a table picker with a no-table option plus every loaded table, keeping ids", async () => {
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
    const { options } = el.shadowRoot!.querySelector<TableField>("[data-test=booking-table]")!;
    expect(options.map((o) => o.value)).toEqual(["", "t-1", "t-2"]);
  });

  it("lists the tables in number order after 'no table', whatever order they arrive in", async () => {
    const tables: DashboardTable[] = ["t-10", "t-2", "t-1"].map((id) => ({
      id,
      label: `Table ${id.slice(2)}`,
      zoneId: "z1",
      planTableId: null,
      createdAt: "2026-01-01",
    }));
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps({ tables }));
    const field = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[data-test=booking-table]",
    )!;
    await field.updateComplete;
    field.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
    await field.updateComplete;
    expect(
      [...field.shadowRoot!.querySelectorAll('[role="option"]')].map((row) =>
        row.textContent!.trim(),
      ),
    ).toEqual([BOOKINGS_STRINGS.es["booking.table_none"], "Table 1", "Table 2", "Table 10"]);
    expect(tables.map((table) => table.id)).toEqual(["t-10", "t-2", "t-1"]);
  });

  it.each([
    [
      "en",
      BOOKINGS_STRINGS.en["booking.table"],
      BOOKINGS_STRINGS.en["booking.table_none"],
      BOOKINGS_STRINGS.en["booking.combobox_search"],
      BOOKINGS_STRINGS.en["booking.combobox_no_results"],
    ],
    [
      "es",
      BOOKINGS_STRINGS.es["booking.table"],
      BOOKINGS_STRINGS.es["booking.table_none"],
      BOOKINGS_STRINGS.es["booking.combobox_search"],
      BOOKINGS_STRINGS.es["booking.combobox_no_results"],
    ],
    ["eu-ES", "Mahaia", "Mahairik gabe", "Bilatu", "Ez dago emaitzarik"],
    [
      "gl-ES",
      BOOKINGS_STRINGS["gl-ES"]["booking.table"],
      BOOKINGS_STRINGS["gl-ES"]["booking.table_none"],
      BOOKINGS_STRINGS["gl-ES"]["booking.combobox_search"],
      BOOKINGS_STRINGS["gl-ES"]["booking.combobox_no_results"],
    ],
  ] as const)(
    "draws the table as the shared dropdown, 'no table' its placeholder and first row (%s)",
    async (locale, label, none, search, noResults) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
        const table = el.shadowRoot!.querySelector<TableField>("wt-combobox[name=table]")!;
        expect(table).not.toBeNull();
        expect(table.label).toBe(label);
        expect(table.placeholder).toBe(none);
        expect(table.options.map((o) => o.label)).toEqual([none, "Table 1", "Table 2"]);
        expect(table.value).toBe("");
        expect(table.required).toBe(false);
        expect(table.search).toBe("auto");
        expect(table.searchPlaceholder).toBe(search);
        expect(table.noResultsLabel).toBe(noResults);
      } finally {
        setLocale(before);
      }
    },
  );

  it("keeps a table's change inside the form", async () => {
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
    const heard = vi.fn();
    document.addEventListener("wt-change", heard);
    try {
      await setSelect(el, "booking-table", "t-1");
    } finally {
      document.removeEventListener("wt-change", heard);
    }
    expect(heard).not.toHaveBeenCalled();
  });

  it("sends no table once a chosen table is changed back to no table", async () => {
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
    const done = nextEvent<BookingInput>(el, "create-booking");
    await fillValid(el);
    await setSelect(el, "booking-table", "t-2");
    await setSelect(el, "booking-table", "");
    await click(el, "confirm");
    expect((await done).detail.tableId).toBeNull();
  });

  it("keeps the chosen department without a table and drops another department's table", async () => {
    const room = { id: "room", name: "Dining room" };
    const bar = { id: "bar", name: "Bar" };
    const tables = TABLES.map((table) => ({ ...table, department: room }));
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps({ tables }));
    const field = () => el.shadowRoot!.querySelector<TableField>("[data-test=booking-department]");
    expect(field()).toBeNull();
    el.tables = [...tables, { ...TABLES[0]!, id: "third", label: "3", department: bar }];
    await el.updateComplete;
    expect(field()?.options).toHaveLength(2);
    expect(field()?.search).toBe("auto");
    await fillValid(el);
    await setSelect(el, "booking-department", "room");
    await setSelect(el, "booking-table", "t-2");
    await setSelect(el, "booking-department", "bar");
    const table = el.shadowRoot!.querySelector<TableField>("[data-test=booking-table]")!;
    expect(table.options.map(({ value }) => value)).toEqual(["", "third"]);
    expect(table.value).toBe("");
    const done = nextEvent<BookingInput>(el, "create-booking");
    await click(el, "confirm");
    expect((await done).detail).toMatchObject({ departmentId: "bar", tableId: null });
  });

  it("submits plain local date+time, not a UTC instant", async () => {
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
    const done = nextEvent<BookingInput>(el, "create-booking");
    await fillValid(el);
    await click(el, "confirm");
    const { detail } = await done;
    expect(detail).toMatchObject({
      bookingDate: "2026-08-20",
      bookingTime: "20:00",
      partySize: 4,
      contactName: "Morgan",
    });
    // No instant leaked in: no `T…` separator and no trailing `Z`.
    expect(JSON.stringify(detail)).not.toContain("T20:00");
    expect(JSON.stringify(detail)).not.toContain("Z");
  });

  it("carries the optional phone, notes and table when filled (else null)", async () => {
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
    const done = nextEvent<BookingInput>(el, "create-booking");
    await fillValid(el);
    await setInput(el, "contact-phone", "600100200");
    await setInput(el, "notes", "Birthday");
    await setSelect(el, "booking-table", "t-1");
    await click(el, "confirm");
    const { detail } = await done;
    expect(detail).toMatchObject({
      contactPhone: "600100200",
      notes: "Birthday",
      tableId: "t-1",
    });
  });

  it("sends null for an empty phone/notes and no table", async () => {
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
    const done = nextEvent<BookingInput>(el, "create-booking");
    await fillValid(el);
    await click(el, "confirm");
    const { detail } = await done;
    expect(detail.contactPhone).toBeNull();
    expect(detail.notes).toBeNull();
    expect(detail.tableId).toBeNull();
  });

  it("pre-fills an edit and shows the time as HH:MM (not HH:MM:SS)", async () => {
    const { el } = await mountWidget<BookingForm>(
      "dashboard-booking-form",
      baseProps({ booking: EDIT_BOOKING }),
    );
    const value = (testId: string) =>
      el.shadowRoot!.querySelector<HTMLElement & { value: string }>(`[data-test=${testId}]`)!.value;
    expect(value("booking-date")).toBe("2026-07-01");
    expect(value("booking-time")).toBe("13:30"); // sliced from 13:30:00
    expect(value("party-size")).toBe("2");
    expect(value("contact-name")).toBe("Taylor");
    expect(
      el.shadowRoot!.querySelector<HTMLSelectElement>("[data-test=booking-table]")!.value,
    ).toBe("t-2");
  });

  it("keeps the surviving table when editing a phone number", async () => {
    const booking = {
      ...EDIT_BOOKING,
      tables: [{ id: null, name: "Removed" }, ...EDIT_BOOKING.tables],
    };
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps({ booking }));
    const done = nextEvent<{ patch: Record<string, unknown> }>(el, "update-booking");
    await setInput(el, "contact-phone", "600100201");
    await click(el, "confirm");
    expect((await done).detail.patch).toMatchObject({ contactPhone: "600100201", tableId: "t-2" });
  });

  it("emits update-booking { id, patch } for an edit", async () => {
    const { el } = await mountWidget<BookingForm>(
      "dashboard-booking-form",
      baseProps({ booking: EDIT_BOOKING }),
    );
    const done = nextEvent<{ id: string; patch: Record<string, unknown> }>(el, "update-booking");
    await setInput(el, "party-size", "3");
    await click(el, "confirm");
    const { detail } = await done;
    expect(detail.id).toBe("bk-1");
    expect(detail.patch).toMatchObject({ bookingTime: "13:30", partySize: 3 });
  });

  it("blocks and marks the field when a required field is empty", async () => {
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
    let fired = false;
    el.addEventListener("create-booking", () => (fired = true));
    await setInput(el, "booking-date", "2026-08-20");
    await setInput(el, "booking-time", "20:00");
    await setInput(el, "party-size", "4");
    // contact-name left blank
    await click(el, "confirm");
    expect(fired).toBe(false);
    expect(await formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!)).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[data-test=contact-name]")!
        .error,
    ).toBe(EMPTY_REQUIRED);
  });

  it("blocks and marks the field when the party size is not a positive whole number", async () => {
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
    let fired = false;
    el.addEventListener("create-booking", () => (fired = true));
    await fillValid(el);
    await setInput(el, "party-size", "0");
    await click(el, "confirm");
    expect(fired).toBe(false);
    expect(await formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!)).toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("[data-test=party-size]")!
        .error,
    ).toBe(codeMessage("booking.party_invalid", "es-ES"));
  });

  it("makes confirm a no-op while busy (single-flight)", async () => {
    const { el } = await mountWidget<BookingForm>(
      "dashboard-booking-form",
      baseProps({ busy: true }),
    );
    let fired = false;
    el.addEventListener("create-booking", () => (fired = true));
    await fillValid(el);
    await click(el, "confirm");
    expect(fired).toBe(false);
  });

  it("clears the name error when the last invalid field is corrected", async () => {
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
    await setInput(el, "booking-date", "2026-08-20");
    await setInput(el, "booking-time", "20:00");
    await setInput(el, "party-size", "4");
    await click(el, "confirm");
    const name = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      "[data-test=contact-name]",
    )!;
    expect(name.error).toBe(EMPTY_REQUIRED);
    await setInput(el, "contact-name", "Morgan");
    expect(name.error).toBe("");
  });

  it("shows a refusal naming the table under Table, and clears it once the table changes", async () => {
    const { el } = await mountWidget<BookingForm>(
      "dashboard-booking-form",
      baseProps({ tableRefusal: "table.not_found" }),
    );
    const field = el.shadowRoot!.querySelector<TableField & { error: string }>(
      "[data-test=booking-table]",
    )!;
    expect(field.error).toBe(codeMessage("table.not_found"));
    await setInput(el, "booking-time", "21:45");
    expect(field.error).toBe(codeMessage("table.not_found"));
    await setSelect(el, "booking-table", "t-2");
    expect(field.error).toBe("");
  });

  it("names no table in a layout refusal for a table the picker no longer lists", async () => {
    const before = currentLocale();
    setLocale("en");
    try {
      const { el } = await mountWidget<BookingForm>(
        "dashboard-booking-form",
        baseProps({ booking: { ...EDIT_BOOKING, tables: [{ id: "t-gone", name: "Table 2" }] } }),
      );
      el.tableRefusal = { layoutName: "Dinner" };
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("wt-combobox")!.error).toBe(
        "That table isn't on Dinner's floor plan.",
      );
    } finally {
      setLocale(before);
    }
  });

  it.each(["en", "es"] as const)(
    "puts the refusal under Table and leaves the footer quiet (%s)",
    async (locale) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mountWidget<BookingForm>(
          "dashboard-booking-form",
          baseProps({ tableRefusal: "table.not_found" }),
        );
        const row = el.shadowRoot!.querySelector("wt-form-actions")!;
        await row.updateComplete;
        expect(await formMessageOf(row)).toBeNull();
        const table = el.shadowRoot!.querySelector("wt-combobox")!;
        expect(table.error).toBe(codeMessage("table.not_found"));
        await setSelect(el, "booking-table", "t-2");
        expect(table.error).toBe("");
        await row.updateComplete;
        expect(await formMessageOf(row)).toBeNull();
      } finally {
        setLocale(before);
      }
    },
  );

  it("submits on Enter in a field, through the confirm button", async () => {
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
    const events: BookingInput[] = [];
    el.addEventListener("create-booking", (e) =>
      events.push((e as CustomEvent<BookingInput>).detail),
    );
    await fillValid(el);
    const field = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      "[data-test=contact-name]",
    )!;
    await field.updateComplete;
    // Dispatched from the native input inside wt-input's shadow root, so `composedPath()[0]` is the
    // HTMLInputElement submitOnEnter requires.
    field
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    expect(events).toEqual([
      {
        bookingDate: "2026-08-20",
        bookingTime: "20:00",
        partySize: 4,
        contactName: "Morgan",
        contactPhone: null,
        notes: null,
        tableId: null,
      },
    ]);
  });
});

let previousLocale: string;
beforeEach(() => {
  previousLocale = currentLocale();
  setLocale("es-ES");
});
afterEach(() => setLocale(previousLocale));

it("names every booking status in the Basque preview", () => {
  expect(
    ["booked", "seated", "completed", "no_show", "cancelled"].map((value) =>
      bookingStatusName(value, "eu-ES"),
    ),
  ).toEqual(["Erreserbatuta", "Mahaian", "Amaituta", "Ez da agertu", "Bertan behera utzita"]);
});
