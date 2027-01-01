import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { chooseOption, chooseOptions } from "@waitron/ui/src/test-helpers.js";
import { codeMessage, currentLocale, formatBusinessDate, setLocale } from "@waitron/dashboard-kit";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { BookingForm, type UpdateBookingDetail } from "./booking-form.js";
import { BOOKINGS_STRINGS } from "./strings.js";
import type {
  Booking,
  BookingInput,
  BookingPatch,
  BookingPreview,
  BookingPreviewInput,
  DashboardTable,
} from "./client.js";

const before = currentLocale();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale(before);
});

const ROOM = { id: "room", name: "Restaurant" };
const place = (n: number, zoneId: string, zone: string): DashboardTable => ({
  id: `t-${n}`,
  label: `Table ${n}`,
  zoneId,
  zone,
  seats: n === 1 ? 1 : 4,
  department: ROOM,
  planTableId: null,
  createdAt: "",
});
const TABLES = [
  ...[10, 4, 5, 6, 1].map((n) => place(n, "dining", "Dining room")),
  place(12, "terrace", "Terrace"),
];
const BAR = {
  ...place(20, "bar", "Bar zone"),
  department: { id: "bar", name: "Bar" },
};

const BOOKING: Booking = {
  id: "bk",
  departmentId: "room",
  bookingDate: "2027-01-09",
  bookingTime: "20:30:00",
  partySize: 5,
  contactName: "Ines Prats",
  contactPhone: null,
  notes: null,
  tables: [
    { id: "t-5", name: "Table 5" },
    { id: "t-6", name: "Table 6" },
  ],
  chosenBy: "waitron",
  wantedZoneId: null,
  tabId: null,
  status: "booked",
  payments: [],
};
const named = (...ids: number[]) => ids.map((n) => ({ id: `t-${n}`, name: `Table ${n}` }));
const CHOSEN: BookingPreview = {
  tables: named(5, 6),
  until: "22:30",
  problem: null,
  alsoBooked: [],
  closedTables: [],
  lostUntil: null,
  evening: null,
  past: false,
};
const TAKEN: BookingPreview = {
  ...CHOSEN,
  tables: named(4),
  until: "22:30",
  problem: {
    kind: "taken",
    tableName: "Table 4",
    from: "20:30",
    until: "22:30",
    guestName: "Hugo Martin",
    free: named(7),
  },
  alsoBooked: [{ guestName: "Nora Castro", time: "22:30", partySize: 3 }],
};

type Preview = (body: BookingPreviewInput) => Promise<BookingPreview>;
const answers = (value: BookingPreview = CHOSEN) => vi.fn<Preview>().mockResolvedValue(value);

async function mount(preview: Preview, props: Partial<BookingForm> = {}) {
  const { el } = await mountWidget<BookingForm>("dashboard-booking-form", {
    open: true,
    tables: TABLES,
    booking: BOOKING,
    preview,
    ...props,
  });
  return el;
}
const add = (preview: Preview, props: Partial<BookingForm> = {}) =>
  mount(preview, { booking: null, defaultDate: "2027-01-09", ...props });

const field = (el: BookingForm, id: string) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(`[data-test=${id}]`)!;
const table = (el: BookingForm) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[data-test=booking-table]")!;
const department = (el: BookingForm) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
    "[data-test=booking-department]",
  )!;
const words = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, " ").trim();
const closed = (el: BookingForm) => words(table(el).shadowRoot!.querySelector("[part=value]"));
const notice = (el: BookingForm) => el.shadowRoot!.querySelector("wt-banner");
const save = (el: BookingForm) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=confirm]")!;
async function set(el: BookingForm, id: string, value: string) {
  field(el, id).dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await el.updateComplete;
}
async function fillAdd(el: BookingForm) {
  await set(el, "booking-time", "20:30");
  await set(el, "party-size", "4");
  await set(el, "contact-name", "Alba Nogues");
}
async function saved(el: BookingForm) {
  const sent = new Promise<BookingInput | UpdateBookingDetail>((resolve) => {
    for (const type of ["create-booking", "update-booking"])
      el.addEventListener(type, (e) => resolve((e as CustomEvent).detail), { once: true });
  });
  save(el).click();
  return sent;
}
const sentChoice = async (el: BookingForm) => {
  const sent = await saved(el);
  const { until, tables, zoneId } = "patch" in sent ? sent.patch : sent;
  return { until, tables, zoneId };
};
const UNTOUCHED = { until: undefined, tables: undefined, zoneId: undefined };

it("asks on opening an edit, and says which tables Waitron chooses and until when", async () => {
  const preview = answers();
  const el = await mount(preview);
  await expect.poll(() => closed(el)).toBe("Waitron chooses: Table 5, Table 6");
  expect(field(el, "booking-until").value).toBe("22:30");
  expect(preview).toHaveBeenCalledExactlyOnceWith({
    bookingId: "bk",
    bookingDate: "2027-01-09",
    bookingTime: "20:30",
    partySize: 5,
  });
  expect(save(el).disabled).toBe(true);
});

it("asks only for the end until the party is valid, and keeps it while the party is retyped", async () => {
  const preview = answers();
  const el = await add(preview);
  expect(closed(el)).toBe("Waitron chooses");
  expect(preview).not.toHaveBeenCalled();
  const slot = { bookingDate: "2027-01-09", bookingTime: "20:30" };
  await set(el, "booking-time", "20:30");
  const until = () => field(el, "booking-until").value;
  await expect.poll(until).toBe("22:30");
  expect(preview).toHaveBeenLastCalledWith(slot);
  await set(el, "party-size", "4");
  expect(until()).toBe("22:30");
  await vi.waitFor(() => expect(preview).toHaveBeenLastCalledWith({ ...slot, partySize: 4 }));
  await set(el, "party-size", "0");
  expect(until()).toBe("22:30");
  await vi.waitFor(() => expect(preview.mock.lastCall![0]).toEqual(slot));
});

it("asks only for the end while the department is missing", async () => {
  const preview = answers();
  const el = await add(preview, { tables: [...TABLES, BAR] });
  await fillAdd(el);
  await expect.poll(() => field(el, "booking-until").value).toBe("22:30");
  const slot = { bookingDate: "2027-01-09", bookingTime: "20:30" };
  expect(preview.mock.lastCall![0]).toEqual(slot);
  await set(el, "party-size", "0");
  await chooseOption(department(el), "room");
  await expect.poll(() => preview.mock.lastCall![0]).toEqual({ ...slot, departmentId: "room" });
});

it("asks once after a burst of changes, and not at all for the name", async () => {
  const preview = answers();
  const el = await mount(preview);
  for (const party of ["6", "7", "8"]) await set(el, "party-size", party);
  await vi.waitFor(() => expect(preview).toHaveBeenCalledTimes(2));
  expect(preview.mock.lastCall![0].partySize).toBe(8);
  await set(el, "contact-name", "Ana");
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(preview).toHaveBeenCalledTimes(2);
});

