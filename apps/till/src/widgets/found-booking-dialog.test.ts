import { bookingWords } from "@waitron/ui/src/i18n/booking-payment-strings.js";
import { actionSheetPart, chooseOption, frames, slidIn } from "@waitron/ui/src/test-helpers.js";
import {
  BAR_PRINTER,
  roleOf,
  devicesWith,
  SECOND_READER,
  twoReaderEquipment,
} from "../../test/pay-equipment-fixtures.js";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { formatMoney } from "@waitron/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { deferred } from "../../test/clock-app.js";
import { stalledRead } from "../../test/stalled-read.js";
import { TillApi } from "../api/client.js";
import type { FoundBooking } from "../api/find-bill-types.js";
import { foundBooking, json, waitingDeposit } from "../../test/find-bill-fixtures.js";
import { codeMessage } from "../i18n/codes.js";
import { fill, setLocale, t } from "../i18n/t.js";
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
  const box = {
    booking: foundBooking(booking),
    drawers: [{ id: "bar", name: "Bar" }] as { id: string; name: string }[] | null,
    permissions: [] as string[],
    reads: 0,
    down: false,
    stallBill: false,
    drawerRead: undefined as Promise<Response> | undefined,
    tables: Promise.resolve(),
    writes: [] as Write[],
  };
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    const path = new URL(String(url), location.origin).pathname;
    if (path.startsWith("/api/sales/") && path.endsWith("/receipt"))
      return json({ status: "done", printerName: "Bar" });
    if (path.startsWith("/api/sales/") && path.endsWith("/deliveries"))
      return json({ current: { medium: "email", status: "sent", designation: "original" } });
    if (path === "/api/adjustment-approvers") {
      box.permissions = new URL(String(url), location.origin).searchParams.getAll("permission");
      return json([manager]);
    }
    if (path === "/api/refund-drawers") return box.drawerRead ?? json({ drawers: box.drawers });
    if (path === "/api/invoice-corrections/c")
      return json({ state: "filed", receiptPrint: { status: "failed" } });
    if (path === "/api/address-lookup") return json({ available: false });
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
    if (path === "/api/working-orders/bill/payments")
      return json({ payments: [{ submissionId: "attempt", state: "declined" }] });
    const sent = box.writes[0]?.body?.submissionId;
    if (path === `/api/working-orders/${sent}/payments`) {
      if (box.stallBill) return stalledRead(init?.signal);
      return json({
        payments: box.booking.payments.map(() => ({ submissionId: sent, state: "received" })),
      });
    }
    if (init?.method === "GET") {
      box.reads++;
      if (box.down) return refuse("server.internal", 500);
      return json({ booking: box.booking, authorizers, emailAvailable: true });
    }
    box.writes.push({
      method: init!.method!,
      path,
      body: JSON.parse(String(init!.body ?? "null")),
    });
    return (await answers.shift()?.()) ?? new Response(null, { status: 204 });
  });
  const { el } = await mountWidget<TillFoundBookingDialog>("till-found-booking-dialog", {
    api: new TillApi("", fetcher),
    timeZone: "Europe/Madrid",
    bookingId: "booking-1",
    ...(booking.payments?.some((p) => p.originalCard) && {
      devices: {
        ...devicesWith(twoReaderEquipment(null)),
        active: vi.fn(),
        capabilities: ["integrated-card-payment"],
      },
    }),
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
  const bare = await opened({ contactPhone: null, tableId: null, tableName: null, notes: null });
  expect([...bare.el.shadowRoot!.querySelectorAll("dt")].map(words)).toEqual([
    "Name",
    "Date",
    "Time",
    "Guests",
  ]);
});

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
  "Cancel asks about €60 left and Back sends nothing in %s",
  async (locale) => {
    setLocale(locale);
    const payments = [
      waitingDeposit(),
      waitingDeposit({ saleId: "second", invoiceNumber: "S/5", total: "25.00", left: "20.00" }),
    ];
    const { el, box, closed } = await opened({ payments });
    expect(button(el, "cancel").unavailable).toBe(false);
    await press(el, "cancel");
    const amount = formatMoney("60.00", locale);
    const name = box.booking.contactName;
    const copy = bookingWords(locale);
    expect(heading(el)).toBe(fill(copy["payment.cancel_heading"], { name }));
    expect(el.shadowRoot!.querySelector("p")!.textContent).toBe(
      fill(copy["payment.paid_advance_left"], {
        name,
        paid: formatMoney("65.00", locale),
        left: amount,
      }),
    );
    expect(button(el, "keep").textContent).toBe(fill(copy["payment.keep"], { amount }));
    expect(button(el, "refund").textContent).toBe(fill(copy["payment.refund_choice"], { amount }));
    expect(button(el, "refund").closest(".body")).not.toBeNull();
    expect(button(el, "back").slot).toBe("cancel");
    const bounds = (name: string) => button(el, name).getBoundingClientRect();
    expect(bounds("keep").bottom).toBeLessThan(bounds("refund").top);
    expect(bounds("refund").bottom).toBeLessThan(bounds("back").top);
    await press(el, "back");
    expect(heading(el)).toBe(t("found_booking.title"));
    expect(box.writes).toEqual([]);
    expect(closed).toEqual([]);
  },
);

it("moves focus through Cancel and back to the action that opened each step", async () => {
  const { el } = await opened({ payments: [waitingDeposit()] });
  await press(el, "cancel");
  await press(el, "refund");
  await vi.waitFor(() => expect(button(el, "confirm")).toBeTruthy());
  expect(el.shadowRoot!.activeElement?.getAttribute("data-way")).toBe("outside_waitron");
  await press(el, "back");
  expect(el.shadowRoot!.activeElement).toBe(button(el, "refund"));
  await press(el, "back");
  expect(el.shadowRoot!.activeElement).toBe(button(el, "cancel"));
});

const pendingDeposit = (amount: string, saleId = "r") =>
  waitingDeposit({ saleId, place: "card", pendingRefund: { id: saleId, amount } });
const cancel = () => new Response(null, { status: 204 });
const done = () => json({ state: "completed", filedCorrection: true });
const pending = () => json({ state: "pending" });

