import {
  QueryController,
  type CustomerBookingsHost,
  type CustomerBookingsView,
  type DashboardModuleContext,
} from "@waitron/dashboard-kit";
import { html, nothing } from "lit";
import { BookingActions } from "./booking-actions.js";
import "./booking-facts.js";
import { tablesInNumberOrder } from "./booking-form.js";
import { paymentLines } from "./booking-payment-row.js";
import { bookingHref } from "./bookings-address.js";
import type { AddressLookup, Booking, BookingApi, DashboardTable } from "./client.js";
import { bookingStatusName, guestsText, t } from "./strings.js";
import { watchRead } from "./watch-read.js";

/** Bookings on a page that is not Bookings: the same ⋮ and windows, and a past booking's facts. */
export function customerBookingsView(
  api: BookingApi,
  ctx: DashboardModuleContext,
  lookupAddress: AddressLookup | undefined,
  host: CustomerBookingsHost,
): CustomerBookingsView {
  const { element } = host;
  let tables: DashboardTable[] = [];
  let facts: Booking | null = null;
  let opening = 0;
  const showFacts = (booking: Booking | null) => {
    facts = booking;
    element.requestUpdate();
  };
  const actions = new BookingActions(element, {
    api: () => api,
    bookings: () => host.bookings(),
    tables: () => tables,
    day: () => "",
    lookupAddress: () => lookupAddress,
    permissionContinuation: () => ctx.permissionContinuation,
    changed: () => host.changed(),
    edit: ({ id }) => host.open(id),
    formClosed: (id) => host.closed(id),
    clearRefusal: () => undefined,
    focusLost: () => host.focusLost(),
  });
  const queries = new QueryController(
    element,
    () => api.liveData,
    () => undefined,
  );
  const showTables = (value: DashboardTable[]) => {
    tables = tablesInNumberOrder(value);
    actions.tablesRead();
    element.requestUpdate();
  };
  const loadTables = () =>
    watchRead(
      queries,
      "tables",
      () => api,
      (from) => from.listTables(),
      showTables,
    );
  const tableFailure = () => (actions.noTableIn !== null ? queries.failure("tables") : undefined);
  let watching = false;
  element.addController({
    // The ⋮ says "Seat…" or "Seat" by them, so they cannot wait until it is pressed.
    hostUpdated() {
      if (watching) return;
      watching = actions.formOpen || host.bookings().some(({ status }) => status === "booked");
      if (watching) void loadTables();
    },
  });
  const seating = () => host.bookings().find(({ id }) => id === actions.seatingId);

  return {
    refreshBooking: (id) => api.background.readBooking(id),
    menu: (booking) => actions.menu(booking),
    payments: (booking) => paymentLines(booking, ctx.invoicePreviewHref),
    guests: guestsText,
    status: ({ status }) => bookingStatusName(status),
    href: ({ status, businessDay, bookingDate, id }) =>
      status === "booked" ? bookingHref(businessDay ?? bookingDate, id) : undefined,
    async open(id) {
      const mine = ++opening;
      const row = host.bookings().find((each) => each.id === id);
      // The page's rows can lack the guest's email, language and allergies, which the window edits.
      const booking = row && row.status !== "booked" ? row : await api.readBooking(id);
      if (mine !== opening) return;
      if (booking.status === "booked") actions.openForm(booking);
      else showFacts(booking);
    },
    close() {
      opening += 1;
      actions.formOpen = false;
      showFacts(null);
    },
    refusal: () => (tableFailure() ? null : actions.refusal(seating() !== undefined)),
    clearRefusal: () => actions.clearRefusal(),
    loadFailure: () => t("booking.load_failed"),
    tableFailure() {
      const failed = tableFailure();
      return (
        failed && {
          error: failed.error,
          subject: t("booking.tables_load_failed"),
          retry: loadTables,
        }
      );
    },
    windows() {
      const seated = seating();
      return html`${seated ? actions.seatDialog(seated) : nothing}${actions.windows()}
        <dashboard-booking-facts
          .booking=${facts}
          .invoicePreviewHref=${ctx.invoicePreviewHref}
          @wt-close=${() => {
            const closed = facts;
            showFacts(null);
            if (closed) host.closed(closed.id);
          }}
        ></dashboard-booking-facts>`;
    },
  };
}
