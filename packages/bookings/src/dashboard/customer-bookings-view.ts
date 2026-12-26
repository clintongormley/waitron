import {
  currentLocale,
  readFailure,
  QueryController,
  type CustomerBookingsHost,
  type CustomerBookingsView,
  type DashboardModuleContext,
} from "@waitron/dashboard-kit";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { html, nothing } from "lit";
import { BookingActions } from "./booking-actions.js";
import "./booking-facts.js";
import { paymentLines } from "./booking-payment-row.js";
import { bookingHref } from "./bookings-address.js";
import type { AddressLookup, Booking, BookingApi, DashboardTable } from "./client.js";
import { bookingStatusName, guestsText, t } from "./strings.js";
import { watchTables } from "./watch-tables.js";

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
    if (actions.errorKey === "booking.table_required" && value.length) actions.clearRefusal();
    tables = value;
    actions.keepSeatTableOffered();
    element.requestUpdate();
  };
  const loadTables = () => watchTables(queries, () => api, showTables);
  const tableFailure = () =>
    actions.errorKey === "booking.table_required" ? queries.failure("tables") : undefined;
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
    menu: (booking) => actions.menu(booking),
    payments: (booking) => paymentLines(booking, ctx.invoicePreviewHref),
    guests: guestsText,
    status: ({ status }) => bookingStatusName(status),
    href: ({ status, bookingDate, id }) =>
      status === "booked" ? bookingHref(bookingDate, id) : undefined,
    async open(id) {
      const mine = ++opening;
      const booking = host.bookings().find((row) => row.id === id) ?? (await api.readBooking(id));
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
    windows() {
      const seated = seating();
      const failure = tableFailure();
      const error = failure && readFailure(failure.error, t("booking.tables_load_failed"), "");
      return html`${error ? firstReadNotice(error.unreachable ? "unreachable" : { failed: error.message }, readStateCopy(currentLocale()), loadTables, true) : nothing}
        ${seated ? actions.seatDialog(seated) : nothing}${actions.windows()}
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