it.each(["completed", "failed"])("checks only the unanswered refund until %s", async (state) => {
  const second = { ...pendingDeposit("20.00", "1"), left: "20.00", total: "20.00" };
  const payments = [pendingDeposit("40.00", "0"), second];
  const last = state === "completed" ? done : () => json({ state });
  const { el, box } = await opened({ payments }, [cancel, done, pending, last]);
  await press(el, "cancel");
  await expect.element(page.getByText("€60.00 still waiting")).toBeVisible();
  await press(el, "check");
  await expect.element(page.getByText("€20.00 still waiting")).toBeVisible();
  expect(el.shadowRoot!.querySelector("[data-completed]")).toBeNull();
  await press(el, "check");
  if (state === "completed") await vi.waitFor(() => expect(heading(el)).toBe("Refunded"));
  else {
    await vi.waitFor(() => expect(heading(el)).toBe("Partly refunded"));
    expect(words(el.shadowRoot!.querySelector("[data-outcome]"))).toContain("€40.00 refunded");
    expect(refusal(el)).toContain("€20.00 · ");
    expect(el.shadowRoot!.querySelector("[data-completed]")).toBeNull();
  }
  expect(box.writes.slice(1).map((w) => w.path)).toEqual(
    ["0", "1", "1"].map((id) => `/api/tender-refunds/${id}/retry`),
  );
});

it("cancels without a second payout when the whole advance is being refunded", async () => {
  const { el, box, closed } = await opened({ payments: [pendingDeposit("40.00")] }, [
    cancel,
    () => json({ state: "completed" }),
  ]);
  await press(el, "cancel");
  await vi.waitFor(() => expect(heading(el)).toBe("Refund waiting"));
  expect(words(el.shadowRoot!.querySelector("[data-outcome]"))).toContain("€40.00 still waiting");
  expect(button(el, "check")).toBeTruthy();
  await press(el, "check");
  await vi.waitFor(() => expect(heading(el)).toBe("Refunded"));
  expect(el.shadowRoot!.querySelector("[data-completed]")).toBeNull();
  await press(el, "results");
  await vi.waitFor(() => expect(closed).toEqual([true]));
  expect(box.writes).toEqual([
    { method: "POST", path: "/api/bookings/booking-1/cancel", body: {} },
    { method: "POST", path: "/api/tender-refunds/r/retry", body: {} },
  ]);
});

it("checks a partial card refund before offering Keep or Refund on the remaining balance", async () => {
  const { el, box } = await opened({ payments: [pendingDeposit("10.00")] }, [done]);
  await press(el, "cancel");
  expect(heading(el)).toBe("Refund waiting");
  expect(button(el, "keep")).toBeNull();
  expect(button(el, "refund")).toBeNull();
  expect(words(el.shadowRoot!.querySelector(".body"))).toContain(
    "€10.00 is waiting for the card company's answer.",
  );
  box.down = true;
  await press(el, "check");
  await vi.waitFor(() => expect(refusal(el)).toBeTruthy());
  expect(heading(el)).toBe("Refund waiting");
  expect(words(el.shadowRoot!.querySelector(".body"))).toContain("€10.00 still waiting");
  box.down = false;
  box.booking.payments = [waitingDeposit({ place: "card", left: "30.00", cardReturns: ["10.00"] })];
  await press(el, "check");
  await vi.waitFor(() => expect(words(button(el, "keep"))).toContain("€30.00"));
  expect(words(button(el, "refund"))).toContain("€30.00");
  expect(box.writes).toEqual([{ method: "POST", path: "/api/tender-refunds/r/retry", body: {} }]);
});

it("focuses each missing refund choice and dims Confirm until answered", async () => {
  const { el, box } = await opened({ payments: [waitingDeposit({ place: "card" })] });
  box.drawers = [
    { id: "north", name: "North" },
    { id: "south", name: "South" },
  ];
  await press(el, "cancel");
  await press(el, "refund");
  await vi.waitFor(() => expect(button(el, "confirm")).toBeTruthy());
  for (const selector of ["wt-choice-tile", "wt-combobox"]) {
    button(el, "confirm").focus();
    await press(el, "confirm");
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector(selector));
    expect(button(el, "confirm").unavailable).toBe(true);
    if (selector === "wt-choice-tile") await page.getByText("Cash", { exact: true }).click();
  }
  expect(box.writes).toHaveLength(0);
  send(field(el, "wt-combobox", "drawer"), "wt-change", { value: "north" });
  await el.updateComplete;
  expect(button(el, "confirm").unavailable).toBe(false);
});

it.each(["keep", "confirm"])("shows progress on %s until the box answers", async (action) => {
  const reply = deferred<Response>();
  const { el } = await opened({ payments: [waitingDeposit()] }, [() => reply.promise]);
  await press(el, "cancel");
  if (action === "confirm") await press(el, "refund");
  await vi.waitFor(() => expect(button(el, action)).toBeTruthy());
  const label = words(button(el, action));
  await press(el, action);
  expect(button(el, action).loading).toBe(true);
  expect(words(button(el, action))).toBe(label);
  reply.resolve(refuse("server.internal", 500));
  await vi.waitFor(() => expect(button(el, action).loading).toBe(false));
});

it.each(["refund", "correct"])(
  "shows a missing receipt after %s without offering another cancellation",
  async (action) => {
    const payment =
      action === "refund"
        ? waitingDeposit()
        : {
            ...waitingDeposit({ waiting: false, left: null, place: "card" }),
            correctionDue: [{ amount: "40.00", on: "2026-06-02" }],
          };
    const { el, box, closed } = await opened({ payments: [payment] }, [
      () => json({ receiptFailed: true }),
    ]);
    await press(el, "cancel");
    if (action === "refund") {
      await press(el, "refund");
      await vi.waitFor(() => expect(button(el, "confirm")).toBeTruthy());
      await press(el, "confirm");
    }
    await vi.waitFor(() => expect(refusal(el)).toBe("Receipt could not print"));
    expect(heading(el)).toBe(action === "refund" ? "Refunded" : "Booking cancelled");
    await press(el, "results");
    await vi.waitFor(() => expect(closed).toEqual([true]));
    expect(box.writes).toHaveLength(1);
  },
);

it("sends the assigned drawer without asking for it", async () => {
  const { el, box } = await opened({ payments: [waitingDeposit({ place: "card" })] });
  box.drawers = null;
  el.devices = {
    ...devicesWith({
      drawerPrinterId: BAR_PRINTER.id,
      roles: [roleOf("cash_drawer", BAR_PRINTER, [BAR_PRINTER])],
    }),
    active: vi.fn(),
    capabilities: ["open-cash-drawer", "take-cash"],
  };
  await press(el, "cancel");
  await press(el, "refund");
  await page.getByText("Cash", { exact: true }).click();
  expect(field(el, "wt-combobox", "drawer")).toBeNull();
  await press(el, "confirm");
  await vi.waitFor(() => expect(box.writes[0]?.body.place).toBe(BAR_PRINTER.id));
});

