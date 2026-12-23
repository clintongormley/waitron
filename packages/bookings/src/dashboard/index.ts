import { html } from "lit";
import type { DashboardContribution, DashboardFurtherScreen } from "@waitron/dashboard-kit";
import { BookingApi, type AddressLookupOperation } from "./client.js";
import { BOOKINGS_STRINGS } from "./strings.js";
import "./bookings-screen.js";

export { bookingStatusName, t as bookingText } from "./strings.js";

export const BOOKINGS_DASHBOARD: DashboardContribution & DashboardFurtherScreen = {
  module: "bookings",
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
    const api = new BookingApi(ctx.request, ctx.liveData);
    const searchesAddresses =
      ctx.permissionContinuation?.snapshot().permissions.includes("venue.configure") === true;
    const lookupAddress = searchesAddresses
      ? (operation: AddressLookupOperation) => api.addressLookup(operation)
      : undefined;
    return {
      render: () =>
        html`<dashboard-bookings-screen
          .api=${api}
          .lookupAddress=${lookupAddress}
          .invoicePreviewHref=${ctx.invoicePreviewHref}
          .permissionContinuation=${ctx.permissionContinuation}
        ></dashboard-bookings-screen>`,
    };
  },
};
