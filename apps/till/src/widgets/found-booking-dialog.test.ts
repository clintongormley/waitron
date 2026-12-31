import { sentCurrent } from "../../test/sent-row-fixtures.js";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { formatMoney } from "@waitron/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { deferred } from "../../test/clock-app.js";
import { TillApi } from "../api/client.js";
import type { FoundBooking } from "../api/find-bill-types.js";
import {
  billRow,
  openPage,
  foundBooking,
  json,
  waitingDeposit,
} from "../../test/find-bill-fixtures.js";
import { codeMessage } from "../i18n/codes.js";
import { fill, setLocale, t } from "../i18n/t.js";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";
import { cleanupWidgets, mountWidget, partyBillOf } from "./test-helpers.js";
import "./found-booking-dialog.js";
import type { TillFoundBookingDialog } from "./found-booking-dialog.js";

usePressClock();
beforeEach(() => setLocale("en-GB"));
afterEach(async () => {
  cleanupWidgets();
  await page.viewport(1180, 820);
});

const manager = { personId: "m1", displayName: "Marc" };
const refuse = (code: string, status = 409) => json({ error: { code } }, status);
type Write = { method: string; path: string; body: Record<string, unknown> };

/** The window over a box that answers each write with the next of `answers`, then 204. */
async function opened(
  booking: Partial<FoundBooking> = {},
  answers: (() => Response | Promise<Response>)[] = [],
  authorizers = [manager],
) {
  const box = {
    booking: foundBooking(booking),
    reads: 0,
    down: false,
    tables: Promise.resolve(),
    writes: [] as Write[],
  };
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    const path = new URL(String(url), location.origin).pathname;
    if (path === "/api/tables/state" && !box.down) {
      await box.tables;
      return json([
        { id: "table-3", label: "Terrace 3" },
        { id: "table-5", label: "Terrace 5" },
      ]);
    }
    if (path.endsWith("/also-booked")) {
      const query = new URL(String(url), location.origin).searchParams;
      return json(
        query.get("tableId") === "table-3" && query.get("date") === "2027-01-09"
          ? [{ time: "16:00", guestName: "Ron", partySize: 6 }]
          : [],
      );
    }
    if (init?.method === "GET") {
      box.reads++;
      if (box.down) return refuse("server.internal", 500);
      return json({ booking: box.booking, authorizers });
    }
    box.writes.push({ method: init!.method!, path, body: JSON.parse(String(init!.body)) });
    return (await answers.shift()?.()) ?? new Response(null, { status: 204 });
  });
  const { el } = await mountWidget<TillFoundBookingDialog>("till-found-booking-dialog", {
    api: new TillApi("", fetcher),
    bookingId: "booking-1",
  });
  const closed: boolean[] = [];
  el.addEventListener("found-booking-close", (event) => closed.push(event.detail.changed));
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("dl")).not.toBeNull());
  pastEarlyPress();
  return { el, box, closed };
}