it("opens while loading and retries a failed drawer read with cash unavailable", async () => {
  const { el, box } = await opened({ payments: [waitingDeposit({ place: "card" })] });
  const read = deferred<Response>();
  box.drawerRead = read.promise;
  await press(el, "cancel");
  const root = el.shadowRoot!;
  const width = () =>
    root.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!.offsetWidth;
  const before = width();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    await press(el, "refund");
    expect(before).toBeGreaterThan(0);
    expect(width()).toBe(before);
    expect(button(el, "back")).toBeVisible();
    expect(root.querySelector("wt-placeholder")).toBeNull();
    await vi.advanceTimersByTimeAsync(300);
    expect(root.querySelector("wt-placeholder")!.clientHeight).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(4700);
    const shape = root.querySelector("wt-placeholder")!.getBoundingClientRect();
    const notice = root.querySelector('[data-stage="waiting"]')!.getBoundingClientRect();
    expect(notice.top - shape.bottom).toBeCloseTo(8);
  } finally {
    vi.useRealTimers();
  }
  read.resolve(refuse("server.internal", 500));
  await expect.element(page.getByText("The drawers could not be loaded.")).toBeVisible();
  expect(width()).toBe(before);
  expect(button(el, "back")).toBeVisible();
  expect(button(el, "confirm")).toBeNull();
  const offline = deferred<Response>();
  box.drawerRead = offline.promise;
  await page.getByText("Try again").click();
  offline.reject(new TypeError("disconnected"));
  await vi.waitFor(() =>
    expect(words(root.querySelector("[role=alert]"))).toContain("Can't reach the box."),
  );
  box.drawerRead = undefined;
  box.drawers = null;
  await page.getByText("Try again").click();
  await vi.waitFor(() =>
    expect(words(el.shadowRoot!.querySelector("[data-way-reason]"))).toBe(
      t("refund_payout.no_drawer"),
    ),
  );
  expect(el.shadowRoot!.querySelector('[data-way="cash"]')!.hasAttribute("disabled")).toBe(true);
  await press(el, "confirm");
  await vi.waitFor(() => expect(box.writes[0]?.body.place).toBe("outside_waitron"));
});

it("reads the new choices on returning to Refund and clears a lost drawer", async () => {
  const { el, box } = await opened({ payments: [waitingDeposit({ place: "card" })] }, [
    () => refuse("drawer.assignment_changed"),
  ]);
  await press(el, "cancel");
  await press(el, "refund");
  await page.getByText("Cash", { exact: true }).click();
  await press(el, "back");
  box.drawers = [{ id: "terrace", name: "Terrace" }];
  await press(el, "refund");
  await page.getByText("Cash", { exact: true }).click();
  expect(field(el, "wt-combobox", "drawer").value).toBe("terrace");
  box.drawers = [{ id: "bar", name: "Bar" }];
  await press(el, "confirm");
  await vi.waitFor(() => expect(box.writes[0]?.body.place).toBe("terrace"));
  const drawer = () => field(el, "wt-combobox", "drawer");
  await vi.waitFor(() => expect(drawer()?.error).toBe(t("give_back.drawer_unavailable")));
  expect(drawer().value).toBe("");
  expect(drawer().options.map((o) => o.value)).toEqual(["bar"]);
  expect(el.shadowRoot!.activeElement).toBe(drawer());
});

it("keeps the drawer refusal after retrying a failed refresh with no choices left", async () => {
  const { el, box } = await opened({ payments: [waitingDeposit({ place: "card" })] }, [
    () => refuse("drawer.assignment_changed"),
  ]);
  await press(el, "cancel");
  await press(el, "refund");
  await page.getByText("Cash", { exact: true }).click();
  box.drawerRead = Promise.resolve(refuse("server.internal", 500));
  await press(el, "confirm");
  await expect.element(page.getByText("The drawers could not be loaded.")).toBeVisible();
  box.drawerRead = undefined;
  box.drawers = [];
  await page.getByText("Try again").click();
  await vi.waitFor(() => expect(refusal(el)).toBe(t("give_back.drawer_unavailable")));
  expect(words(button(el, "confirm"))).toBe("Cancel and record refund");
});

it("asks only managers who can correct and refund, naming the amount in the PIN window", async () => {
  const { el, box } = await opened(
    { payments: [waitingDeposit({ left: "30.00", place: "card" })] },
    [() => refuse("authorization.not_permitted", 403), () => refuse("pin.invalid", 401)],
    [manager, { personId: "m2", displayName: "Bookings only" }],
  );
  await press(el, "cancel");
  await press(el, "refund");
  await page.getByText("Cash", { exact: true }).click();
  await press(el, "confirm");
  await vi.waitFor(() => expect(pinWindow(el)).not.toBeNull());
  expect(pinWindow(el)!.authorizers).toEqual([manager]);
  expect(box.permissions.sort()).toEqual(["booking.manage", "sale.rectify", "sale.refund"]);
  expect(pinWindow(el)!.reason).toBe("Cancel and refund €30.00");
  send(pinWindow(el)!, "override-confirm", { personId: "m1", pin: "0000" });
  await vi.waitFor(() =>
    expect(pinWindow(el)?.error).toEqual({ code: "pin.invalid", personId: "m1" }),
  );
  expect(pinWindow(el)!.authorizers).toEqual([manager]);
});

it("asks for correction rights without refund rights when all the money went back", async () => {
  const payment = waitingDeposit({ waiting: false, left: null, place: "card" });
  const { el, box } = await opened(
    { payments: [{ ...payment, correctionDue: [{ amount: "40.00", on: "2026-06-02" }] }] },
    [() => refuse("authorization.not_permitted", 403)],
  );
  await press(el, "cancel");
  await vi.waitFor(() => expect(pinWindow(el)).not.toBeNull());
  expect(box.permissions.sort()).toEqual(["booking.manage", "sale.rectify"]);
  expect(pinWindow(el)!.reason).toBe("Cancel booking");
});

it("keeps only the balance the approver saw", async () => {
  const { el, box, closed } = await opened(
    { payments: [waitingDeposit({ left: "30.00", place: "card" })] },
    [() => refuse("authorization.not_permitted", 403)],
  );
  await press(el, "cancel");
  await press(el, "keep");
  await vi.waitFor(() => expect(pinWindow(el)).not.toBeNull());
  expect(box.permissions.sort()).toEqual(["booking.manage", "sale.rectify"]);
  expect(pinWindow(el)!.reason).toBe(words(button(el, "keep")));
  const override = { personId: "m1", pin: "1234" };
  send(pinWindow(el)!, "override-confirm", override);
  await vi.waitFor(() => expect(closed).toEqual([true]));
  const body = {
    deposit: "keep",
    payments: [{ saleId: "advance-4", invoiceNumber: "S/4", amount: "30.00" }],
  };
  expect(box.writes.map((w) => w.body)).toEqual([body, { ...body, override }]);
});

