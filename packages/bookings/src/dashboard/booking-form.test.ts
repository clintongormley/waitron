import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { chooseOption, chooseOptions, formMessageOf } from "@waitron/ui/src/test-helpers.js";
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
  values: string[];
  search: string;
  required: boolean;
  searchPlaceholder: string;
  noResultsLabel: string;
  options: { value: string; label: string }[];
};

async function setTables(el: BookingForm, ...ids: string[]): Promise<void> {
  await chooseOptions(el.shadowRoot!.querySelector("[data-test=booking-table]")!, ids);
  await el.updateComplete;
}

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
    await setTables(el, "t-2");
    await setInput(el, "booking-date", "2026-08-21");
    expect(offered()).toEqual(["", "t-1", "t-2"]);
    expect(el.shadowRoot!.querySelector<TableField>("[data-test=booking-table]")!.values).toEqual([
      "t-2",
    ]);
    await setTables(el, "t-1");
    expect(offered()).toEqual(["", "t-1"]);
    el.booking = EDIT_BOOKING;
    await el.updateComplete;
    expect(offered()).toEqual(["", "t-1", "t-2"]);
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

  it("offers a table picker with Waitron's choice plus every loaded table, keeping ids", async () => {
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
    const { options } = el.shadowRoot!.querySelector<TableField>("[data-test=booking-table]")!;
    expect(options.map((o) => o.value)).toEqual(["", "t-1", "t-2"]);
  });

  it("lists the tables in number order after Waitron's choice, whatever order they arrive in", async () => {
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
    ).toEqual([BOOKINGS_STRINGS.es["booking.table_waitron"], "Table 1", "Table 2", "Table 10"]);
    expect(tables.map((table) => table.id)).toEqual(["t-10", "t-2", "t-1"]);
  });

  it.each([
    [
      "en",
      BOOKINGS_STRINGS.en["booking.table"],
      BOOKINGS_STRINGS.en["booking.table_waitron"],
      BOOKINGS_STRINGS.en["booking.combobox_search"],
      BOOKINGS_STRINGS.en["booking.combobox_no_results"],
    ],
    [
      "es",
      BOOKINGS_STRINGS.es["booking.table"],
      BOOKINGS_STRINGS.es["booking.table_waitron"],
      BOOKINGS_STRINGS.es["booking.combobox_search"],
      BOOKINGS_STRINGS.es["booking.combobox_no_results"],
    ],
    ["eu-ES", "Mahaia", "Waitronek aukeratzen du", "Bilatu", "Ez dago emaitzarik"],
    [
      "gl-ES",
      BOOKINGS_STRINGS["gl-ES"]["booking.table"],
      BOOKINGS_STRINGS["gl-ES"]["booking.table_waitron"],
      BOOKINGS_STRINGS["gl-ES"]["booking.combobox_search"],
      BOOKINGS_STRINGS["gl-ES"]["booking.combobox_no_results"],
    ],
  ] as const)(
    "draws the table as the shared dropdown, Waitron's choice its first row (%s)",
    async (locale, label, waitron, search, noResults) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
        const table = el.shadowRoot!.querySelector<TableField>("wt-combobox[name=table]")!;
        expect(table).not.toBeNull();
        expect(table.label).toBe(label);
        expect(table.options.map((o) => o.label)).toEqual([waitron, "Table 1", "Table 2"]);
        expect(table.values).toEqual([]);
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
      await setTables(el, "t-1");
    } finally {
      document.removeEventListener("wt-change", heard);
    }
    expect(heard).not.toHaveBeenCalled();
  });

  it("sends no table once a chosen table is given back to Waitron", async () => {
    const { el } = await mountWidget<BookingForm>("dashboard-booking-form", baseProps());
    const done = nextEvent<BookingInput>(el, "create-booking");
    await fillValid(el);
    await setTables(el, "t-2");
    await setTables(el);
    await click(el, "confirm");
    expect((await done).detail).not.toHaveProperty("tables");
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
    await setTables(el, "t-2");
    await setSelect(el, "booking-department", "bar");
    const table = el.shadowRoot!.querySelector<TableField>("[data-test=booking-table]")!;
    expect(table.options.map(({ value }) => value)).toEqual(["", "third"]);
    expect(table.values).toEqual([]);
    const done = nextEvent<BookingInput>(el, "create-booking");
    await click(el, "confirm");
    const { detail } = await done;
    expect(detail).toMatchObject({ departmentId: "bar" });
    expect(detail).not.toHaveProperty("tables");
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
    await setTables(el, "t-1");
    await click(el, "confirm");
    const { detail } = await done;
    expect(detail).toMatchObject({
      contactPhone: "600100200",
      notes: "Birthday",
      tables: ["t-1"],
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
    expect(detail).not.toHaveProperty("tables");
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
    expect(el.shadowRoot!.querySelector<TableField>("[data-test=booking-table]")!.values).toEqual([
      "t-2",
    ]);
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
    const { patch } = (await done).detail;
    expect(patch).toMatchObject({ contactPhone: "600100201" });
    expect(patch).not.toHaveProperty("tables");
    expect(patch).not.toHaveProperty("tableId");
  });

  describe("a booking whose own table is gone", () => {
    const SET_ASIDE: Booking = {
      ...EDIT_BOOKING,
      chosenBy: "person",
      tables: [{ id: null, name: "Removed" }],
    };
    const TWO_DEPARTMENTS = {
      booking: { ...SET_ASIDE, departmentId: "room" },
      tables: ["room", "bar"].map((id, i) => ({ ...TABLES[i]!, department: { id, name: id } })),
    };
    const NONE = BOOKINGS_STRINGS.es["booking.table_none"];
    const WAITRON = BOOKINGS_STRINGS.es["booking.table_waitron"];

    async function openField(overrides: Partial<BookingForm> = {}) {
      const { el } = await mountWidget<BookingForm>(
        "dashboard-booking-form",
        baseProps({ booking: SET_ASIDE, ...overrides }),
      );
      const field = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
        "[data-test=booking-table]",
      )!;
      await field.updateComplete;
      const shown = () =>
        field.shadowRoot!.querySelector("[part=value]")!.textContent!.replace(/\s+/g, " ").trim();
      const press = async (label: string) => {
        if (!field.shadowRoot!.querySelector(":popover-open"))
          field.shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
        await field.updateComplete;
        [...field.shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')]
          .find((row) => row.textContent!.trim() === label)!
          .click();
        await el.updateComplete;
        await field.updateComplete;
      };
      const patch = async () => {
        const done = nextEvent<{ patch: Record<string, unknown> }>(el, "update-booking");
        await click(el, "confirm");
        return (await done).detail.patch;
      };
      return { el, field, shown, press, patch };
    }

    it.each([[SET_ASIDE.tables], [[]]])("says No table and keeps it (%j)", async (tables) => {
      const preview = vi.fn<NonNullable<BookingForm["preview"]>>().mockResolvedValue({
        tables: [],
        until: "15:30",
        problem: null,
        alsoBooked: [{ guestName: "Nora", time: "15:30", partySize: 3 }],
        closedTables: [],
        lostUntil: null,
        evening: null,
        past: false,
      });
      const { el, field, shown, patch } = await openField({
        booking: { ...SET_ASIDE, tables },
        preview,
      });
      expect(shown()).toBe(NONE);
      expect(field.options.map(({ label }) => label)).toEqual([
        NONE,
        WAITRON,
        "Table 1",
        "Table 2",
      ]);
      const until = el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
        "[data-test=booking-until]",
      )!;
      await expect.poll(() => until.value).toBe("15:30");
      expect(el.shadowRoot!.querySelector("[part=also-booked]")).toBeNull();
      await setInput(el, "contact-phone", "600100201");
      const sent = await patch();
      expect(sent).toMatchObject({ contactPhone: "600100201" });
      for (const body of [sent, preview.mock.lastCall![0]]) {
        expect(body).not.toHaveProperty("tables");
        expect(body).not.toHaveProperty("zoneId");
      }
    });

    it("names the table saving would let Waitron give it, while there is one", async () => {
      const answer = {
        tables: [],
        until: "15:30",
        problem: null,
        alsoBooked: [],
        closedTables: [],
        lostUntil: null,
        evening: null,
        past: false,
      };
      const preview = vi.fn<NonNullable<BookingForm["preview"]>>().mockResolvedValue(answer);
      const { el, shown, patch } = await openField({ preview });
      preview.mockResolvedValue({
        ...answer,
        tables: [{ id: "t-12", name: "12" }],
        alsoBooked: [{ guestName: "Nora", time: "15:30", partySize: 3 }],
      });
      await setInput(el, "party-size", "3");
      await expect.poll(shown).toBe(`${WAITRON}: 12`);
      expect(el.shadowRoot!.querySelector("[part=also-booked]")).toBeNull();
      preview.mockResolvedValue(answer);
      await setInput(el, "party-size", "9");
      await expect.poll(shown).toBe(NONE);
      preview.mockResolvedValue({ ...answer, tables: [{ id: "t-12", name: "12" }] });
      await setInput(el, "party-size", "4");
      await expect.poll(shown).toBe(`${WAITRON}: 12`);
      const sent = await patch();
      expect(sent).toMatchObject({ partySize: 4 });
      expect(sent).not.toHaveProperty("tables");
      expect(sent).not.toHaveProperty("zoneId");
    });

    it("can be given to Waitron or a table instead", async () => {
      const { field, shown, press, patch } = await openField();
      await press("Table 1");
      expect(field.values).toEqual(["t-1"]);
      await press(NONE);
      expect(shown()).toBe(NONE);
      await press(WAITRON);
      expect(shown()).toBe(WAITRON);
      expect(await patch()).toMatchObject({ tables: null, zoneId: null });
    });

    it("is never sent as a table after a save that did not finish the edit", async () => {
      const { el, field, press, patch } = await openField();
      await press(WAITRON);
      await patch();
      const completion = el.writeCompletion();
      await setInput(el, "contact-name", "Morgan");
      expect(completion.succeeded()).toBe(false);
      await el.updateComplete;
      expect(field.options.map(({ label }) => label)).not.toContain(NONE);
      const sent = await patch();
      expect(sent).toMatchObject({ contactName: "Morgan" });
      expect(sent).not.toHaveProperty("tables");
    });

    it.each([
      ["the accepted table", [], ["t-1"]],
      ["Waitron, when that table is in another department", ["bar", "room"], []],
    ])("gives way to %s when pressed during the save", async (_, [first, back], values) => {
      const { el, field, press, patch } = await openField(first ? TWO_DEPARTMENTS : {});
      if (first) await setSelect(el, "booking-department", first);
      await press(first ? "Table 2" : "Table 1");
      await patch();
      const completion = el.writeCompletion();
      if (back) await setSelect(el, "booking-department", back);
      await press(NONE);
      await setInput(el, "contact-name", "Morgan");
      expect(completion.succeeded()).toBe(false);
      await el.updateComplete;
      expect(field.values).toEqual(values);
      expect(field.options.map(({ label }) => label)).not.toContain(NONE);
    });

    it("keeps the window open when pressing it is the only edit made during the save", async () => {
      const { el, field, press, patch } = await openField();
      await press("Table 1");
      await patch();
      const completion = el.writeCompletion();
      await press(NONE);
      expect(completion.succeeded()).toBe(false);
      await el.updateComplete;
      expect(el.open).toBe(true);
      expect(field.values).toEqual(["t-1"]);
    });

    it("leaves Waitron's tables named when it gives way after the save", async () => {
      const preview = vi.fn<NonNullable<BookingForm["preview"]>>().mockResolvedValue({
        tables: [{ id: "t-12", name: "12" }],
        until: "15:30",
        problem: null,
        alsoBooked: [],
        closedTables: [],
        lostUntil: null,
        evening: null,
        past: false,
      });
      const { el, field, shown, press, patch } = await openField({ preview });
      await press(WAITRON);
      await patch();
      const completion = el.writeCompletion();
      await press(NONE);
      await expect.poll(shown).toBe(`${WAITRON}: 12`);
      await setInput(el, "contact-name", "Morgan");
      expect(completion.succeeded()).toBe(false);
      await el.updateComplete;
      expect(field.values).toEqual([]);
      await expect.poll(shown).toBe(`${WAITRON}: 12`);
    });

    it("is left to Waitron in another department", async () => {
      const { el, field, shown, patch } = await openField(TWO_DEPARTMENTS);
      await setSelect(el, "booking-department", "bar");
      await field.updateComplete;
      expect(shown()).toBe(WAITRON);
      expect(field.options.map(({ label }) => label)).toEqual([WAITRON, "Table 2"]);
      expect(await patch()).toMatchObject({ departmentId: "bar", tables: null, zoneId: null });
    });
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
    expect(detail.patch).toStrictEqual({ partySize: 3 });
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
    await setTables(el, "t-2");
    expect(field.error).toBe("");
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
        await setTables(el, "t-2");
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
        email: null,
        language: null,
        allergens: null,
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

it("names a staff booking's statuses in the Basque preview", () => {
  expect(
    ["booked", "seated", "completed", "no_show", "cancelled"].map((value) =>
      bookingStatusName(value, "eu-ES"),
    ),
  ).toEqual(["Erreserbatuta", "Mahaian", "Amaituta", "Ez da agertu", "Bertan behera utzita"]);
});

const REQUEST_STATUSES = ["requested", "declined", "withdrawn", "missed"];

it("names a request's statuses in English", () => {
  expect(REQUEST_STATUSES.map((value) => bookingStatusName(value, "en-GB"))).toEqual([
    "Requested",
    "Declined",
    "Withdrawn",
    "Missed",
  ]);
});

it.each(["es-ES", "ca-ES", "gl-ES", "eu-ES"])("translates a request's statuses to %s", (locale) => {
  for (const value of REQUEST_STATUSES) {
    const name = bookingStatusName(value, locale);
    expect(name, value).toMatch(/\S/);
    expect([value, bookingStatusName(value, "en-GB")], value).not.toContain(name);
  }
});
