import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { TillApi } from "../api/client.js";
import type { FoundBooking } from "../api/find-bill-types.js";
import { foundBooking, json, waitingDeposit } from "../../test/find-bill-fixtures.js";
import { setLocale } from "../i18n/t.js";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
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
  const box = { booking: foundBooking(booking), reads: 0, writes: [] as Write[] };
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    const path = new URL(String(url), location.origin).pathname;
    if (path === "/api/tables/state")
      return json([
        { id: "table-3", label: "Terrace 3" },
        { id: "table-5", label: "Terrace 5" },
      ]);
    if (init?.method === "GET") {
      box.reads++;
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
    "Deposit: Receipt S/4 · €40.00 · 7 Dec 2026",
  );
  expect(el.shadowRoot!.querySelector("a")).toBeNull();
  cleanupWidgets();
  const bare = await opened({ contactPhone: null, tableId: null, tableName: null, notes: null });
  expect([...bare.el.shadowRoot!.querySelectorAll("dt")].map(words)).toEqual([
    "Name",
    "Date",
    "Time",
    "Guests",
  ]);
});

it.each([
  ["en-GB", "deposit", "This booking has a €40.00 deposit."],
  ["en-GB", "advance", "This booking has a €40.00 advance payment."],
  ["en-GB", "both", "This booking has €60.00 paid."],
  ["es-ES", "deposit", "Esta reserva tiene una señal de 40,00 €."],
  ["es-ES", "advance", "Esta reserva tiene un pago a cuenta de 40,00 €."],
  ["es-ES", "both", "Esta reserva tiene 60,00 € pagados."],
  ["ca-ES", "deposit", "Aquesta reserva té un senyal de 40,00 €."],
  ["ca-ES", "advance", "Aquesta reserva té un pagament a compte de 40,00 €."],
  ["ca-ES", "both", "Aquesta reserva té 60,00 € pagats."],
  ["ca-ES-valencia", "deposit", "Esta reserva té un senyal de 40,00 €."],
  ["ca-ES-valencia", "advance", "Esta reserva té un pagament a compte de 40,00 €."],
  ["ca-ES-valencia", "both", "Esta reserva té 60,00 € pagats."],
  ["gl-ES", "deposit", "Esta reserva ten un sinal de 40,00 €."],
  ["gl-ES", "advance", "Esta reserva ten un pagamento a conta de 40,00 €."],
  ["gl-ES", "both", "Esta reserva ten 60,00 € pagados."],
])(
  "greys Cancel booking with a deposit and says why on a press (%s, %s)",
  async (locale, paid, said) => {
    setLocale(locale);
    const { el, box } = await opened({
      payments: [
        waitingDeposit({ purpose: paid === "advance" ? "advance" : "deposit" }),
        ...(paid === "both"
          ? [waitingDeposit({ purpose: "advance", total: "25.00", left: "20.00" })]
          : []),
      ],
    });
    expect(button(el, "cancel").unavailable).toBe(true);
    expect(refusal(el)).toBe("");
    await press(el, "cancel");
    expect(String(refusal(el)).replace(/\s/g, " ")).toBe(said);
    expect(box.writes).toEqual([]);
  },
);

it("cancels a booking whose payments were used, kept or refunded", async () => {
  const over = { waiting: false, left: null };
  const { el, box, closed } = await opened({
    payments: [
      waitingDeposit({ ...over, usedOn: { table: "Terrace 3" } }),
      waitingDeposit({ ...over, outcome: { kind: "kept", on: "2026-12-14" } }),
      waitingDeposit({ ...over, outcome: { kind: "given_back", on: "2026-12-14" } }),
    ],
  });
  expect(button(el, "cancel").unavailable).toBe(false);
  await press(el, "cancel");
  await vi.waitFor(() => expect(closed).toEqual([true]));
  expect(box.writes).toEqual([
    { method: "POST", path: "/api/bookings/booking-1/cancel", body: {} },
  ]);
});

it("sends only what changed, and offers this device's tables or none", async () => {
  const { el, box, closed } = await opened();
  await changing(el);
  expect(field(el, "wt-count-row", "partySize")).toMatchObject({ value: 4, min: 1, max: 999 });
  expect(field(el, "wt-input", "bookingDate").value).toBe("2027-01-09");
  expect(field(el, "wt-input", "bookingTime").value).toBe("21:00");
  const table = field(el, "wt-combobox", "tableId");
  expect(table.options.map(({ label }) => label)).toEqual(["No table", "Terrace 3", "Terrace 5"]);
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
      body: { partySize: 6, bookingTime: "20:30", tableId: null },
    },
  ]);
});

it("holds Save while the date is missing, and says so at the field", async () => {
  const { el } = await opened();
  await changing(el);
  send(field(el, "wt-input", "bookingDate"), "wt-change", { value: "" });
  await el.updateComplete;
  expect(button(el, "save").disabled).toBe(true);
  expect(field(el, "wt-input", "bookingDate").error).toBe("Enter a date");
});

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
  send(pinWindow(el)!, "override-confirm", { personId: "m1", pin: "0000" });
  await vi.waitFor(() =>
    expect(pinWindow(el)!.error).toEqual({ code: "pin.invalid", personId: "m1" }),
  );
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
  const { el } = await opened({}, [() => refuse("authorization.not_permitted", 403)], []);
  await press(el, "cancel");
  await vi.waitFor(() => expect(refusal(el)).not.toBe(""));
  expect(pinWindow(el)).toBeNull();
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
});

it.each([
  ["en-GB", "booking.invalid_transition", "This booking can no longer be changed."],
  ["es-ES", "booking.invalid_transition", "Esta reserva ya no se puede cambiar."],
  ["ca-ES", "booking.invalid_transition", "Aquesta reserva ja no es pot canviar."],
  ["ca-ES-valencia", "booking.invalid_transition", "Esta reserva ja no es pot canviar."],
  ["gl-ES", "booking.invalid_transition", "Xa non se pode cambiar esta reserva."],
  ["en-GB", "booking.not_found", "That booking could not be found."],
  ["es-ES", "booking.not_found", "No se ha encontrado esa reserva."],
  ["ca-ES", "booking.not_found", "No s’ha trobat aquesta reserva."],
  ["ca-ES-valencia", "booking.not_found", "No s’ha trobat esta reserva."],
  ["gl-ES", "booking.not_found", "Non se atopou esa reserva."],
])("stays open with the refusal, then has the results read again (%s, %s)", async (...row) => {
  const [locale, code, said] = row;
  setLocale(locale);
  const { el, closed } = await opened({}, [() => refuse(code)]);
  await press(el, "cancel");
  await vi.waitFor(() => expect(refusal(el)).toBe(said));
  await press(el, "results");
  await vi.waitFor(() => expect(closed).toEqual([true]));
});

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
    expect(change.left - cancel.right).toBeGreaterThan(100);
  }
});