it("warns only about a possible refund when the box loses the answer", async () => {
  const lost = () => Promise.reject(new TypeError("disconnected"));
  const { el, closed } = await opened(
    { payments: [waitingDeposit({ place: "outside_waitron" })] },
    [lost, lost],
  );
  await press(el, "cancel");
  await press(el, "keep");
  await vi.waitFor(() => expect(refusal(el)).toBe(t("deferred_close.unanswered")));
  await press(el, "refund");
  await vi.waitFor(() => expect(button(el, "confirm")).not.toBeNull());
  await press(el, "confirm");
  await vi.waitFor(() => expect(refusal(el)).toBe(t("bill_refund.unconfirmed")));
  expect(closed).toEqual([]);
});

it.each(["cash", "outside_waitron"])(
  "refunds the remaining advance via %s and returns to Bills",
  async (place) => {
    const { el, box, closed } = await opened({
      payments: [waitingDeposit({ left: "30.00", place: "card" })],
    });
    await press(el, "cancel");
    await press(el, "refund");
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelectorAll("wt-choice-tile")).toHaveLength(2),
    );
    await page.getByText(place === "cash" ? "Cash" : "Outside Waitron", { exact: true }).click();
    expect(words(button(el, "confirm"))).toBe(
      place === "cash" ? "Cancel and refund €30.00" : "Cancel and record refund",
    );
    expect(heading(el)).toBe("Cancel Marta Ruiz's booking?");
    expect(words(el.shadowRoot!.querySelector("p"))).toBe("Refund €30.00 to Marta Ruiz.");
    expect(button(el, "back").slot).toBe("cancel");
    if (place !== "cash") send(field(el, "wt-input", "note"), "wt-change", { value: "  bank  " });
    await press(el, "confirm");
    await vi.waitFor(() => expect(heading(el)).toBe("Refunded"));
    expect(words(el.shadowRoot!.querySelector("[data-outcome]"))).toContain(
      place === "cash"
        ? "€30.00 refunded in cash Give the customer €30.00 in cash. Booking cancelled"
        : "€30.00 refunded outside Waitron Booking cancelled",
    );
    expect(button(el, "results").variant).toBe("secondary");
    expect(button(el, "results").slot).toBe("cancel");
    expect(el.shadowRoot!.querySelector("[data-outcome]")!.closest(".body")).not.toBeNull();
    expect(words(el.shadowRoot!.querySelector("[data-outcome] p:not(.now)"))).toBe(
      "Booking cancelled",
    );
    expect(box.writes.map((w) => w.body)).toEqual([
      {
        deposit: "give_back",
        payments: [{ saleId: "advance-4", invoiceNumber: "S/4", amount: "30.00" }],
        ...(place === "cash" ? { place: "bar" } : { place, note: "bank" }),
      },
    ]);
    expect(closed).toEqual([]);
    await press(el, "results");
    expect(closed).toEqual([true]);
  },
);

it("focuses the refund result and gives Bills a full row on a Basque phone", async () => {
  await page.viewport(390, 844);
  setLocale("eu-ES");
  const { el } = await opened({ payments: [waitingDeposit({ place: "outside_waitron" })] });
  await press(el, "cancel");
  await press(el, "refund");
  await vi.waitFor(() => expect(button(el, "confirm")).not.toBeNull());
  await press(el, "confirm");
  const result = () => el.shadowRoot!.querySelector("[data-outcome]");
  await vi.waitFor(() => expect(result()).not.toBeNull());
  expect(button(el, "results").closest("wt-form-actions")!.stacked).toBe(true);
  expect(words(result())).toContain(t("found_booking.cancelled"));
  expect(el.shadowRoot!.activeElement === result()).toBe(true);
});

it("cancels a fully returned advance without a payout choice and shows a filing refusal", async () => {
  const payment = waitingDeposit({ waiting: false, left: null, place: "card" });
  const { el, box, closed } = await opened(
    {
      payments: [{ ...payment, correctionDue: [{ amount: "40.00", on: "2026-06-02" }] }],
    },
    [() => refuse("clock.unconfirmed")],
  );
  await press(el, "cancel");
  await vi.waitFor(() => expect(refusal(el)).toBe(codeMessage("clock.unconfirmed")));
  expect(closed).toEqual([]);
  await press(el, "cancel");
  await vi.waitFor(() => expect(closed).toEqual([true]));
  expect(box.writes.map((w) => w.body)).toEqual([{ payments: [] }, { payments: [] }]);
});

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

