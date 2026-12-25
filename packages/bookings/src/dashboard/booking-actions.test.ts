import { LitElement, html, nothing } from "lit";
import { customElement } from "lit/decorators.js";
import { afterEach, expect, it, vi } from "vitest";
import { codeMessage } from "@waitron/dashboard-kit";
import { BookingActions } from "./booking-actions.js";
import type { Booking, BookingApi, DashboardTable } from "./client.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";

const MARTA: Booking = {
  id: "bk-1",
  bookingDate: "2026-08-20",
  bookingTime: "20:00:00",
  partySize: 4,
  contactName: "Marta Ruiz",
  contactPhone: null,
  notes: null,
  tableId: null,
  tableLabel: null,
  tableName: null,
  tabId: null,
  status: "booked",
  createdBy: "p1",
  createdAt: "2026-08-19T10:00:00.000Z",
  payments: [],
};
const TABLE: DashboardTable = {
  id: "t-1",
  label: "Table 1",
  zoneId: "z1",
  planTableId: null,
  createdAt: "2026-01-01",
};

const changed = vi.fn(() => Promise.resolve());
const formClosed = vi.fn();

/** A page that holds one booking and no list, day or address of its own. */
@customElement("test-one-booking-page")
class OneBookingPage extends LitElement {
  api!: BookingApi;
  booking = MARTA;
  readonly actions: BookingActions = new BookingActions(this, {
    api: () => this.api,
    bookings: () => [this.booking],
    tables: () => [TABLE],
    day: () => "",
    lookupAddress: () => undefined,
    permissionContinuation: () => undefined,
    changed,
    edit: (booking) => this.actions.openForm(booking),
    formClosed,
    clearRefusal: () => {
      this.actions.errorKey = null;
      this.actions.closeNotice = null;
    },
    focusLost: () => undefined,
  });

  override render() {
    const { actions, booking } = this;
    const seating = actions.seatingId === booking.id;
    return html`<p>${actions.refusal(seating)}</p>
      ${actions.menu(booking)} ${seating ? actions.seatDialog(booking) : nothing}
      ${actions.windows()}`;
  }
}

afterEach(() => {
  cleanupWidgets();
  vi.clearAllMocks();
});

async function onPage(api: Partial<BookingApi>, booking: Partial<Booking> = {}) {
  const { el } = await mountWidget<OneBookingPage>("test-one-booking-page", {
    api: api as BookingApi,
    booking: { ...MARTA, ...booking },
  });
  const root = el.shadowRoot!;
  const press = async (label: string) => {
    [...root.querySelectorAll<HTMLElement>("wt-row-actions wt-button")]
      .find((item) => item.textContent!.trim() === label)!
      .click();
    await el.updateComplete;
  };
  return { el, root, press };
}

it.each([
  ["No-show", "markNoShow", {}],
  ["Seat", "seatBooking", { tableId: "t-1" }],
  ["Complete", "completeBooking", { status: "seated" }],
] as const)("tells its page once when a booking changed: %s", async (label, method, booking) => {
  let answer!: () => void;
  const write = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
  const { press } = await onPage({ [method]: write }, booking);
  await press(label);
  await press(label);
  expect(write).toHaveBeenCalledOnce();
  expect(changed).not.toHaveBeenCalled();
  answer();
  await expect.poll(() => changed.mock.calls.length).toBe(1);
  await press(label);
  expect(write).toHaveBeenCalledTimes(2);
  expect(changed).toHaveBeenCalledOnce();
});

it("tells its page once when a refusal shows the booking had changed elsewhere", async () => {
  const code = "booking.invalid_transition";
  const { root, press } = await onPage({ markNoShow: vi.fn().mockRejectedValue({ code }) });
  await press("No-show");
  await expect.poll(() => root.querySelector("p")!.textContent).toBe(codeMessage(code));
  expect(changed).toHaveBeenCalledOnce();
});

it("tells its page nothing changed when a write is refused for another reason", async () => {
  const code = "service.unavailable";
  const { root, press } = await onPage({ markNoShow: vi.fn().mockRejectedValue({ code }) });
  await press("No-show");
  await expect.poll(() => root.querySelector("p")!.textContent).toBe(codeMessage(code));
  expect(changed).not.toHaveBeenCalled();
});

it("seats a guest from its own window on a page without a list", async () => {
  const seatBooking = vi.fn().mockResolvedValue({ tabId: "tab-9" });
  const { root, press } = await onPage({ seatBooking });
  await press("Seat…");
  expect(root.querySelector("wt-modal")!.heading).toBe("Seat Marta Ruiz");
  root.querySelector<HTMLElement>("[data-test=confirm-seat-bk-1]")!.click();
  await expect.poll(() => root.querySelector("wt-modal")).toBeNull();
  expect(seatBooking).toHaveBeenCalledExactlyOnceWith("bk-1", { tableId: "t-1" });
  expect(changed).toHaveBeenCalledOnce();
});

it("says which booking's window closed, so the page can put its address back", async () => {
  const { el, root } = await onPage({});
  el.actions.openForm(el.booking);
  await el.updateComplete;
  const form = root.querySelector("dashboard-booking-form")!;
  expect(form).toMatchObject({ open: true, booking: { id: "bk-1" } });
  form.dispatchEvent(new CustomEvent("wt-close"));
  await el.updateComplete;
  expect(form.open).toBe(false);
  expect(formClosed).toHaveBeenCalledExactlyOnceWith("bk-1");
});
