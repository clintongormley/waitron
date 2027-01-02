import {
  LiveData,
  type DashboardBookingPayment,
  type DashboardCustomerBooking,
  type DashboardModuleContext,
} from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import { vi } from "vitest";
import type { DashboardApi } from "../api/client.js";
import type { FoundVisitDto } from "../api/orders-api.js";
import { mountWidget, type Theme } from "../widgets/test-helpers.js";
import { customerBookingsFor, type FindCustomerScreen } from "../screens/find-customer-screen.js";

export const NOW = new Date("2026-12-24T12:00:00Z");

/** A booking for two at `when`, the venue's own day and time. */
const booking = (
  id: string,
  contactName: string,
  contactPhone: string,
  when: string,
  more: Partial<DashboardCustomerBooking> = {},
): DashboardCustomerBooking => ({
  id,
  bookingDate: when.slice(0, 10),
  bookingTime: `${when.slice(11)}:00`,
  partySize: 2,
  contactName,
  contactPhone,
  notes: null,
  tables: [],
  tabId: null,
  status: "booked",
  payments: [],
  ...more,
});
const DEPOSIT: DashboardBookingPayment = {
  saleId: "s4",
  documentSaleId: "s4",
  invoiceNumber: "S/4",
  issuedOn: "2026-12-07",
  total: "40.00",
  kind: "ticket",
  waiting: true,
  left: "40.00",
  outcome: null,
  correctiveGoes: "email",
  place: "outside_waitron" as const,
  usedOn: null,
};
/** A row showing the person it is for. */
const shownFor = (person: FoundVisitDto["customer"]) => ({ customer: person, person });
/** Every `when` here is in winter, when the venue is an hour ahead of UTC. */
const visit = (of: DashboardCustomerBooking, part: "coming" | "past"): FoundVisitDto => ({
  id: of.id,
  part,
  coming: part === "coming",
  at: new Date(`${of.bookingDate}T${of.bookingTime}+01:00`).toISOString(),
  ...shownFor({ name: of.contactName, detail: of.contactPhone }),
  order: null,
  booking: of,
});
const order = (
  id: string,
  name: string,
  detail: string,
  at: string,
  total: string,
  of: Partial<NonNullable<FoundVisitDto["order"]>>,
): FoundVisitDto => ({
  id,
  part: "past",
  coming: false,
  at,
  ...shownFor({ name, detail }),
  order: {
    orderNumber: 7,
    label: null,
    tables: ["Terrace 5"],
    counter: false,
    status: "paid",
    credited: null,
    total,
    online: false,
    ...of,
  },
  booking: null,
});

export const LI = visit(booking("b2", "Li Bo", "655 010 204", "2027-01-02 14:00"), "coming");
const FOR_FOUR = { partySize: 4, payments: [DEPOSIT] };
const TO_COME = booking("b1", "Bo Li", "612 345 678", "2027-01-08 21:00", FOR_FOUR);
export const BO = visit(TO_COME, "coming");
export const TERRACE = order("o1", "Bo Li", "X1234567L", "2026-12-13T14:10:00Z", "84.00", {
  tables: ["Terrace 3"],
});
const EMAIL = "bo.li@terrace.example.com";
export const ONLINE = order("o2", "Bo Li", EMAIL, "2026-12-02T19:15:00Z", "25.00", {
  orderNumber: 1042,
  online: true,
});
const CANCELLED = { status: "cancelled" } as const;
const GONE = visit(booking("b3", "Bo Li", "612 345 678", "2026-11-20 21:00", CANCELLED), "past");
export const LEFT = order("o3", "Li Bo", "655 010 204", "2026-11-07T13:20:00Z", "46.20", {
  status: "left_without_paying",
});
/** The design's answer to "bo li". */
export const ROWS = [LI, BO, TERRACE, ONLINE, GONE, LEFT];
/** A guest who has sat down: the row is the order, and says who booked. */
export const SEATED = {
  ...order("o5", "Eva", "600 000 005", "2026-12-24T11:30:00Z", "12.00", { status: "open" }),
  booking: booking("b5", "Eva", "600 000 005", "2026-12-24 12:30", {
    status: "seated",
    tabId: "o5",
  }),
};

export const found = (rows: FoundVisitDto[], more = false) => ({
  state: "ready",
  rows,
  more,
  timeZone: "Europe/Madrid",
});

/** The page with the real Bookings module, answered by `find`. */
export async function mountFind(
  find: DashboardApi["findCustomers"] | ReturnType<typeof vi.fn>,
  {
    bookings = true,
    canCopy = false,
    theme,
    api = {},
  }: { bookings?: boolean; canCopy?: boolean; theme?: Theme; api?: object } = {},
) {
  const request = vi.fn(async (path: string): Promise<unknown> => {
    if (path === "/management-api/tables")
      return [{ id: "t5", label: "Terrace 5", zoneId: "z", planTableId: null, createdAt: "" }];
    if (path === "/management-api/bookings/b1")
      return { ...TO_COME, email: "bo@example.com", language: "es", allergens: ["nuts"] };
    throw Object.assign(new Error(path), { code: "booking.not_found" });
  });
  const ctx = {
    request,
    liveData: new LiveData(),
    invoicePreviewHref: (_day: string, id: string) => `/invoices/invoice/${id}`,
  } as unknown as DashboardModuleContext;
  const module = DASHBOARD_MODULES.find((c) => c.customerBookings)!.module;
  const { el, host } = await mountWidget<FindCustomerScreen>(
    "dashboard-find-customer-screen",
    {
      api: {
        findCustomers: find,
        getOrder: vi.fn(() => new Promise(() => undefined)),
        liveData: new LiveData(),
        ...api,
      } as unknown as DashboardApi,
      customerBookings: customerBookingsFor(
        new Map([[module, ctx]]),
        bookings ? ["booking.manage"] : [],
      ),
      canExportPersonalData: canCopy,
      canInspectInvoices: true,
    },
    theme,
  );
  return { el, host, root: el.shadowRoot!, request };
}