it("sends only what changed, the date with a new time, and offers this device's tables or none", async () => {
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

it("refreshes the booking and names the earlier card refund before another payout", async () => {
  const payment = waitingDeposit({ place: "card" });
  const { el, box, closed } = await opened({ payments: [payment] }, [
    () =>
      json(
        { error: { code: "bill.refund_confirmed", params: { provider: "sumup", money: "10.00" } } },
        409,
      ),
  ]);
  await press(el, "cancel");
  await press(el, "refund");
  await page.getByText("Cash", { exact: true }).click();
  box.booking = foundBooking({ payments: [{ ...payment, left: "30.00" }] });
  await press(el, "confirm");
  await vi.waitFor(() => expect(box.reads).toBe(2));
  expect(refusal(el)).toBe("SumUp confirmed the refund of €10.00.");
  await press(el, "cancel");
  expect(button(el, "refund").textContent).toContain("€30.00");
  expect(box.writes).toHaveLength(1);
  await press(el, "back");
  await press(el, "results");
  expect(closed).toEqual([true]);
});

it("shows a payment that arrived after the window opened", async () => {
  const { el, box, closed } = await opened({}, [() => refuse("booking.payments_changed")]);
  box.booking = foundBooking({ payments: [waitingDeposit()] });
  await press(el, "cancel");
  await vi.waitFor(() => expect(box.reads).toBe(2));
  expect(button(el, "cancel").unavailable).toBe(false);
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
    expect(page.getByRole("button", { name: "Find a bill" }).elements()).toHaveLength(0);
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

const pendingAdvance = {
  billId: "bill",
  submissionId: "attempt",
  amount: "10.00",
  createdAt: "2026-12-26T23:10:00Z",
};

it("checks an unanswered advance instead of cancelling the booking or charging again", async () => {
  const { el, box } = await opened(
    {
      pendingReaderPayment: pendingAdvance,
    },
    [() => json({ billId: "bill" })],
  );
  expect(button(el, "cancel").unavailable).toBe(true);
  await press(el, "cancel");
  expect(refusal(el)).toBe("The earlier card payment of €10.00 has no answer yet.");
  expect(words(el.shadowRoot!.querySelector('[part="booking-payment-line"]'))).toContain(
    "Advance payment: €10.00 · card · 27 Dec 2026",
  );
  expect(words(el.shadowRoot!.querySelector(".body"))).toContain("No answer yet");
  box.booking = foundBooking();
  await page.getByRole("button", { name: "Check again" }).click();
  await vi.waitFor(() => expect(button(el, "cancel").unavailable).toBe(false));
  expect(refusal(el)).toBe(t("bill_pay.card_declined"));
  expect(el.shadowRoot!.querySelector("wt-menu-row")).toBeNull();
  expect(box.writes).toEqual([
    { method: "POST", path: "/api/working-orders/bill/payments/attempt/check", body: null },
  ]);
});

it("releases Check again when the reader check gets no reply", async () => {
  const { el } = await opened({
    pendingReaderPayment: pendingAdvance,
  });
  vi.spyOn(el.api, "checkBillReaderPayment").mockImplementation(
    (_id, _submission, options) =>
      new Promise((_, reject) =>
        options?.signal?.addEventListener("abort", () =>
          reject(new DOMException("", "AbortError")),
        ),
      ),
  );
  const row = el.shadowRoot!.querySelector("wt-menu-row")!;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    row.shadowRoot!.querySelector("button")!.click();
    await el.updateComplete;
    expect(row.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(150_001);
    expect(row.disabled).toBe(false);
    expect(refusal(el)).toBe(t("deferred_close.unanswered"));
  } finally {
    vi.useRealTimers();
  }
});

it("keeps Check again available when the refreshed booking cannot be read", async () => {
  const { el, box } = await opened(
    {
      pendingReaderPayment: pendingAdvance,
    },
    [() => json({ outcome: "pending" })],
  );
  box.down = true;
  await page.getByRole("button", { name: "Check again" }).click();
  await vi.waitFor(() => expect(refusal(el)).toBe(codeMessage("server.internal")));
  expect(button(el, "cancel").unavailable).toBe(true);
  expect(el.shadowRoot!.querySelector("wt-menu-row")!.disabled).toBe(false);
});

it("reviews a booking advance without a meal total and keeps the amount on Back", async () => {
  const { el, box } = await opened();
  const root = el.shadowRoot!;
  const take = () => root.querySelector("wt-menu-row");
  expect(take()).toBeNull();
  const active = vi.fn();
  el.devices = { ...devicesWith(twoReaderEquipment(SECOND_READER)), active };
  await el.updateComplete;
  expect(take()).toBeNull();
  el.devices = { ...el.devices, capabilities: ["integrated-card-payment", "print-receipt"] };
  await el.updateComplete;
  expect(take()?.label).toBe("Take card payment");
  expect(take()?.chevron).toBe(true);
  take()!.shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  const pay = () =>
    root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-amount-continue]")!;
  expect(root.querySelector("[data-amount-receipt], [data-amount-remainder]")).toBeNull();
  expect(pay().disabled).toBe(false);
  pay().shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  expect(pay().disabled).toBe(true);
  send(root.querySelector("till-numeric-pad")!, "wt-change", { value: "10" });
  await el.updateComplete;
  expect(words(pay())).toBe("Pay €10.00");
  pay().shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  expect(words(root.querySelector("[data-quiet-pay-amount]"))).toBe("€10.00");
  const sheet = root.querySelector("till-device-sheet");
  expect(sheet).not.toBeNull();
  expect(active).toHaveBeenLastCalledWith("booking-1");
  const picks: unknown[] = [];
  el.addEventListener("pay-equipment-pick", (event) => picks.push((event as CustomEvent).detail));
  await frames(2);
  sheet!.show();
  await sheet!.updateComplete;
  await frames(2);
  await slidIn(actionSheetPart(sheet!.shadowRoot!.querySelector("wt-row-actions")!.shadowRoot!));
  await chooseOption(sheet!.shadowRoot!.querySelector('[name="cardReaderId"]')!, "r3");
  expect(picks).toEqual([{ role: "card_terminal", id: "r3", takeOver: false }]);
  sheet!.hide();
  await vi.waitFor(() => expect(sheet!.shadowRoot!.querySelector("[data-open]")).toBeNull());
  send(root.querySelector("wt-top-bar")!, "wt-back");
  await el.updateComplete;
  expect(active).toHaveBeenLastCalledWith(undefined);
  expect(words(pay())).toBe("Pay €10.00");
  send(root.querySelector("wt-top-bar")!, "wt-back");
  await el.updateComplete;
  expect(take()?.label).toBe("Take card payment");
  expect(box.writes).toEqual([]);
});

async function reviewCard(...answers: (() => Response | Promise<Response>)[]) {
  const { el, box } = await opened({}, answers);
  el.devices = {
    ...devicesWith(twoReaderEquipment(SECOND_READER)),
    capabilities: ["integrated-card-payment", "print-receipt"],
    active: vi.fn(),
  };
  await el.updateComplete;
  await page.getByRole("button", { name: "Take card payment" }).click();
  send(el.shadowRoot!.querySelector("till-numeric-pad")!, "wt-change", { value: "10" });
  await page.getByRole("button", { name: "Pay €10.00" }).click();
  await el.updateComplete;
  pastEarlyPress();
  return { el, box };
}

it("reports a refused charge even when the box returns 507", async () => {
  const { el } = await reviewCard(() => refuse("storage.disk_full", 507));
  await page.getByRole("button", { name: "Charge €10.00" }).click();
  await vi.waitFor(() => expect(refusal(el)).toBe(codeMessage("storage.disk_full")));
});

it.each([false, true])(
  "reports a lost answer only for a charge not received (received %s)",
  async (received) => {
    const { el, box } = await reviewCard(() => {
      throw new TypeError("disconnected");
    });
    if (received) box.booking = foundBooking({ payments: [waitingDeposit({ place: "card" })] });
    await page.getByRole("button", { name: "Charge €10.00" }).click();
    await vi.waitFor(() => {
      expect(box.reads).toBe(2);
      expect(el.shadowRoot!.querySelector("wt-menu-row")?.disabled).toBe(false);
    });
    expect(refusal(el)).toBe(received ? "" : t("deferred_close.unanswered"));
    expect(box.writes).toHaveLength(1);
  },
);

it("returns to the booking when the charge reply is lost and the bill read stalls", async () => {
  const charge = deferred<Response>();
  const { el, box } = await reviewCard(() => charge.promise);
  box.stallBill = true;
  await page.getByRole("button", { name: "Charge €10.00" }).click();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    charge.reject(new TypeError("disconnected"));
    await vi.advanceTimersByTimeAsync(24_999);
    expect(box.reads).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(box.reads).toBe(2);
  } finally {
    vi.useRealTimers();
  }
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-menu-row")?.disabled).toBe(false));
  expect(refusal(el)).toBe(t("deferred_close.unanswered"));
  expect(box.writes).toHaveLength(1);
});

it("keeps waiting after a refused Stop and retains the booking amount on decline", async () => {
  const reader = deferred<Response>();
  const { el, box } = await reviewCard(
    () => reader.promise,
    () => json({ outcome: "refused" }),
  );
  const root = el.shadowRoot!;
  expect(words(root.querySelector("[data-quiet-pay-card]"))).toBe("Charge €10.00");
  await page.getByRole("button", { name: "Charge €10.00" }).click();
  const id = box.writes[0]!.body.submissionId;
  expect(id).toEqual(expect.any(String));
  expect(box.writes[0]).toEqual({
    path: "/api/bookings/booking-1/payments",
    method: "POST",
    body: {
      submissionId: id,
      amount: "10.00",
      readerId: "r2",
      invoice: { kind: "ticket" },
      delivery: { medium: "print", printerId: "p1" },
    },
  });
  await page.getByRole("button", { name: "Cancel payment" }).click();
  await vi.waitFor(() =>
    expect(words(root.querySelector("[data-pay-stop-status]"))).toContain(
      t("bill_pay.stop_refused"),
    ),
  );
  expect(box.writes[1]?.path).toBe(`/api/working-orders/${id}/payments/${id}/cancel`);
  expect(root.querySelector("till-card-waiting")?.reader).toBe("Lector 2");
  reader.resolve(json({ outcome: "declined" }));
  await vi.waitFor(() =>
    expect(words(root.querySelector("[data-quiet-pay-amount]"))).toBe("€10.00"),
  );
  expect(root.querySelector("wt-form-actions")?.error).toBe(t("bill_pay.card_declined"));
  expect(words(root.querySelector("[data-quiet-pay-card]"))).toBe(t("bill_pay.retry"));
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(refusal(el)).toBe(""));
});

it("asks a manager for the same charge and returns to Check again on timeout", async () => {
  const { el, box } = await reviewCard(
    () => refuse("authorization.not_permitted", 403),
    () => json({ outcome: "timeout" }),
  );
  await page.getByRole("button", { name: "Charge €10.00" }).click();
  await vi.waitFor(() => expect(pinWindow(el)?.reason).toBe("Take card payment"));
  const override = { personId: "m1", pin: "1234" };
  const submissionId = String(box.writes[0]!.body.submissionId);
  box.booking = foundBooking({
    pendingReaderPayment: {
      submissionId,
      billId: submissionId,
      amount: "10.00",
      createdAt: "2026-12-29T21:00:00Z",
    },
  });
  send(pinWindow(el)!, "override-confirm", override);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-menu-row")?.label).toBe("Check again"),
  );
  expect(box.writes[1]?.body).toEqual({ ...box.writes[0]!.body, override });
  expect(pinWindow(el)).toBeNull();
});