const words = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const button = (el: TillFoundBookingDialog, name: string) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-booking-${name}]`)!;
const field = <K extends "wt-count-row" | "wt-input" | "wt-combobox">(
  el: TillFoundBookingDialog,
  tag: K,
  name: string,
) => el.shadowRoot!.querySelector<HTMLElementTagNameMap[K]>(`${tag}[name="${name}"]`)!;
const refusal = (el: TillFoundBookingDialog) =>
  el.shadowRoot!.querySelector("wt-form-actions")!.error;
const pinWindow = (el: TillFoundBookingDialog) =>
  el.shadowRoot!.querySelector("till-supervisor-override-dialog");
const heading = (el: TillFoundBookingDialog) => el.shadowRoot!.querySelector("wt-dialog")!.heading;
const send = (target: Element, name: string, detail: unknown = {}) =>
  target.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));

async function press(el: TillFoundBookingDialog, name: string) {
  await el.updateComplete;
  button(el, name).shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
}
async function changing(el: TillFoundBookingDialog) {
  await press(el, "change");
  await vi.waitFor(() => expect(heading(el)).toBe("Change booking"));
  pastEarlyPress();
}
async function guests(el: TillFoundBookingDialog, value: number) {
  send(field(el, "wt-count-row", "partySize"), "wt-count-change", { value });
  await el.updateComplete;
}

it("shows the other parties only for the selected table and date", async () => {
  const { el } = await opened();
  await changing(el);
  await vi.waitFor(() =>
    expect(words(el.shadowRoot!.querySelector("[part=also-booked]"))).toContain(
      "Also booked: 16:00 Ron, 6 guests",
    ),
  );
  send(field(el, "wt-input", "bookingDate"), "wt-change", { value: "2027-01-16" });
  await vi.waitFor(() =>
    expect(words(el.shadowRoot!.querySelector("[part=also-booked]"))).not.toContain("Ron"),
  );
});

it("shows a booking's facts and payments, with no link and no line for a missing value", async () => {
  const { el } = await opened({ payments: [waitingDeposit()] });
  const facts = () => [...el.shadowRoot!.querySelectorAll("dl > div")].map(words);
  expect(facts()).toEqual([
    "Name Marta Ruiz",
    "Phone 655 010 203",
    "Date Sat 9 Jan 2027",
    "Time 21:00",
    "Guests 4",
    "Table Terrace 3",
    "Notes Birthday",
  ]);
  expect(words(el.shadowRoot!.querySelector('[part="booking-payment-line"]'))).toBe(
    "Advance payment: Receipt S/4 · €40.00 · outside Waitron · 7 Dec 2026",
  );
  expect(el.shadowRoot!.querySelector("a")).toBeNull();
  cleanupWidgets();
  const bare = await opened({ contactPhone: null, tables: [], notes: null });
  expect([...bare.el.shadowRoot!.querySelectorAll("dt")].map(words)).toEqual([
    "Name",
    "Date",
    "Time",
    "Guests",
  ]);
});

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
  "shows the remaining advance when Cancel booking is unavailable in %s",
  async (locale) => {
    setLocale(locale);
    const payments = [waitingDeposit(), waitingDeposit({ total: "25.00", left: "20.00" })];
    const { el, box } = await opened({ payments });
    expect(button(el, "cancel").unavailable).toBe(true);
    expect(refusal(el)).toBe("");
    await press(el, "cancel");
    const amount = formatMoney("60.00", locale);
    expect(refusal(el)).toBe(fill(t("found_booking.has_advance"), { amount }));
    if (locale === "en-GB") expect(refusal(el)).toBe("This booking has a €60.00 advance payment.");
    expect(box.writes).toEqual([]);
  },
);

it("cancels a booking whose payments were used, kept or refunded", async () => {
  const over = { waiting: false, left: null };
  const { el, box, closed } = await opened({
    payments: [
      waitingDeposit({ ...over, usedOn: { table: "Terrace 3" } }),
      waitingDeposit({ ...over, outcome: { kind: "kept", on: "2026-12-14" } }),
      waitingDeposit({
        ...over,
        outcome: {
          kind: "given_back",
          on: "2026-12-14",
          place: { name: "Bar", opening: "done" as const },
        },
      }),
    ],
  });
  expect(button(el, "cancel").unavailable).toBe(false);
  await press(el, "cancel");
  await vi.waitFor(() => expect(closed).toEqual([true]));
  expect(box.writes).toEqual([
    { method: "POST", path: "/api/bookings/booking-1/cancel", body: {} },
  ]);
});

it("names the automatic group and sends only the changed arrival", async () => {
  const { el, box } = await opened({
    chosenBy: "waitron",
    tables: [
      { id: "table-3", name: "Terrace 3" },
      { id: "table-5", name: "Terrace 5" },
    ],
  });
  await changing(el);
  const table = field(el, "wt-combobox", "tableId");
  expect(table.options.find((option) => option.value === table.value)?.label).toBe(
    "Waitron chooses: Terrace 3, Terrace 5",
  );
  await vi.waitFor(() =>
    expect(words(el.shadowRoot!.querySelector("[part=also-booked]"))).toContain("Ron"),
  );
  send(field(el, "wt-input", "bookingTime"), "wt-change", { value: "20:30" });
  await press(el, "save");
  await vi.waitFor(() =>
    expect(box.writes[0]?.body).toEqual({ bookingDate: "2027-01-09", bookingTime: "20:30" }),
  );
});

it.each([
  ["bookingDate", "2027-01-10"],
  ["bookingTime", "19:00"],
])("shows the new stay before saving a different %s", async (name, value) => {
  const { el } = await opened({ until: "23:30" });
  await changing(el);
  const input = field(el, "wt-input", name);
  const time = field(el, "wt-input", "bookingTime");
  const original = input.value;
  expect(time.helpText).toBe("");
  send(input, "wt-change", { value });
  await el.updateComplete;
  expect(time.helpText).toBe("Waitron will choose the end time (was 23:30).");
  send(input, "wt-change", { value: original });
  await el.updateComplete;
  expect(time.helpText).toBe("");
});

it("offers the first table separately and leaves the usual stay unexplained", async () => {
  const { el, box } = await opened({
    tables: [
      { id: "table-3", name: "Terrace 3" },
      { id: "table-5", name: "Terrace 5" },
    ],
  });
  await changing(el);
  const table = field(el, "wt-combobox", "tableId");
  expect(table.options.map(({ label }) => label)).toContain("Terrace 3");
  send(table, "wt-change", { value: "table-3" });
  const time = field(el, "wt-input", "bookingTime");
  send(time, "wt-change", { value: "20:30" });
  await el.updateComplete;
  expect(time.helpText).toBe("");
  await press(el, "save");
  await vi.waitFor(() =>
    expect(box.writes[0]?.body).toMatchObject({ tableId: "table-3", single: true }),
  );
});

it("offers the table left after the first one was removed", async () => {
  const { el } = await opened({
    tables: [
      { id: null, name: "Removed" },
      { id: "table-3", name: "Terrace 3" },
    ],
  });
  await changing(el);
  expect(field(el, "wt-combobox", "tableId").value).toBe("table-3");
});

it("sends only what changed, the date with a new time, and offers this device's tables or none", async () => {
  const { el, box, closed } = await opened();
  await changing(el);
  expect(field(el, "wt-count-row", "partySize")).toMatchObject({ value: 4, min: 1, max: 999 });
  expect(field(el, "wt-input", "bookingDate").value).toBe("2027-01-09");
  expect(field(el, "wt-input", "bookingTime").value).toBe("21:00");
  const table = field(el, "wt-combobox", "tableId");
  expect(table.options.map(({ label }) => label)).toEqual([
    "Waitron chooses",
    "Terrace 3",
    "Terrace 5",
  ]);
  expect(button(el, "save").disabled).toBe(true);
  await guests(el, 6);
  send(field(el, "wt-input", "bookingTime"), "wt-change", { value: "20:30" });
  send(table, "wt-change", { value: table.options[0]!.value });
  await press(el, "save");
  await vi.waitFor(() => expect(closed).toEqual([true]));
  expect(box.writes).toEqual([
    {
      method: "PATCH",
      path: "/api/bookings/booking-1",
      body: { bookingDate: "2027-01-09", bookingTime: "20:30", partySize: 6, tableId: null },
    },
  ]);
});

it.each([
  ["bookingTime", "Enter a valid time."],
  ["bookingDate", "Enter a valid date."],
] as const)("explains a partially typed %s on submission", async (name, message) => {
  const { el } = await opened();
  await changing(el);
  send(field(el, "wt-input", name), "wt-change", { value: "" });
  await el.updateComplete;
  const root = field(el, "wt-input", name).shadowRoot!;
  const input = root.querySelector("input")!;
  input.focus();
  await userEvent.keyboard("1");
  expect(input.validity.badInput).toBe(true);
  await press(el, "save");
  await vi.waitFor(() => expect(root.querySelector("[data-error]")?.textContent).toBe(message));
});

it.each(["bookingDate", "bookingTime"] as const)(
  "marks a time skipped by the clock until %s changes",
  async (name) => {
    const { el } = await opened({}, [
      () => json({ error: { code: "booking.invalid", params: { field: "bookingTime" } } }, 400),
    ]);
    await changing(el);
    const time = field(el, "wt-input", "bookingTime");
    send(time, "wt-change", { value: "02:30" });
    await press(el, "save");
    await vi.waitFor(() =>
      expect(time.error).toBe("This time does not exist on this date at this venue."),
    );
    send(field(el, "wt-input", name), "wt-change", {
      value: name === "bookingTime" ? "" : "2027-03-29",
    });
    await el.updateComplete;
    expect(time.error).toBe(name === "bookingTime" ? EMPTY_REQUIRED : "");
  },
);

it("marks a missing date on Save and sends a corrected date with its time", async () => {
  const { el, box } = await opened();
  await changing(el);
  send(field(el, "wt-input", "bookingDate"), "wt-change", { value: "" });
  await el.updateComplete;
  const date = field(el, "wt-input", "bookingDate");
  expect(date.error).toBe("");
  expect(button(el, "save").disabled).toBe(false);
  await press(el, "save");
  expect(box.writes).toEqual([]);
  expect(button(el, "save").disabled).toBe(true);
  expect(date.error).toBe(EMPTY_REQUIRED);
  await vi.waitFor(() => expect(date.matches(":focus-within")).toBe(true));
  send(field(el, "wt-input", "bookingDate"), "wt-change", { value: "2027-01-16" });
  await press(el, "save");
  await vi.waitFor(() => expect(box.writes).toHaveLength(1));
  expect(box.writes[0]!.body).toEqual({ bookingDate: "2027-01-16", bookingTime: "21:00" });
});

it.each(["retry", "cancel"])(
  "keeps a failed table read separate from booking actions — %s",
  async (action) => {
    const { el, box } = await opened({}, [() => refuse("authorization.not_permitted", 403)]);
    box.down = true;
    await press(el, "change");
    const retry = () => el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
    await vi.waitFor(() =>
      expect(words(el.shadowRoot!.querySelector(".body"))).toContain(t("floor.read_failed")),
    );
    expect(words(retry())).toBe("Try again");
    expect(el.shadowRoot!.querySelector("[data-booking-change]")).toBeNull();
    expect(refusal(el)).toBe("");
    expect(heading(el)).not.toBe("Change booking");
    box.down = false;
    if (action === "cancel") {
      await press(el, "cancel");
      await vi.waitFor(() => expect(pinWindow(el)).not.toBeNull());
      expect(retry()).toBeNull();
      return;
    }
    const tables = deferred<void>();
    box.tables = tables.promise;
    const button = retry()!;
    button.click();
    await el.updateComplete;
    expect(retry()).toBe(button);
    expect(button.hasAttribute("loading")).toBe(true);
    tables.resolve();
    await vi.waitFor(() => expect(heading(el)).toBe("Change booking"));
    expect(box.writes).toEqual([]);
    expect(retry()).toBeNull();
    expect(refusal(el)).toBe("");
  },
);

it("goes back from Change booking to the facts, sending nothing", async () => {
  const { el, box, closed } = await opened();
  await changing(el);
  await guests(el, 6);
  await press(el, "back");
  await vi.waitFor(() => expect(heading(el)).toBe("Booking"));
  pastEarlyPress();
  await changing(el);
  expect(field(el, "wt-count-row", "partySize").value).toBe(4);
  expect(box.writes).toEqual([]);
  expect(closed).toEqual([]);
});

it("opens the PIN window only after the box refused", async () => {
  const { el, box, closed } = await opened({}, [() => refuse("authorization.not_permitted", 403)]);
  expect(pinWindow(el)).toBeNull();
  await press(el, "cancel");
  await vi.waitFor(() => expect(pinWindow(el)).not.toBeNull());
  expect(pinWindow(el)!.authorizers).toEqual([manager]);
  expect(pinWindow(el)!.reason).toBe("Cancel booking");
  expect(refusal(el)).toBe("");
  const override = { personId: "m1", pin: "1234" };
  send(pinWindow(el)!, "override-confirm", override);
  await vi.waitFor(() => expect(closed).toEqual([true]));
  expect(box.writes.map(({ body }) => body)).toEqual([{}, { override }]);
});

it("a wrong PIN keeps the changes", async () => {
  const { el, box } = await opened({}, [
    () => refuse("authorization.not_permitted", 403),
    () => refuse("pin.invalid", 401),
  ]);
  await changing(el);
  await guests(el, 6);
  await press(el, "save");
  await vi.waitFor(() => expect(pinWindow(el)).not.toBeNull());
  expect(pinWindow(el)!.reason).toBe("Change booking");
  send(pinWindow(el)!, "override-confirm", { personId: "m1", pin: "0000" });
  await vi.waitFor(() =>
    expect(pinWindow(el)!.error).toEqual({ code: "pin.invalid", personId: "m1" }),
  );
  expect(pinWindow(el)!.reason).toBe("Change booking");
  send(pinWindow(el)!, "override-cancel");
  await el.updateComplete;
  expect(pinWindow(el)).toBeNull();
  expect(refusal(el)).toBe("");
  expect(field(el, "wt-count-row", "partySize").value).toBe(6);
  await press(el, "save");
  await vi.waitFor(() => expect(box.writes).toHaveLength(3));
  expect(box.writes.at(-1)!.body).toEqual({ partySize: 6 });
});

it("says the refusal when nobody can approve", async () => {
  const { el, closed } = await opened({}, [() => refuse("authorization.not_permitted", 403)], []);
  await press(el, "cancel");
  await vi.waitFor(() => expect(refusal(el)).not.toBe(""));
  expect(pinWindow(el)).toBeNull();
  await press(el, "results");
  expect(closed).toEqual([false]);
});

it("sends once", async () => {
  let answer!: (response: Response) => void;
  const { el, box, closed } = await opened({}, [
    () => new Promise<Response>((resolve) => (answer = resolve)),
  ]);
  const pressed = button(el, "cancel").shadowRoot!.querySelector("button")!;
  pressed.click();
  pressed.click();
  await el.updateComplete;
  pressed.click();
  expect(box.writes).toHaveLength(1);
  answer(new Response(null, { status: 204 }));
  await vi.waitFor(() => expect(closed).toEqual([true]));
});

it("shows a payment that arrived after the window opened", async () => {
  const { el, box, closed } = await opened({}, [() => refuse("booking.payments_changed")]);
  box.booking = foundBooking({ payments: [waitingDeposit()] });
  await press(el, "cancel");
  await vi.waitFor(() => expect(button(el, "cancel").unavailable).toBe(true));
  expect(box.reads).toBe(2);
  expect(refusal(el)).toBe(
    "This booking's payments changed after they were shown, so that change can't be made.",
  );
  expect(closed).toEqual([]);
  await press(el, "results");
  expect(closed).toEqual([true]);
});

const OVER = "This booking can no longer be changed.";
it.each([
  ["booking.invalid_transition", OVER, true],
  ["booking.not_found", "That booking could not be found.", true],
  ["service_zone.not_allowed", codeMessage("service_zone.not_allowed"), true],
  ["server.internal", codeMessage("server.internal"), true],
  ["no answer", "The box did not answer.", true],
  ["management.request_invalid", codeMessage("management.request_invalid"), false],
])(
  "stays open with the refusal while nothing can be read, and says whether the results may have changed (%s)",
  async (code, said, changed) => {
    const { el, box, closed } = await opened({}, [
      () =>
        code === "no answer" ? Promise.reject(new TypeError("Failed to fetch")) : refuse(code),
    ]);
    box.down = true;
    await press(el, "cancel");
    await vi.waitFor(() => expect(refusal(el)).toBe(said));
    const offered = code !== "booking.invalid_transition";
    expect([button(el, "change") !== null, button(el, "cancel") !== null]).toEqual([
      offered,
      offered,
    ]);
    await press(el, "results");
    expect(closed).toEqual([changed]);
  },
);

it.each([
  ["", "opened"],
  ["cancel", "booking.payments_changed"],
  ["cancel", "booking.invalid_transition"],
  ["save", "booking.payments_changed"],
  ["save", "booking.invalid_transition"],
])(
  "shows a booking somebody else cancelled, with nothing to change (%s %s)",
  async (pressed, code) => {
    const over = { status: "cancelled" };
    const { el, box, closed } = await opened(pressed ? {} : over, [() => refuse(code)]);
    if (pressed) {
      if (pressed === "save") {
        await changing(el);
        await guests(el, 6);
      }
      box.booking = foundBooking(over);
      await press(el, pressed);
    }
    await vi.waitFor(() => expect(refusal(el)).toBe(OVER));
    await vi.waitFor(() => expect(heading(el)).toBe("Booking"));
    expect(words(el.shadowRoot!.querySelector("dl"))).toContain("Marta Ruiz");
    expect([button(el, "change"), button(el, "cancel")]).toEqual([null, null]);
    await press(el, "results");
    expect(closed).toEqual([true]);
  },
);

it("reads a booking again on Retry, and says when it is gone", async () => {
  const answers = [() => refuse("server.internal", 500), () => refuse("booking.not_found", 404)];
  const fetcher = vi.fn<typeof fetch>(async () => answers.shift()!());
  const { el } = await mountWidget<TillFoundBookingDialog>("till-found-booking-dialog", {
    api: new TillApi("", fetcher),
    bookingId: "booking-1",
  });
  const retry = await vi.waitFor(() => {
    const found = el.shadowRoot!.querySelector<HTMLElement>(".first-content-read wt-button");
    expect(found).not.toBeNull();
    return found!;
  });
  expect(words(el.shadowRoot!.querySelector(".first-content-read"))).toContain(
    "The booking could not be loaded.",
  );
  retry.click();
  await vi.waitFor(() => expect(refusal(el)).toBe("That booking could not be found."));
  expect(button(el, "cancel")).toBeNull();
});

it.each([1180, 390])("draws its three buttons in their order at %i px", async (width) => {
  await page.viewport(width, 844);
  const { el } = await opened();
  const boxes = ["results", "cancel", "change"].map((name) =>
    button(el, name).getBoundingClientRect(),
  );
  const row = el.shadowRoot!.querySelector("wt-form-actions")!.getBoundingClientRect();
  const [results, cancel, change] = boxes as [DOMRect, DOMRect, DOMRect];
  if (width === 390) {
    expect(boxes.map((box) => Math.round(box.width))).toEqual(Array(3).fill(Math.round(row.width)));
    expect(results.bottom).toBeLessThan(cancel.top);
    expect(cancel.bottom).toBeLessThan(change.top);
  } else {
    expect(results.left).toBeCloseTo(row.left, 0);
    expect(cancel.left - results.right).toBeLessThan(16);
    expect(change.right).toBeCloseTo(row.right, 0);
    expect(change.left - cancel.right).toBeGreaterThan(48);
  }
});

it.each(["booked", "seated", "completed"])(
  "offers only the waiting balance when %s",
  async (status) => {
    const { el, box } = await opened({
      status,
      payments: [
        waitingDeposit({ left: "7.00" }),
        waitingDeposit({ saleId: "second", left: "3.00" }),
        waitingDeposit({
          saleId: "spent",
          waiting: false,
          left: null,
          usedOn: { table: "Garden" },
        }),
      ],
    });
    expect(Boolean(button(el, "change"))).toBe(status === "booked");
    expect(refusal(el)).toBe("");
    const put = page.getByRole("button", { name: "Put €10.00 on a bill" });
    expect(put.elements()).toHaveLength(1);
    await put.click();
    await expect.element(page.getByRole("button", { name: "A table" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Find a bill" })).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await expect.element(put).toBeVisible();
    expect(box.writes).toEqual([]);
  },
);

it.each(["cancelled", "no_show"])("keeps the payment off the menu when %s", async (status) => {
  await opened({ status, payments: [waitingDeposit()] });
  expect(page.getByRole("button", { name: /Put .* on a bill/ }).elements()).toHaveLength(0);
});

it("keeps a future booking visible without offering its waiting payment", async () => {
  const { el } = await opened({ paymentDay: false, payments: [waitingDeposit()] });
  expect(button(el, "change")).toBeTruthy();
  expect(page.getByRole("button", { name: /Put .* on a bill/ }).elements()).toHaveLength(0);
});

it("leaves the bill holding the payment out of Move's Find a bill results", async () => {
  await import("../screens/till-find-bill-screen.js");
  const { el } = await opened({
    status: "seated",
    payments: [waitingDeposit({ waiting: false, left: null, usedOn: { table: "Garden" } })],
    move: { fromOrderId: "old", fromRevision: 1, payments: [{ saleId: "sale-4", left: "6.00" }] },
  });
  vi.spyOn(el.api, "listTransactions").mockResolvedValue(
    openPage([
      billRow({ workingOrderId: "old", tables: [], label: "Source order" }),
      billRow({ workingOrderId: "other", tables: [], label: "Other order" }),
    ]),
  );
  await page.getByRole("button", { name: "Move €6.00 to another bill" }).click();
  await page.getByRole("button", { name: "Find a bill", exact: true }).click();
  await expect.element(page.getByText("Other order")).toBeVisible();
  expect(page.getByText("Source order").elements()).toHaveLength(0);
});

it("offers the amount still on the bill through the table picker", async () => {
  const payments = [waitingDeposit({ waiting: false, left: null, usedOn: { table: "Garden" } })];
  const move = {
    fromOrderId: "old",
    fromRevision: 1,
    payments: [{ saleId: "sale-4", left: "6.00" }],
  };
  const { el, box } = await opened({ status: "seated", payments, move }, [
    () => refuse("working_order.out_of_date"),
  ]);
  const { table, party } = await import("../../test/draft-app-fixture.js");
  const source = party({ openingBillId: "old" });
  el.floor = { tables: [table("t4", "Garden", source)] };
  const bills = [partyBillOf("v1", "old"), partyBillOf("v1", "other", 2)];
  vi.spyOn(el.api, "getPartyBills").mockResolvedValue(bills);
  vi.spyOn(el.api, "readCurrentOrders").mockResolvedValue(sentCurrent());
  await page.getByRole("button", { name: "Move €6.00 to another bill" }).click();
  await expect.element(page.getByRole("button", { name: "A table" })).toBeVisible();
  await page.getByRole("button", { name: "A table" }).click();
  await expect.element(page.getByText("No results")).toBeVisible();
  el.floor = { tables: [table("t4", "Garden", { ...source, billCount: 2 })] };
  await page.getByRole("button", { name: /Garden/ }).click();
  await expect.element(page.getByText("Bill 2")).toBeVisible();
  expect(page.getByText("Bill 1").elements()).toHaveLength(0);
  box.booking = foundBooking({ ...box.booking, move: { ...move, fromRevision: 2 } });
  await page.getByText("Bill 2").click();
  await expect.poll(() => box.reads).toBe(2);
  await page.getByRole("button", { name: "Move €6.00 to another bill" }).click();
  await page.getByRole("button", { name: "A table" }).click();
  await page.getByRole("button", { name: /Garden/ }).click();
  await page.getByText("Bill 2").click();
  await expect.poll(() => box.writes[1]?.body.fromRevision).toBe(2);
});

it("shows when the bill was paid without offering Move", async () => {
  const usedOn = { table: "Garden", paidTime: "14:40" };
  const payments = [waitingDeposit({ waiting: false, left: null, usedOn })];
  const { el } = await opened({ status: "completed", payments });
  expect(words(el.shadowRoot!.querySelector(".body"))).toContain(
    "Used on Garden's bill · Paid 14:40",
  );
  expect(el.shadowRoot!.querySelector("till-booking-payment-choice")).toBeNull();
});