it("drops a late answer to an older question", async () => {
  let late!: (value: BookingPreview) => void;
  const preview = vi
    .fn<Preview>()
    .mockReturnValueOnce(new Promise((resolve) => (late = resolve)))
    .mockResolvedValue({ ...CHOSEN, tables: named(10), until: "23:00" });
  const el = await mount(preview);
  await set(el, "booking-time", "21:00");
  await expect.poll(() => closed(el)).toBe("Waitron chooses: Table 10");
  late(TAKEN);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(closed(el)).toBe("Waitron chooses: Table 10");
  expect(field(el, "booking-until").value).toBe("23:00");
  expect(notice(el)).toBeNull();
});

it("drops an answer asked for before the table was changed and changed back", async () => {
  let late!: (value: BookingPreview) => void;
  const preview = vi
    .fn<Preview>()
    .mockReturnValueOnce(new Promise((resolve) => (late = resolve)))
    .mockResolvedValue({ ...CHOSEN, tables: named(4), until: "23:00" });
  const el = await mount(preview, {
    booking: { ...BOOKING, chosenBy: "person", tables: named(4) },
  });
  for (const values of [["t-5"], ["t-4"]]) {
    table(el).dispatchEvent(new CustomEvent("wt-change", { detail: { values } }));
    await el.updateComplete;
  }
  late(TAKEN);
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(words(notice(el))).toBeUndefined();
  await expect.poll(() => field(el, "booking-until").value).toBe("23:00");
  expect(notice(el)).toBeNull();
});

it("asks again when somebody else changes the day, keeping the old answer until the new one", async () => {
  const waiting: ((answer: BookingPreview) => void)[] = [];
  const preview = vi
    .fn<Preview>()
    .mockResolvedValueOnce(TAKEN)
    .mockImplementation(() => new Promise((resolve) => waiting.push(resolve)));
  const booking = { ...BOOKING, chosenBy: "person" as const, tables: named(4) };
  const el = await mount(preview, { booking, dayBookings: [booking] });
  await expect.poll(() => words(notice(el))).toContain("Hugo Martin");
  expect(preview).toHaveBeenCalledTimes(1);
  el.dayBookings = [booking];
  await expect.poll(() => waiting.length).toBe(1);
  el.dayBookings = [booking];
  await expect.poll(() => waiting.length).toBe(2);
  expect(preview.mock.calls[2]).toEqual(preview.mock.calls[0]);
  expect(words(notice(el))).toContain("Hugo Martin");
  waiting[1]!({ ...TAKEN, problem: null, alsoBooked: [] });
  await expect.poll(() => notice(el)).toBeNull();
  waiting[0]!(TAKEN);
  await Promise.resolve();
  await el.updateComplete;
  expect(notice(el)).toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 350));
  expect(preview).toHaveBeenCalledTimes(3);
});

it("asks nothing after closing", async () => {
  const preview = answers();
  const el = await mount(preview);
  await set(el, "party-size", "6");
  el.open = false;
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(preview).toHaveBeenCalledOnce();
});

it("says when an answer is lost, keeps the end and tables shown, saves, and tries again", async () => {
  await page.viewport(1280, 900);
  const preview = answers();
  const el = await mount(preview);
  await expect.poll(() => field(el, "booking-until").value).toBe("22:30");
  preview.mockRejectedValueOnce({ code: "server.internal" });
  await set(el, "party-size", "6");
  const lost = () => el.shadowRoot!.querySelector("[data-first-read-failed]");
  await expect.poll(() => words(lost())).toBe("Bookings could not be loaded. Try again");
  expect(lost()!.getBoundingClientRect().right).toBeCloseTo(
    table(el).getBoundingClientRect().right,
    0,
  );
  expect(closed(el)).toBe("Waitron chooses: Table 5, Table 6");
  expect(field(el, "booking-until").value).toBe("22:30");
  expect([field(el, "booking-time").error, table(el).error]).toEqual(["", ""]);
  expect(await sentChoice(el)).toEqual(UNTOUCHED);
  preview.mockResolvedValue({ ...CHOSEN, tables: named(10) });
  lost()!.querySelector<HTMLElement>("wt-button")!.click();
  await expect.poll(() => closed(el)).toBe("Waitron chooses: Table 10");
  expect(lost()).toBeNull();
});

it("shows the saved end and tables until the first answer, and when it is lost", async () => {
  const booking = {
    ...BOOKING,
    arrivesAt: "2027-01-09T19:30:00.000Z",
    untilAt: "2027-01-09T23:15:00.000Z",
  };
  const el = await mount(vi.fn<Preview>().mockRejectedValue({ code: "connection.failed" }), {
    booking,
  });
  const shown = () => [closed(el), field(el, "booking-until").value];
  expect(shown()).toEqual(["Waitron chooses: Table 5, Table 6", "00:15"]);
  await expect.poll(() => el.shadowRoot!.querySelector("[data-first-read-failed]")).not.toBeNull();
  expect(shown()).toEqual(["Waitron chooses: Table 5, Table 6", "00:15"]);
});

it("still saves while the first answer is awaited", async () => {
  const waiting = await mount(() => new Promise(() => {}));
  await set(waiting, "contact-name", "Ana");
  expect(await sentChoice(waiting)).toEqual(UNTOUCHED);
});

it("follows the time with Until until somebody changes it, and sends it only then", async () => {
  const preview = vi.fn<Preview>(async (body) => ({
    ...CHOSEN,
    until: body.until ?? (body.bookingTime === "21:00" ? "23:00" : "22:30"),
  }));
  const el = await mount(preview);
  await set(el, "contact-name", "Ana");
  const until = () => field(el, "booking-until").value;
  await expect.poll(until).toBe("22:30");
  await set(el, "booking-time", "21:00");
  await expect.poll(until).toBe("23:00");
  expect((await sentChoice(el)).until).toBeUndefined();

  await set(el, "booking-until", "23:45");
  await vi.waitFor(() => expect(preview.mock.lastCall![0].until).toBe("23:45"));
  await set(el, "booking-time", "20:30");
  await vi.waitFor(() => expect(preview.mock.lastCall![0].bookingTime).toBe("20:30"));
  expect(until()).toBe("23:45");
  expect((await sentChoice(el)).until).toBe("23:45");
});

it.each(["en", "es"] as const)(
  "says when a set end is lost, until the time goes back or an end is typed again (%s)",
  async (code) => {
    setLocale(code);
    const line = BOOKINGS_STRINGS[code]["booking.end_lost"].replace("{until}", "15:00");
    const preview = vi.fn<Preview>(async ({ until, untilFor, bookingTime }) =>
      untilFor === "13:00" && bookingTime === "20:30"
        ? { ...CHOSEN, lostUntil: "15:00" }
        : { ...CHOSEN, until: until ?? "22:30" },
    );
    const el = await mount(preview);
    const until = () => field(el, "booking-until").value;
    const sent = async () => {
      const { patch } = (await saved(el)) as UpdateBookingDetail;
      return [patch.until, patch.untilFor];
    };
    await set(el, "contact-name", "Ana");
    await set(el, "booking-time", "13:00");
    await set(el, "booking-until", "15:00");
    await set(el, "booking-time", "20:30");
    await expect.poll(() => slotLine(el)).toBe(line);
    expect(until()).toBe("22:30");
    expect(await sent()).toEqual(["15:00", "13:00"]);
    await set(el, "booking-time", "14:00");
    await expect.poll(until).toBe("15:00");
    expect(slotLine(el)).toBe("");
    await set(el, "booking-time", "20:30");
    await expect.poll(() => slotLine(el)).toBe(line);
    await set(el, "booking-until", "00:30");
    expect([slotLine(el), until()]).toEqual(["", "00:30"]);
    expect(await sent()).toEqual(["00:30", undefined]);
  },
);