it.each([false, true])("keeps Check again and any charge warning (charged %s)", async (charged) => {
  const { el, box } = await reviewCard(() => {
    if (charged) return refuse("sale.charged_not_recorded", 507);
    throw new TypeError("disconnected");
  });
  box.booking = foundBooking({ pendingReaderPayment: pendingAdvance });
  await page.getByRole("button", { name: "Charge €10.00" }).click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-menu-row")?.label).toBe("Check again"),
  );
  expect(box.writes).toHaveLength(1);
  expect(refusal(el)).toBe(charged ? codeMessage("sale.charged_not_recorded") : "");
});

it("shows a failed print on the Paid error line after an unread status", async () => {
  const { el } = await reviewCard(() =>
    json({
      outcome: "received",
      payment: {
        id: "p",
        state: "received",
        method: "card",
        entry: "reader",
        applied: "10.00",
        tip: "0.00",
      },
      invoice: { invoiceNumber: "S/57", invoiceType: "F2" },
    }),
  );
  const first = deferred<never>();
  vi.spyOn(el.api, "getReceiptPrintStatus")
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ status: "failed", jobId: "job", canRetry: true });
  await page.getByRole("button", { name: "Charge €10.00" }).click();
  const paid = el.shadowRoot!.querySelector("till-paid-screen")!;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    first.reject(new TypeError("disconnected"));
    await vi.advanceTimersByTimeAsync(0);
    expect(paid.receiptLine).toBe(t("invoice.delivery_unknown"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(paid.refusal).toBe(t("paid.receipt_failed"));
    expect(paid.receiptLine).toBe("");
  } finally {
    vi.useRealTimers();
  }
});

it("shows the card amount actually taken and its receipt before returning to the booking", async () => {
  const payment = {
    state: "received",
    method: "card",
    entry: "reader",
    applied: "9.00",
    tip: "2.00",
  };
  const invoice = { invoiceNumber: "S/57", invoiceType: "F2" };
  const { el, box } = await reviewCard(() => json({ outcome: "received", payment, invoice }));
  await page.getByRole("button", { name: "Charge €10.00" }).click();
  const paid = el.shadowRoot!.querySelector("till-paid-screen");
  expect(paid?.extraLine).toBeNull();
  expect(paid?.label).toBe("Advance payment");
  expect(paid?.next).toBe("Back to the booking");
  await vi.waitFor(() => expect(paid?.receiptLine).toBe("Receipt printed on Bar"));
  expect(words(paid!.shadowRoot!.querySelector("wt-full-screen-panel"))).toContain("€11.00");
  expect(words(paid!.shadowRoot!.querySelector("wt-full-screen-panel"))).toContain("Lector 2");
  send(paid!, "paid-next");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("dl")).not.toBeNull());
  expect(box.reads).toBe(2);
});

it("reports a reader lost during review without charging", async () => {
  const { el, box } = await reviewCard();
  el.devices = { ...el.devices!, equipment: twoReaderEquipment(null) };
  await el.updateComplete;
  const charge =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-quiet-pay-card]")!;
  expect(charge.unavailable).toBe(true);
  charge.shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  expect(refusal(el)).toBe(t("bill_pay.reader_not_shown"));
  expect(box.writes).toEqual([]);
});

it("requires a receipt address before charging without printing", async () => {
  const { el, box } = await reviewCard(() => json({ outcome: "declined" }));
  el.devices = { ...el.devices!, capabilities: ["integrated-card-payment"] };
  await el.updateComplete;
  const charge = page.getByRole("button", { name: "Charge €10.00" });
  await charge.click();
  const email = el.shadowRoot!.querySelector('wt-input[name="email"]');
  expect(email).not.toBeNull();
  expect(field(el, "wt-input", "email").error).toBe(EMPTY_REQUIRED);
  expect(box.writes).toEqual([]);
  send(email!, "wt-change", { value: " guest@example.test " });
  await charge.click();
  expect(box.writes[0]?.body).toMatchObject({
    invoice: { kind: "ticket" },
    delivery: { medium: "email", recipient: "guest@example.test" },
  });
});

