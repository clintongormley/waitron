import { html } from "lit";
import type {
  DashboardContribution,
  DashboardFurtherScreen,
  DashboardModuleContext,
} from "@waitron/dashboard-kit";
import { registerModulePermissions } from "@waitron/identity/src/permissions.js";
import { BOOKINGS_PERMISSIONS } from "../permissions.js";
import { BookingApi, type AddressLookup } from "./client.js";
import { BOOKINGS_STRINGS } from "./strings.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { customerBookingsView } from "./customer-bookings-view.js";
import "./bookings-screen.js";
import "./online/online-booking-tab.js";
import { bookingCalendar } from "./online/booking-calendar.js";

registerModulePermissions(BOOKINGS_PERMISSIONS);

function connected(ctx: DashboardModuleContext) {
  const api = new BookingApi(ctx.request, ctx.liveData);
  const searchesAddresses =
    ctx.permissionContinuation?.snapshot().permissions.includes("venue.configure") === true;
  const lookupAddress: AddressLookup | undefined = searchesAddresses
    ? (operation) => api.addressLookup(operation)
    : undefined;
  return { api, lookupAddress };
}

export const BOOKINGS_DASHBOARD: DashboardContribution & DashboardFurtherScreen = {
  module: "bookings",
  calendarViews: [bookingCalendar],
  calendarPainter: [bookingCalendar],
  screen: {
    id: "bookings",
    navLabelKey: "nav.bookings",
    group: "overview",
    order: 20,
    icon: "event",
    requiresPermission: "booking.manage",
  },
  strings: BOOKINGS_STRINGS,
  create(ctx) {
    const { api, lookupAddress } = connected(ctx);
    return {
      navCount: ctx.guestBooking
        ? {
            key: "bookings:waiting-count",
            dependencies: QUERY_DEPENDENCIES.waitingCount.map((type) => ({ type })),
            read: async () => ({ count: (await api.background.listRequests()).length }),
          }
        : undefined,
      render: () =>
        html`<dashboard-bookings-screen
          .api=${api}
          .lookupAddress=${lookupAddress}
          .invoicePreviewHref=${ctx.invoicePreviewHref}
          .permissionContinuation=${ctx.permissionContinuation}
        ></dashboard-bookings-screen>`,
    };
  },
  customerBookings: {
    requiresPermission: "booking.manage",
    create(ctx, host) {
      const { api, lookupAddress } = connected(ctx);
      return customerBookingsView(api, ctx, lookupAddress, host);
    },
  },
};

export { bookingProfilePath } from "./online/booking-profile-path.js";