it("sends an end typed before the party, and shows a lost one under the evening's line", async () => {
  const preview = answers({ ...CHOSEN, evening: "2027-01-08", lostUntil: "23:30" });
  const el = await add(preview);
  await set(el, "booking-time", "21:00");
  await set(el, "booking-until", "23:30");
  await set(el, "booking-time", "00:45");
  const lines = () => [...el.shadowRoot!.querySelectorAll<HTMLElement>(".slot-line p")];
  await expect
    .poll(() => lines().map(words))
    .toEqual(["Night of Fri 8 Jan", "Waitron will choose the end time (was 23:30)."]);
  expect(preview.mock.lastCall![0]).toMatchObject({ until: "23:30", untilFor: "21:00" });
  const [night, lost] = lines();
  expect(getComputedStyle(lost!).color).toBe(getComputedStyle(night!).color);
  expect(lost!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    night!.getBoundingClientRect().bottom,
  );
});

it("says once that the booking's status changed, where the form shows its refusals", async () => {
  const code = "booking.invalid_transition";
  const el = await mount(vi.fn<Preview>().mockRejectedValue({ code }));
  const shown = () => el.shadowRoot!.querySelector("wt-form-actions")!.error;
  await expect.poll(shown).toBe(codeMessage(code, "en"));
  expect(el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull();
  el.error = codeMessage(code, "en");
  await el.updateComplete;
  expect(shown()).toBe(codeMessage(code, "en"));
});

it("asks for a valid time when Until is half typed, as Time does", async () => {
  const el = await mount(answers());
  await expect.poll(() => field(el, "booking-until").value).toBe("22:30");
  await set(el, "contact-name", "Ana");
  const input = field(el, "booking-until").shadowRoot!.querySelector("input")!;
  input.focus();
  await userEvent.keyboard("{Delete}");
  expect(input.validity.badInput).toBe(true);
  const sent = vi.fn();
  el.addEventListener("update-booking", sent);
  save(el).click();
  await el.updateComplete;
  const message = () => words(field(el, "booking-until").shadowRoot!.querySelector("[data-error]"));
  await expect.poll(message).toBe("Enter a valid time.");
  expect(sent).not.toHaveBeenCalled();
  input.focus();
  await userEvent.keyboard("9");
  await expect.poll(message).toBeUndefined();
  // A 12-hour clock keeps the "pm" of 22:30.
  expect(["09:30", "21:30"]).toContain(input.value);
  expect((await sentChoice(el)).until).toBe(input.value);
});

it("leaves a cleared Until empty while the person is still in the field", async () => {
  const preview = answers();
  const el = await mount(preview);
  await expect.poll(() => field(el, "booking-until").value).toBe("22:30");
  await set(el, "booking-until", "23:00");
  await set(el, "booking-until", "");
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(field(el, "booking-until").value).toBe("");
  field(el, "booking-until").dispatchEvent(new FocusEvent("focusout"));
  await expect.poll(() => field(el, "booking-until").value).toBe("22:30");
});

it("shows the usual end again after a person clears it and leaves the field", async () => {
  const el = await mount(answers());
  await expect.poll(() => field(el, "booking-until").value).toBe("22:30");
  await set(el, "booking-until", "");
  expect(field(el, "booking-until").value).toBe("");
  field(el, "booking-until").dispatchEvent(new FocusEvent("focusout"));
  await el.updateComplete;
  expect(field(el, "booking-until").value).toBe("22:30");
});

it("shows no end for an open-ended booking before the box has answered", async () => {
  const stay = { arrivesAt: "2027-01-09T19:30:00.000Z", untilAt: "2027-01-10T04:00:00.000Z" };
  const silent = vi.fn<Preview>(() => new Promise(() => {}));
  const shown = async (openEnded: boolean) => {
    const el = await mount(silent, { booking: { ...BOOKING, ...stay, openEnded } });
    return field(el, "booking-until").value;
  };
  expect(await shown(false)).toBe("05:00");
  expect(await shown(true)).toBe("");
});

it("sends an emptied end only when a person empties one that staff had set", async () => {
  const preview = vi.fn<Preview>(async (body) => ({
    ...CHOSEN,
    until: body.until ?? (body.until === null ? "22:30" : "23:00"),
  }));
  const el = await mount(preview, { booking: { ...BOOKING, untilSet: true } });
  const until = () => field(el, "booking-until").value;
  await expect.poll(until).toBe("23:00");
  await set(el, "contact-name", "Ana");
  expect((await sentChoice(el)).until).toBeUndefined();
  await set(el, "booking-until", "22:00");
  await set(el, "booking-until", "");
  field(el, "booking-until").dispatchEvent(new FocusEvent("focusout"));
  await el.updateComplete;
  expect(until()).toBe("");
  await expect.poll(until).toBe("22:30");
  await set(el, "booking-time", "21:00");
  await vi.waitFor(() =>
    expect(preview.mock.lastCall![0]).toMatchObject({ bookingTime: "21:00", until: null }),
  );
  expect((await sentChoice(el)).until).toBeNull();
});

it("shows Until empty when the booking has no end", async () => {
  const el = await mount(answers({ ...CHOSEN, until: null }));
  await expect.poll(() => closed(el)).toBe("Waitron chooses: Table 5, Table 6");
  expect(field(el, "booking-until").value).toBe("");
});

it("lists Waitron's choice, each zone, then the tables in number order with their seats", async () => {
  const el = await mount(answers());
  table(el).shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await table(el).updateComplete;
  const rows = () => [...table(el).shadowRoot!.querySelectorAll('[role="option"]')].map(words);
  expect(rows()).toEqual([
    "Waitron chooses",
    "Waitron chooses in Dining room",
    "Waitron chooses in Terrace",
    "Table 1 · 1 seat",
    "Table 4 · 4 seats",
    "Table 5 · 4 seats",
    "Table 6 · 4 seats",
    "Table 10 · 4 seats",
    "Table 12 · 4 seats",
  ]);
  el.tables = TABLES.filter(({ zoneId }) => zoneId === "dining");
  await el.updateComplete;
  await table(el).updateComplete;
  expect(rows().slice(0, 2)).toEqual(["Waitron chooses", "Table 1 · 1 seat"]);
});

it("lists the zones in their own order, and names tables only on the chosen Waitron row while searching", async () => {
  const el = await mount(answers(), {
    tables: [...TABLES, place(2, "annex", "Annex")],
    booking: { ...BOOKING, wantedZoneId: "dining" },
  });
  await expect.poll(() => closed(el)).toBe("Waitron chooses in Dining room: Table 5, Table 6");
  table(el).shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await table(el).updateComplete;
  const rows = () => [...table(el).shadowRoot!.querySelectorAll('[role="option"]')].map(words);
  expect(rows().slice(1, 4)).toEqual([
    "Waitron chooses in Annex",
    "Waitron chooses in Dining room",
    "Waitron chooses in Terrace",
  ]);
  await userEvent.keyboard("5");
  await expect.poll(rows).toEqual(["Table 5", "Waitron chooses in Dining room: Table 5, Table 6"]);
});

it("finds only the chosen table by its name in a booking saved with No table", async () => {
  const preview = answers({ ...CHOSEN, tables: named(4) });
  const el = await mount(preview, { booking: { ...BOOKING, chosenBy: "person", tables: [] } });
  await expect.poll(() => closed(el)).toBe("Waitron chooses: Table 4");
  await chooseOptions(table(el), ["t-4"]);
  await vi.waitFor(() => expect(preview).toHaveBeenCalledTimes(2));
  if (!table(el).shadowRoot!.querySelector(":popover-open"))
    table(el).shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
  await table(el).updateComplete;
  await userEvent.keyboard("4");
  const rows = () => [...table(el).shadowRoot!.querySelectorAll('[role="option"]')].map(words);
  await expect.poll(rows).toEqual(["Table 4"]);
});

it("offers neither a counter-service zone nor its tables", async () => {
  const counter = { ...place(30, "counter", "Counter"), orderStart: "counter" as const };
  const el = await mount(answers(), { tables: [...TABLES, counter] });
  const labels = table(el).options.map(({ label }) => label);
  expect(labels).toContain("Waitron chooses in Terrace");
  expect(labels).not.toContain("Waitron chooses in Counter");
  expect(labels).not.toContain("Table 30 · 4 seats");
});

it("asks for no department when the only other one is all counter service", async () => {
  const el = await add(answers(), { tables: [...TABLES, { ...BAR, orderStart: "counter" }] });
  expect(el.shadowRoot!.querySelector("[data-test=booking-department]")).toBeNull();
  await fillAdd(el);
  expect(await saved(el)).not.toHaveProperty("departmentId");
});

it("keeps a booking's own department when it is all counter service", async () => {
  const el = await mount(answers(), {
    tables: [...TABLES, { ...BAR, orderStart: "counter" }],
    booking: { ...BOOKING, departmentId: "bar", chosenBy: "person", tables: named(20) },
  });
  expect(field(el, "booking-department").value).toBe("bar");
  await set(el, "contact-name", "Alba Nogues");
  expect(await patched(el)).toStrictEqual({ contactName: "Alba Nogues" });
});

it.each([
  ["the only zone", "dining", "Waitron chooses in Dining room"],
  ["a zone without tables now", "garden", "Waitron chooses"],
])("shows the stored wish for %s", async (_, wantedZoneId, shown) => {
  const el = await mount(answers({ ...CHOSEN, tables: [] }), {
    tables: TABLES.filter(({ zoneId }) => zoneId === "dining"),
    booking: { ...BOOKING, wantedZoneId },
  });
  await table(el).updateComplete;
  expect(closed(el)).toBe(shown);
  await set(el, "contact-name", "Ana");
  expect(await sentChoice(el)).toEqual(UNTOUCHED);
});

it("keeps the tables a person presses, and gives them back to Waitron", async () => {
  const el = await mount(answers());
  const press = async (label: string) => {
    if (!table(el).shadowRoot!.querySelector(":popover-open"))
      table(el).shadowRoot!.querySelector<HTMLElement>(".trigger")!.click();
    await table(el).updateComplete;
    [...table(el).shadowRoot!.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((row) => words(row) === label)!
      .click();
    await el.updateComplete;
    await table(el).updateComplete;
  };
  await press("Table 5 · 4 seats");
  await press("Table 6 · 4 seats");
  expect(await sentChoice(el)).toEqual({ until: undefined, tables: ["t-5", "t-6"], zoneId: null });
  await press("Waitron chooses in Terrace");
  expect(await sentChoice(el)).toEqual({ until: undefined, tables: null, zoneId: "terrace" });
  await press("Table 12 · 4 seats");
  expect((await sentChoice(el)).tables).toEqual(["t-12"]);
  await press("Table 12 · 4 seats");
  expect(table(el).values).toEqual([]);
  expect(save(el).disabled).toBe(true);
});

it("opens a person's tables and a wanted zone as they were chosen", async () => {
  const person = await mount(answers(TAKEN), {
    booking: { ...BOOKING, chosenBy: "person", tables: named(4) },
  });
  expect(closed(person)).toBe("Table 4");
  await chooseOptions(table(person), []);
  expect(await sentChoice(person)).toEqual({ until: undefined, tables: null, zoneId: null });

  const zone = await mount(answers({ ...CHOSEN, tables: named(12) }), {
    booking: { ...BOOKING, wantedZoneId: "terrace" },
  });
  await expect.poll(() => closed(zone)).toBe("Waitron chooses in Terrace: Table 12");
  await set(zone, "contact-name", "Ana");
  expect(await sentChoice(zone)).toEqual(UNTOUCHED);
});

it("names a booked table that is not among today's", async () => {
  const el = await mount(answers(), {
    booking: { ...BOOKING, chosenBy: "person", tables: [{ id: "gone", name: "Garden 3" }] },
  });
  expect(closed(el)).toBe("Garden 3");
});

it("says who has a taken table and until when, offers the free one, and saves anyway", async () => {
  const preview = answers(TAKEN);
  const el = await add(preview);
  await fillAdd(el);
  await chooseOptions(table(el), ["t-4"]);
  await expect
    .poll(() => words(notice(el)))
    .toBe("Table 4 is booked 20:30–22:30 for Hugo Martin. Table 7 is free.");
  expect(notice(el)!.tone).toBe("warning");
  expect(words(el.shadowRoot!.querySelector("[part=also-booked]"))).toBe(
    "Also booked: 22:30 Nora Castro, 3 guests",
  );
  expect(
    notice(el)!.getBoundingClientRect().top -
      el.shadowRoot!.querySelector("[part=also-booked]")!.getBoundingClientRect().bottom,
  ).toBeGreaterThanOrEqual(8);
  expect(words(save(el))).toBe("Save anyway");
  expect(await sentChoice(el)).toEqual({ until: undefined, tables: ["t-4"], zoneId: null });

  preview.mockResolvedValue({ ...CHOSEN, tables: named(7) });
  await notice(el)!.updateComplete;
  expect(notice(el)!.actionLabel).toBe("Use Table 7");
  notice(el)!.shadowRoot!.querySelector<HTMLElement>("wt-button")!.click();
  await el.updateComplete;
  await table(el).updateComplete;
  expect(notice(el)).toBeNull();
  expect(closed(el)).toBe("Table 7");
  expect(el.shadowRoot!.activeElement).toBe(table(el));
  expect(words(save(el))).toBe("Save");
  expect((await sentChoice(el)).tables).toEqual(["t-7"]);
});

it("keeps the last answer while the next is awaited, but not once the table itself changes", async () => {
  const preview = answers(TAKEN);
  const el = await mount(preview, {
    booking: { ...BOOKING, chosenBy: "person", tables: named(4) },
  });
  await expect.poll(() => words(save(el))).toBe("Save anyway");
  preview.mockReturnValue(new Promise(() => {}));
  await set(el, "party-size", "6");
  await vi.waitFor(() => expect(preview).toHaveBeenCalledTimes(2));
  expect([notice(el)?.actionLabel, words(save(el))]).toEqual(["Use Table 7", "Save anyway"]);
  await chooseOptions(table(el), ["t-5"]);
  await el.updateComplete;
  expect([notice(el), words(save(el))]).toEqual([null, "Save"]);
  expect(field(el, "booking-until").value).toBe("22:30");
});

it.each([
  [{ free: [] }, "Table 4 is booked 20:30–22:30 for Hugo Martin.", ""],
  [
    { free: named(7, 8) },
    "Table 4 is booked 20:30–22:30 for Hugo Martin. Table 7 and Table 8 are free.",
    "Use Table 7 and Table 8",
  ],
  [{ until: null, free: [] }, "Table 4 is booked from 20:30 for Hugo Martin.", ""],
  [{ guestName: null }, "Table 4 is in use. Table 7 is free.", "Use Table 7"],
])("words a taken table with %j", async (over, sentence, action) => {
  const el = await mount(
    answers({ ...TAKEN, problem: { ...TAKEN.problem, ...over } as BookingPreview["problem"] }),
  );
  await expect.poll(() => words(notice(el))).toBe(sentence);
  expect(notice(el)!.actionLabel).toBe(action);
});

it("says no table is free, without a button, and Save stays Save", async () => {
  const el = await add(
    answers({
      ...CHOSEN,
      tables: [],
      problem: { kind: "none", party: 6, time: "20:30", zones: null },
    }),
  );
  await fillAdd(el);
  await expect.poll(() => words(notice(el))).toBe("No table is free for 6 at 20:30.");
  expect(notice(el)!.actionLabel).toBe("");
  expect(words(save(el))).toBe("Save");
  expect(await sentChoice(el)).toEqual(UNTOUCHED);
});

it.each([
  [["Terrace"], "No table is free in Terrace for 6 at 20:30."],
  [["Dining", "Terrace"], "No table is free in Dining and Terrace for 6 at 20:30."],
])("names the zones searched when none of their tables is free: %j", async (zones, sentence) => {
  const problem = { kind: "none", party: 6, time: "20:30", zones } as const;
  const el = await mount(answers({ ...CHOSEN, tables: [], problem }));
  await expect.poll(() => words(notice(el))).toBe(sentence);
});

it("gives back Waitron's own tables too when the department changes", async () => {
  const el = await mount(answers(), { tables: [...TABLES, BAR] });
  await chooseOption(el.shadowRoot!.querySelector("[data-test=booking-department]")!, "bar");
  await el.updateComplete;
  expect(await sentChoice(el)).toEqual({ until: undefined, tables: null, zoneId: null });
});

const patched = async (el: BookingForm) => ((await saved(el)) as UpdateBookingDetail).patch;
const SLOT = { bookingDate: "2027-01-09", bookingTime: "20:30" };

it.each<[changed: string, fields: Record<string, string>, patch: BookingPatch]>([
  ["guests", { "party-size": "3" }, { partySize: 3 }],
  [
    "the name, beside guests retyped as 05",
    { "party-size": "05", "contact-name": "Ana" },
    { contactName: "Ana" },
  ],
  ["the phone", { "contact-phone": "600100201" }, { contactPhone: "600100201" }],
  [
    "the notes, beside a blank phone",
    { notes: "Window", "contact-phone": "  " },
    { notes: "Window" },
  ],
  ["the time", { "booking-time": "22:15" }, { ...SLOT, bookingTime: "22:15" }],
  ["the date", { "booking-date": "2027-01-10" }, { ...SLOT, bookingDate: "2027-01-10" }],
  ["Until", { "booking-until": "23:45" }, { ...SLOT, until: "23:45" }],
])(
  "sends only what an edit changed, date and time always together: %s",
  async (_, fields, patch) => {
    const el = await mount(answers(), { tables: [...TABLES, BAR] });
    for (const [id, value] of Object.entries(fields)) await set(el, id, value);
    expect(await patched(el)).toStrictEqual(patch);
  },
);

it("sends only null for a cleared phone or cleared notes", async () => {
  const booking = { ...BOOKING, contactPhone: "600100200", notes: "Window" };
  const el = await mount(answers(), { booking });
  await set(el, "contact-phone", "");
  expect(await patched(el)).toStrictEqual({ contactPhone: null });
  await set(el, "contact-phone", "600100200");
  await set(el, "notes", " ");
  expect(await patched(el)).toStrictEqual({ notes: null });
});

it("sends changed tables with their zone alone, and a changed department with both", async () => {
  const el = await mount(answers(), { tables: [...TABLES, BAR] });
  await chooseOptions(table(el), ["t-4"]);
  await el.updateComplete;
  expect(await patched(el)).toStrictEqual({ tables: ["t-4"], zoneId: null });
  await chooseOption(el.shadowRoot!.querySelector("[data-test=booking-department]")!, "bar");
  await el.updateComplete;
  expect(await patched(el)).toStrictEqual({ departmentId: "bar", tables: null, zoneId: null });
});

it("compares the next save with the last one when the person kept typing", async () => {
  const el = await mount(answers());
  await set(el, "party-size", "3");
  await set(el, "booking-until", "23:45");
  expect(await patched(el)).toStrictEqual({ ...SLOT, until: "23:45", partySize: 3 });
  const write = el.writeCompletion();
  await set(el, "contact-name", "Ana");
  expect(write.succeeded()).toBe(false);
  expect(await patched(el)).toStrictEqual({ contactName: "Ana" });
  await set(el, "contact-name", "Ines Prats");
  await set(el, "booking-time", "21:00");
  expect(await patched(el)).toStrictEqual({ ...SLOT, bookingTime: "21:00" });
  const moved = el.writeCompletion();
  await set(el, "contact-name", "Ana");
  expect(moved.succeeded()).toBe(false);
  expect(await patched(el)).toStrictEqual({ contactName: "Ana" });
});

/** Until 23:45 is typed and saved, with these fields set while the save runs. */
async function savedUntil(el: BookingForm, during: Record<string, string>) {
  await set(el, "booking-until", "23:45");
  await saved(el);
  const write = el.writeCompletion();
  for (const [id, value] of Object.entries(during)) await set(el, id, value);
  expect(write.succeeded()).toBe(false);
  await el.updateComplete;
}
const shownUntil = (el: BookingForm) => field(el, "booking-until").value;

it.each<[changed: string, change: (el: BookingForm) => Promise<unknown>, sent: BookingPatch]>([
  ["time", (el) => set(el, "booking-time", "21:00"), { ...SLOT, bookingTime: "21:00" }],
  [
    "department",
    (el) => chooseOption(department(el), "bar"),
    { departmentId: "bar", tables: null, zoneId: null },
  ],
])("previews and saves a later %s without the Until already saved", async (_, change, sent) => {
  const preview = answers();
  const el = await mount(preview, { tables: [...TABLES, BAR] });
  await savedUntil(el, { "contact-name": "Ana" });
  await set(el, "contact-name", "Ines Prats");
  await change(el);
  await el.updateComplete;
  await vi.waitFor(() => expect(preview.mock.lastCall![0]).toMatchObject(sent));
  expect(preview.mock.lastCall![0]).not.toHaveProperty("until");
  expect(preview.mock.lastCall![0]).not.toHaveProperty("untilFor");
  expect(await patched(el)).toStrictEqual(sent);
});

it("keeps showing a saved Until before the box answers again", async () => {
  const preview = vi
    .fn<Preview>()
    .mockResolvedValueOnce(CHOSEN)
    .mockReturnValue(new Promise(() => {}));
  const el = await mount(preview);
  await expect.poll(() => shownUntil(el)).toBe("22:30");
  await savedUntil(el, { "contact-name": "Ana" });
  expect(shownUntil(el)).toBe("23:45");
  await vi.waitFor(() => expect(preview.mock.lastCall![0]).not.toHaveProperty("until"));
  expect(shownUntil(el)).toBe("23:45");
});

it("keeps showing a saved Until when the time is emptied during the save", async () => {
  const el = await mount(answers());
  await savedUntil(el, { "booking-time": "" });
  expect(shownUntil(el)).toBe("23:45");
});

it("asks the box again after a save when Until was cleared during it", async () => {
  const preview = answers();
  const el = await mount(preview);
  await set(el, "booking-until", "23:45");
  await saved(el);
  const write = el.writeCompletion();
  preview.mockResolvedValue({ ...CHOSEN, until: "01:50" });
  await set(el, "booking-until", "");
  field(el, "booking-until").dispatchEvent(new FocusEvent("focusout"));
  await set(el, "booking-time", "23:50");
  await expect.poll(() => shownUntil(el)).toBe("01:50");
  preview.mockResolvedValue({ ...CHOSEN, until: "01:50", lostUntil: "23:45" });
  expect(write.succeeded()).toBe(false);
  await expect.poll(() => shownUntil(el)).toBe("01:50");
  expect(el.shadowRoot!.textContent).toContain(
    BOOKINGS_STRINGS.en["booking.end_lost"].replace("{until}", "23:45"),
  );
});

it("shows the box's own end after saving an Until the box could not keep", async () => {
  const preview = vi
    .fn<Preview>()
    .mockResolvedValueOnce(CHOSEN)
    .mockResolvedValueOnce({ ...CHOSEN, until: "01:45", lostUntil: "23:45" })
    .mockReturnValue(new Promise(() => {}));
  const el = await mount(preview);
  await set(el, "booking-until", "23:45");
  await set(el, "booking-time", "23:50");
  await expect.poll(() => shownUntil(el)).toBe("01:45");
  await saved(el);
  const write = el.writeCompletion();
  await set(el, "contact-name", "Ana");
  expect(write.succeeded()).toBe(false);
  await el.updateComplete;
  expect(shownUntil(el)).toBe("01:45");
  expect(await patched(el)).toStrictEqual({ contactName: "Ana" });
});

it("keeps, shows and sends an Until retyped during the save, even back to the saved one", async () => {
  const el = await mount(answers());
  await savedUntil(el, { "booking-until": "23:55" });
  expect([shownUntil(el), save(el).disabled]).toEqual(["23:55", false]);
  expect(await patched(el)).toStrictEqual({ ...SLOT, until: "23:55" });
  await set(el, "booking-time", "21:00");
  expect(await patched(el)).toStrictEqual({
    ...SLOT,
    bookingTime: "21:00",
    until: "23:55",
    untilFor: "20:30",
  });
  await set(el, "booking-time", "20:30");
  await set(el, "booking-until", "23:45");
  expect(await patched(el)).toStrictEqual({ ...SLOT, until: "23:45" });
});

it("has nothing to save once only the saved Until is left, and closes when nothing newer was typed", async () => {
  const el = await mount(answers({ ...CHOSEN, until: "23:45" }));
  await savedUntil(el, { "contact-name": "Ana" });
  await set(el, "contact-name", "Ines Prats");
  expect([shownUntil(el), save(el).disabled]).toEqual(["23:45", true]);
  await set(el, "booking-until", "23:55");
  await saved(el);
  expect(el.writeCompletion().succeeded()).toBe(true);
  expect(el.open).toBe(false);
});

it("keeps a new booking's typed Until when the window stays open", async () => {
  const el = await add(answers());
  await fillAdd(el);
  await savedUntil(el, { "contact-name": "Ana" });
  expect(await saved(el)).toMatchObject({ until: "23:45", contactName: "Ana" });
});

it("marks Time or Until for a time that does not exist, until it changes", async () => {
  const preview = answers();
  preview.mockImplementation(async (body) => {
    if (body.until === "02:15") throw { code: "booking.invalid", params: { field: "until" } };
    if (body.bookingTime === "02:30")
      throw { code: "booking.invalid", params: { field: "bookingTime" } };
    return CHOSEN;
  });
  const el = await mount(preview);
  const missing = "This time does not exist on this date at this venue.";
  await set(el, "booking-time", "02:30");
  await expect.poll(() => field(el, "booking-time").error).toBe(missing);
  await set(el, "booking-time", "23:30");
  expect(field(el, "booking-time").error).toBe("");
  await set(el, "booking-until", "02:15");
  await expect.poll(() => field(el, "booking-until").error).toBe(missing);
  expect(field(el, "booking-time").error).toBe("");
});

it("names the chosen table when it asks for the end without a party", async () => {
  const preview = answers();
  const el = await mount(preview, { booking: { ...BOOKING, departmentId: "old" } });
  await chooseOptions(table(el), ["t-4"]);
  await set(el, "party-size", "");
  await expect
    .poll(() => preview.mock.lastCall![0])
    .toEqual({
      bookingId: "bk",
      bookingDate: "2027-01-09",
      bookingTime: "20:30",
      tables: ["t-4"],
    });
  await chooseOptions(table(el), []);
  await expect.poll(() => preview.mock.lastCall![0]).not.toHaveProperty("tables");
});

it("offers a deleted table by the evening the booking belongs to", async () => {
  const preview = answers();
  const el = await add(preview, {
    tables: [
      place(4, "dining", "Dining room"),
      { ...place(5, "dining", ""), onlyOn: "2027-01-09" },
    ],
  });
  const values = () => table(el).options.map(({ value }) => value);
  await fillAdd(el);
  await expect.poll(values).toEqual(["", "t-4", "t-5"]);
  preview.mockResolvedValue({ ...CHOSEN, tables: [], evening: "2027-01-08" });
  await set(el, "booking-time", "00:30");
  await expect.poll(values).toEqual(["", "t-4"]);
  preview.mockResolvedValue({ ...CHOSEN, tables: [], evening: "2027-01-09" });
  await set(el, "booking-date", "2027-01-10");
  await expect.poll(values).toEqual(["", "t-4", "t-5"]);
  expect(slotLine(el)).toBe("Night of Sat 9 Jan");
  preview.mockRejectedValue(new Error("offline"));
  await set(el, "booking-date", "2027-01-11");
  await expect.poll(values).toEqual(["", "t-4"]);
  expect(slotLine(el)).toBe("");
});

it.each([
  ["2027-01-10", "00:30", ["", "t-9"]],
  ["2027-01-09", "00:30", [""]],
  ["2027-01-09", "05:00", ["", "t-9"]],
])(
  "offers a deleted table by its business day at %s %s without an answer",
  async (date, time, values) => {
    const preview = vi.fn<Preview>().mockRejectedValue(new Error("offline"));
    const tables = [{ ...place(9, "dining", ""), onlyOn: "2027-01-09", dayStart: "05:00" }];
    const el = await add(preview, { tables, defaultDate: date });
    await set(el, "booking-time", time);
    await expect.poll(() => el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeTruthy();
    expect(table(el).options.map(({ value }) => value)).toEqual(values);
  },
);

it("no longer names the table Waitron gave once the answer for another date is lost", async () => {
  const preview = answers({ ...CHOSEN, tables: named(7) });
  const el = await mount(preview, { booking: { ...BOOKING, chosenBy: "person" } });
  await expect.poll(() => closed(el)).toBe("Waitron chooses: Table 7");
  preview.mockRejectedValue(new Error("offline"));
  await set(el, "booking-date", "2027-01-11");
  await expect.poll(() => closed(el)).toBe("Table 5, Table 6");
});

it.each([
  ["another", named(7), "Waitron chooses: Table 7"],
  ["one of them", named(6), "Table 5, Table 6"],
  ["none", [], "Table 5, Table 6"],
])("names the table Waitron gives when staff's own are lost to %s", async (_, tables, shown) => {
  const preview = answers({ ...CHOSEN, tables });
  const el = await mount(preview, { booking: { ...BOOKING, chosenBy: "person" } });
  await set(el, "party-size", "4");
  await vi.waitFor(() => expect(preview).toHaveBeenCalledTimes(2));
  await expect.poll(() => closed(el)).toBe(shown);
  expect(table(el).values).toEqual(["t-5", "t-6"]);
  await chooseOptions(table(el), ["t-4"]);
  expect(closed(el)).not.toContain("Waitron");
});

describe("a zone closed at the booking's time", () => {
  const SHUT = { closedTables: ["t-12", "t-13", "gone"] };
  /** The Terrace is closed until 21:00. */
  const closing = () =>
    vi.fn<Preview>(async ({ bookingTime, partySize, tables }) => {
      if (bookingTime >= "21:00") return { ...CHOSEN, tables: named(4) };
      if (partySize !== undefined && tables?.includes("t-12"))
        throw {
          code: "booking.zone_closed",
          params: { field: "tableId", closedZoneName: "Terrace" },
        };
      return { ...CHOSEN, tables: named(5), ...SHUT };
    });
  const values = (el: BookingForm) => table(el).options.map(({ value }) => value);
  const OPEN = ["", "zone:dining", "t-10", "t-4", "t-5", "t-6", "t-1"];
  const ALL = ["", "zone:dining", "zone:terrace", ...OPEN.slice(2), "t-12"];

  it("offers neither its tables nor its Waitron row, until the time changes or the answer is lost", async () => {
    const preview = closing();
    let reply!: (value: BookingPreview) => void;
    preview.mockReturnValueOnce(new Promise((resolve) => (reply = resolve)));
    const el = await mount(preview);
    expect(values(el)).toEqual(ALL);
    reply({ ...CHOSEN, ...SHUT });
    await expect.poll(() => values(el)).toEqual(OPEN);
    await set(el, "booking-time", "21:00");
    await expect.poll(() => values(el)).toEqual(ALL);
    await set(el, "booking-time", "20:00");
    await expect.poll(() => values(el)).toEqual(OPEN);
    preview.mockRejectedValue(new Error("offline"));
    await set(el, "party-size", "3");
    await expect.poll(() => values(el)).toEqual(ALL);
  });

  it("keeps the chosen table with its refusal, and leaves out the zone's others", async () => {
    const el = await add(closing(), { tables: [...TABLES, place(13, "terrace", "Terrace")] });
    await fillAdd(el);
    await set(el, "booking-time", "21:00");
    await chooseOptions(table(el), ["t-12"]);
    await expect.poll(() => values(el)).toEqual([...ALL, "t-13"]);
    await set(el, "booking-time", "20:30");
    await expect.poll(() => table(el).error).toBe("Terrace is closed at that time.");
    await expect.poll(() => values(el)).toEqual([...OPEN, "t-12"]);
    expect(closed(el)).toBe("Table 12");
    await chooseOptions(table(el), ["t-4"]);
    await expect.poll(() => values(el)).toEqual(OPEN);
  });

  it("does not bring back a booking's own table there once another is chosen", async () => {
    const offFloor = ["gone", "yard"].map((id) => ({ id, name: id }));
    const el = await mount(closing(), {
      booking: { ...BOOKING, chosenBy: "person", tables: [...named(12), ...offFloor] },
    });
    await chooseOptions(table(el), ["t-4"]);
    await expect.poll(() => values(el)).toEqual([...OPEN, "yard"]);
  });

  it.each([
    ["date", (el: BookingForm) => set(el, "booking-date", "2027-01-10")],
    ["time", (el: BookingForm) => set(el, "booking-time", "20:00")],
    [
      "department",
      async (el: BookingForm) => {
        for (const id of ["bar", "room"]) await chooseOption(department(el), id);
      },
    ],
  ])("offers everything while the answer for another %s is awaited", async (_, change) => {
    const preview = closing();
    const el = await mount(preview, { tables: [...TABLES, BAR] });
    await expect.poll(() => values(el)).toEqual(OPEN);
    preview.mockReturnValue(new Promise(() => {}));
    await change(el);
    await el.updateComplete;
    expect(values(el)).toEqual(ALL);
    expect(field(el, "booking-until").value).toBe("22:30");
  });

  it("keeps its Waitron row, named, while chosen or saved on the booking", async () => {
    const el = await mount(closing());
    await chooseOptions(table(el), ["zone:terrace"]);
    await expect.poll(() => values(el)).not.toContain("t-12");
    expect(closed(el)).toContain("Waitron chooses in Terrace");
    const saved = await mount(closing(), { booking: { ...BOOKING, wantedZoneId: "terrace" } });
    await chooseOptions(table(saved), []);
    await expect.poll(() => values(saved)).not.toContain("t-12");
    expect(table(saved).options.map(({ label }) => label)).toContain("Waitron chooses in Terrace");
  });

  it("drops the Waitron row the booking was opened with once a save without it is accepted", async () => {
    const el = await mount(closing(), { booking: { ...BOOKING, wantedZoneId: "terrace" } });
    await chooseOptions(table(el), []);
    await saved(el);
    const completion = el.writeCompletion();
    await set(el, "contact-name", "Ana");
    expect(completion.succeeded()).toBe(false);
    await expect.poll(() => values(el)).toEqual(OPEN);
  });
});

it("still shows the end when a table is refused", async () => {
  const preview = vi.fn<Preview>(async (body) => {
    if (body.partySize === undefined) return { ...CHOSEN, tables: [], until: "15:00" };
    throw { code: "booking.zone_closed", params: { field: "tableId", closedZoneName: "Terrace" } };
  });
  const el = await add(preview);
  await fillAdd(el);
  await expect.poll(() => table(el).error).toBe("Terrace is closed at that time.");
  expect(field(el, "booking-until").value).toBe("15:00");
});

it.each([
  [
    {
      code: "booking.tables_in_different_zones",
      params: { field: "tableId", firstTable: "Table 5", secondTable: "Terrace 2" },
    },
    "Table 5 and Terrace 2 are in different zones.",
  ],
  [
    {
      code: "booking.table_off_layout",
      params: { field: "tableId", layoutName: "Dinner", tableName: "Table 4" },
    },
    "Table 4 isn't on Dinner's floor plan.",
  ],
  [
    {
      code: "booking.table_off_layout",
      params: { field: "tableId", layoutName: "Dinner", tableName: "Garden 9" },
    },
    "Garden 9 isn't on Dinner's floor plan.",
  ],
  [
    { code: "booking.zone_closed", params: { field: "tableId", closedZoneName: "Terrace" } },
    "Terrace is closed at that time.",
  ],
  [{ code: "table.not_found", params: { tableId: "t-4" } }, codeMessage("table.not_found", "en")],
])("shows the preview's refusal under Table: %j", async (refusal, sentence) => {
  const preview = vi
    .fn<Preview>()
    .mockResolvedValueOnce(CHOSEN)
    .mockRejectedValueOnce(refusal)
    .mockResolvedValue(CHOSEN);
  const el = await mount(preview);
  await chooseOptions(table(el), ["t-4"]);
  await expect.poll(() => table(el).error).toBe(sentence);
  await chooseOptions(table(el), ["t-5"]);
  await el.updateComplete;
  expect(table(el).error).toBe("");
});

const slotLine = (el: BookingForm) => words(el.shadowRoot!.querySelector(".slot-line"));
const lineColour = (el: BookingForm) =>
  getComputedStyle(el.shadowRoot!.querySelector(".slot-line p")!).color;

it.each(["en", "es"] as const)(
  "says whose evening the time belongs to, or that it has passed (%s)",
  async (code) => {
    setLocale(code);
    const night = BOOKINGS_STRINGS[code]["booking.night_of"].replace(
      "{date}",
      formatBusinessDate("2026-12-30"),
    );
    const over = BOOKINGS_STRINGS[code]["booking.time_passed"];
    const preview = answers({ ...CHOSEN, evening: "2026-12-30" });
    const el = await add(preview, { defaultDate: "2026-12-31" });
    expect(slotLine(el)).toBe("");
    await fillAdd(el);
    await expect.poll(() => slotLine(el)).toBe(night);
    const grey = lineColour(el);
    preview.mockResolvedValue({ ...CHOSEN, evening: "2026-12-30", past: true });
    await set(el, "booking-time", "00:45");
    await expect.poll(() => slotLine(el)).toBe(over);
    expect(lineColour(el)).not.toBe(grey);
    expect(await saved(el)).toMatchObject({ bookingTime: "00:45" });
    preview.mockResolvedValue(CHOSEN);
    await set(el, "booking-time", "20:30");
    await expect.poll(() => slotLine(el)).toBe("");
  },
);

it("says a time has passed on an edit only once an answer comes for another date or time", async () => {
  const preview = answers({ ...CHOSEN, evening: "2027-01-08", past: true });
  const el = await mount(preview);
  await expect.poll(() => slotLine(el)).toBe("Night of Fri 8 Jan");
  let reply!: (value: BookingPreview) => void;
  preview.mockReturnValue(new Promise((resolve) => (reply = resolve)));
  await set(el, "booking-time", "21:00");
  await vi.waitFor(() => expect(preview).toHaveBeenCalledTimes(2));
  expect(slotLine(el)).toBe("Night of Fri 8 Jan");
  reply({ ...CHOSEN, past: true });
  await expect.poll(() => slotLine(el)).toBe("This time has passed.");
});

it("keeps the lines under Date when an answer is lost, until the date or time changes", async () => {
  const answer = { ...CHOSEN, tables: [], evening: "2027-01-08", lostUntil: "23:30" };
  const preview = answers(answer);
  const tables = [...TABLES, { ...place(9, "dining", "Dining room"), onlyOn: "2027-01-08" }];
  const el = await add(preview, { tables });
  await fillAdd(el);
  const lines = "Night of Fri 8 JanWaitron will choose the end time (was 23:30).";
  const values = () => table(el).options.map(({ value }) => value);
  await expect.poll(() => slotLine(el)).toBe(lines);
  preview.mockRejectedValue(new Error("offline"));
  await set(el, "party-size", "5");
  await expect.poll(() => el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeTruthy();
  expect(slotLine(el)).toBe(lines);
  expect(values()).toContain("t-9");
  await set(el, "booking-time", "21:00");
  await expect.poll(() => slotLine(el)).toBe("");
  expect(values()).not.toContain("t-9");
});

it("no longer says a time has passed once the answer for another date is lost", async () => {
  const preview = answers({ ...CHOSEN, past: true });
  const el = await add(preview);
  await fillAdd(el);
  await expect.poll(() => slotLine(el)).toBe("This time has passed.");
  preview.mockRejectedValue(new Error("offline"));
  await set(el, "booking-date", "2027-01-11");
  await expect.poll(() => slotLine(el)).toBe("");
});

it("wraps the chosen tables instead of cutting them at 390", async () => {
  await page.viewport(390, 844);
  try {
    const el = await mount(answers(), { booking: { ...BOOKING, wantedZoneId: "dining" } });
    await expect.poll(() => closed(el)).toBe("Waitron chooses in Dining room: Table 5, Table 6");
    const value = table(el).shadowRoot!.querySelector("[part=value]")!;
    expect(value.scrollWidth).toBeLessThanOrEqual(value.clientWidth);
  } finally {
    await page.viewport(1280, 900);
  }
});

it("draws the fields in two columns at 390 wide, as at 1280", async () => {
  try {
    for (const width of [1280, 390]) {
      await page.viewport(width, 844);
      const el = await mount(answers());
      await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
      const at = (id: string) => field(el, id).getBoundingClientRect();
      for (const [left, right] of [
        ["booking-date", "booking-time"],
        ["booking-until", "party-size"],
        ["contact-name", "contact-phone"],
      ] as const) {
        expect(at(right).top).toBeCloseTo(at(left).top, 0);
        expect(at(right).left).toBeGreaterThan(at(left).right);
        expect(at(right).width).toBeCloseTo(at(left).width, 0);
      }
      const party = field(el, "party-size").shadowRoot!.querySelector("[part=field]")!;
      expect(party.getBoundingClientRect().width).toBeCloseTo(at("party-size").width, 0);
      expect(at("booking-until").top).toBeGreaterThan(at("booking-date").bottom);
      expect(at("notes").right).toBeCloseTo(at("contact-phone").right, 0);
      expect(at("booking-table").top).toBeGreaterThan(at("notes").bottom);
      cleanupWidgets();
    }
  } finally {
    await page.viewport(1280, 900);
  }
});