it("keeps the full invoice and email on retry after a decline", async () => {
  const decline = () => json({ outcome: "declined" });
  const { el, box } = await reviewCard(
    decline,
    () => json({ outcome: "timeout" }),
    () => json({ billId: "bill" }),
    decline,
  );
  el.devices = { ...el.devices!, fullInvoices: true };
  await el.updateComplete;
  const root = el.shadowRoot!;
  expect(root.querySelector("till-pay-invoice-line")).not.toBeNull();
  await page.getByRole("button", { name: "Full invoice instead" }).click();
  const recipient = {
    taxId: "B12345674",
    legalName: "Customer",
    address: "2 Main Street, Paris",
    countryCode: "FR",
  };
  const screen = root.querySelector("till-invoice-details-screen")!;
  for (const [name, value] of Object.entries({
    legalName: "Customer",
    address: "2 Main Street",
    locality: "Paris",
    countryCode: "FR",
    taxId: "B12345674",
  })) {
    send(screen.shadowRoot!.querySelector(`[name=${name}]`)!, "wt-change", { value });
    await screen.updateComplete;
  }
  screen.shadowRoot!.querySelector<HTMLElement>("[data-invoice-save]")!.click();
  await el.updateComplete;
  send(root.querySelector("wt-segmented-control")!, "wt-change", { value: "email" });
  await el.updateComplete;
  send(field(el, "wt-input", "email"), "wt-change", { value: "guest@example.test" });
  await page.getByRole("button", { name: "Charge €10.00" }).click();
  await vi.waitFor(() => expect(refusal(el)).toBe(t("bill_pay.card_declined")));
  box.booking = foundBooking({
    pendingReaderPayment: pendingAdvance,
  });
  pastEarlyPress();
  await page.getByRole("button", { name: t("bill_pay.retry") }).click();
  await vi.waitFor(() => expect(root.querySelector("wt-menu-row")?.label).toBe("Check again"));
  box.booking = foundBooking();
  await page.getByRole("button", { name: "Check again" }).click();
  await page.getByRole("button", { name: "Take card payment" }).click();
  send(root.querySelector("till-numeric-pad")!, "wt-change", { value: "10" });
  await page.getByRole("button", { name: "Pay €10.00" }).click();
  pastEarlyPress();
  expect(words(root.querySelector("[data-quiet-pay-card]"))).toBe("Charge €10.00");
  await page.getByRole("button", { name: "Charge €10.00" }).click();
  const charges = box.writes.filter((w) => w.path.endsWith("/payments"));
  expect(charges).toHaveLength(3);
  for (const { body } of charges)
    expect(body).toMatchObject({
      invoice: { kind: "full", recipient },
      delivery: { medium: "email", recipient: "guest@example.test" },
    });
});

it("keeps the payment entry with unselected readers and uses the demo without hardware", async () => {
  const { el, box } = await opened({}, [() => json({ outcome: "declined" })]);
  el.devices = {
    ...devicesWith(twoReaderEquipment(null)),
    capabilities: ["integrated-card-payment", "print-receipt"],
    active: vi.fn(),
  };
  await el.updateComplete;
  const row = () => el.shadowRoot!.querySelector("wt-menu-row");
  expect(row()?.label).toBe("Take card payment");
  el.devices = {
    ...el.devices,
    fixedReader: { name: "Demo" },
    equipment: { roles: el.devices.equipment!.roles.filter((r) => r.role !== "card_terminal") },
  };
  await el.updateComplete;
  await page.getByRole("button", { name: "Take card payment" }).click();
  send(el.shadowRoot!.querySelector("till-numeric-pad")!, "wt-change", { value: "10" });
  await page.getByRole("button", { name: "Pay €10.00" }).click();
  pastEarlyPress();
  await page.getByRole("button", { name: "Charge €10.00" }).click();
  expect(box.writes).toEqual([]);
  el.shadowRoot!.querySelector<HTMLElement>("[data-demo-reader-declined]")!.click();
  await vi.waitFor(() => expect(box.writes[0]?.body.simulationOutcome).toBe("declined"));
  expect(box.writes[0]?.body).not.toHaveProperty("readerId");
});

it("labels the advance and prints a receipt without asking for a delivery method", async () => {
  const { el } = await reviewCard();
  expect.soft(words(el.shadowRoot!.querySelector('[slot="label"]'))).toBe("Advance payment");
  expect(el.shadowRoot!.querySelector("wt-segmented-control")).toBeNull();
});

it("asks before contacting the reader and keeps the manager after a wrong PIN", async () => {
  const { el, box } = await reviewCard(
    () => refuse("pin.invalid", 401),
    () => json({ outcome: "declined", failureReason: "insufficient_funds" }),
  );
  el.devices = { ...el.devices!, canManage: false };
  await el.updateComplete;
  await page.getByRole("button", { name: "Charge €10.00" }).click();
  expect(box.writes).toEqual([]);
  send(pinWindow(el)!, "override-confirm", { personId: "m1", pin: "0000" });
  await vi.waitFor(() =>
    expect(pinWindow(el)?.error).toEqual({ code: "pin.invalid", personId: "m1" }),
  );
  expect(pinWindow(el)!.shadowRoot!.querySelector("wt-combobox")?.value).toBe("m1");
  send(pinWindow(el)!, "override-confirm", { personId: "m1", pin: "1234" });
  await vi.waitFor(() => expect(refusal(el)).toBe("Card declined: not enough funds"));
  expect(box.writes[1]?.body.submissionId).toBe(box.writes[0]?.body.submissionId);
});

it("reports an accepted cancellation without blaming the card", async () => {
  const reply = deferred<Response>();
  const { el, box } = await reviewCard(
    () => reply.promise,
    () => json({ outcome: "requested" }),
  );
  await page.getByRole("button", { name: "Charge €10.00" }).click();
  await page.getByRole("button", { name: "Cancel payment" }).click();
  expect(box.writes).toHaveLength(2);
  reply.resolve(json({ outcome: "declined" }));
  await vi.waitFor(() => expect(refusal(el)).toBe("No payment was taken."));
});

it("shows the emailed receipt and slip and refreshes the booking on Escape", async () => {
  const { el, box } = await reviewCard(() =>
    json({
      outcome: "received",
      payment: {
        id: "p",
        state: "received",
        method: "card",
        entry: "reader",
        applied: "10.00",
        tip: "0.00",
      },
      invoice: { invoiceNumber: "S/58", invoiceType: "F2" },
    }),
  );
  const slip = vi.fn(() => ({ print: vi.fn() }));
  el.devices = { ...el.devices!, capabilities: ["integrated-card-payment"], paymentSlip: slip };
  await el.updateComplete;
  send(field(el, "wt-input", "email"), "wt-change", { value: "guest@example.test" });
  await page.getByRole("button", { name: "Charge €10.00" }).click();
  const paid = el.shadowRoot!.querySelector("till-paid-screen")!;
  await vi.waitFor(() => expect(paid.receiptLine).toBe(t("paid.receipt_emailed")));
  expect(slip).toHaveBeenCalledWith(box.writes[0]?.body.submissionId, "p");
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(box.reads).toBe(2));
});

const advanceOnCard = waitingDeposit({
  place: "card",
  originalCard: { tenderId: "original", last4: "1234" },
});

async function chooseRefund(el: TillFoundBookingDialog) {
  await press(el, "cancel");
  await press(el, "refund");
  await vi.waitFor(() => expect(button(el, "confirm")).not.toBeNull());
}

const pendingCard = (id: string) => () =>
  json({
    parts: [{ state: "pending" }],
    underWay: { id: "c", legs: [{ state: "pending", id }] },
  });

it("repeats a lost booking card reply with the same request and checks only the pending refund", async () => {
  const { el, box } = await opened({ payments: [advanceOnCard] }, [
    () => Promise.reject(new TypeError("disconnected")),
    () => json({ parts: [{ state: "not_started" }], rest: null, refusal: null }),
    pendingCard("return"),
    () => json({ state: "completed" }),
  ]);
  await chooseRefund(el);
  expect(el.shadowRoot!.activeElement?.getAttribute("data-way")).toBe("card");
  await expect.element(page.getByText("Card ending 1234")).toBeVisible();
  await press(el, "confirm");
  await vi.waitFor(() => expect(refusal(el)).toBe(t("bill_refund.unconfirmed")));
  await press(el, "confirm");
  await vi.waitFor(() => expect(refusal(el)).toBe(t("bill_refund.unconfirmed")));
  await press(el, "confirm");
  await vi.waitFor(() => expect(heading(el)).toBe("Refund waiting"));
  expect(words(el.shadowRoot!.querySelector("wt-dialog"))).toContain("Booking cancelled");
  expect(box.writes[0]?.body).toMatchObject({
    place: "card",
    tenderId: "original",
    submissionId: expect.any(String),
    payments: [{ saleId: "advance-4", amount: "40.00" }],
  });
  expect(box.writes[1]).toEqual(box.writes[0]);
  await press(el, "check");
  await vi.waitFor(() => expect(heading(el)).toBe("Refunded"));
  expect(words(el.shadowRoot!.querySelector("wt-dialog"))).toContain("1234");
  expect(refusal(el)).toBe(t("paid.receipt_failed"));
  expect(el.shadowRoot!.querySelector("[data-completed]")).toBeTruthy();
  expect(box.writes[2]).toEqual(box.writes[0]);
  expect(box.writes[3]?.path).toBe("/api/tender-refunds/return/retry");
  expect(button(el, "check")).toBeNull();
});

it("keeps the booking open on card refusal and starts a fresh attempt", async () => {
  const { el, box, closed } = await opened({ payments: [advanceOnCard] }, [
    () => json({ parts: [{ state: "failed" }], refusal: { code: "give_back.refund_failed" } }),
    () => json({ parts: [{ state: "completed", receiptPrint: { status: "failed" } }] }),
  ]);
  await chooseRefund(el);
  await press(el, "confirm");
  await vi.waitFor(() => expect(refusal(el)).toBe(codeMessage("give_back.refund_failed")));
  expect(closed).toEqual([]);
  await press(el, "confirm");
  await vi.waitFor(() => expect(heading(el)).toBe("Refunded"));
  expect(refusal(el)).toBe(t("paid.receipt_failed"));
  expect(box.writes[1]?.body.submissionId).not.toBe(box.writes[0]?.body.submissionId);
});

it.each([true, false])(
  "omits the card for combined payments or a restricted device (combined %s)",
  async (combined) => {
    const payments = combined
      ? [advanceOnCard, waitingDeposit({ saleId: "other" })]
      : [advanceOnCard];
    const { el } = await opened({ payments });
    if (!combined) el.devices = { ...el.devices!, capabilities: [] };
    await chooseRefund(el);
    expect(el.shadowRoot!.querySelector('[data-way="card"]')).toBeNull();
  },
);

it.each([undefined, "40.00"])(
  "shows a late refusal without reopening the cancelled booking (returned %s)",
  async (returned) => {
    const { el } = await opened({ payments: [advanceOnCard] }, [
      pendingCard("r"),
      () => json({ state: "pending" }),
      () => json({ state: "failed", returned }),
    ]);
    await chooseRefund(el);
    await press(el, "confirm");
    await vi.waitFor(() => expect(button(el, "check")).not.toBeNull());
    await press(el, "check");
    const outcome = () => words(el.shadowRoot!.querySelector("[data-outcome]"));
    await vi.waitFor(() => expect(outcome()).toContain(t("give_back.pending_unanswered")));
    await press(el, "check");
    await vi.waitFor(() => expect(heading(el)).toBe(t("give_back.result_failed")));
    expect(words(el.shadowRoot!.querySelector("[data-outcome]"))).toContain("Booking cancelled");
    expect(button(el, "confirm")).toBeNull();
    expect(button(el, "check")).toBeNull();
    if (returned) {
      expect(outcome()).not.toContain("Nothing was refunded");
      expect(refusal(el)).toBe("SumUp shows €40.00 already refunded.");
    } else expect(refusal(el)).toBe(codeMessage("give_back.refund_failed"));
  },
);

it("shows the amount already returned on immediate refusal", async () => {
  const { el } = await opened({ payments: [advanceOnCard] }, [
    () =>
      json({
        parts: [{ state: "failed" }],
        refusal: { code: "tender.refunded_elsewhere", params: { money: "40.00" } },
      }),
  ]);
  await chooseRefund(el);
  await press(el, "confirm");
  await vi.waitFor(() => expect(refusal(el)).toBe("SumUp shows €40.00 already refunded."));
});

it("omits the tick when only recording the refund is pending", async () => {
  const reply = () => json({ parts: [{ state: "pending" }] });
  const { el } = await opened({ payments: [advanceOnCard] }, [reply]);
  await chooseRefund(el);
  await press(el, "confirm");
  await vi.waitFor(() => expect(heading(el)).toBe("Refunded"));
  expect(el.shadowRoot!.querySelector("[data-completed]")).toBeNull();
});
