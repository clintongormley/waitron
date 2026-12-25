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

const booking = (
  id: string,
  contactName: string,
  contactPhone: string,
  bookingDate: string,
  bookingTime: string,
  partySize: number,
  more: Partial<DashboardCustomerBooking> = {},
): DashboardCustomerBooking => ({
  id,
  bookingDate,
  bookingTime: `${bookingTime}:00`,
  partySize,
  contactName,
  contactPhone,
  notes: null,
  tableId: null,
  tableName: null,
  tabId: null,
  status: "booked",
  payments: [],
  ...more,
});
const deposit = (
  id: string,
  invoiceNumber: string,
  issuedOn: string,
  total: string,
): DashboardBookingPayment => ({
  saleId: id,
  documentSaleId: id,
  invoiceNumber,
  issuedOn,
  total,
  kind: "ticket",
  waiting: true,
  left: total,
  purpose: "deposit",
  outcome: null,
  correctiveGoes: "email",
  usedOn: null,
});
const visit = (
  of: DashboardCustomerBooking,
  part: FoundVisitDto["part"] = "coming",
): FoundVisitDto => ({
  kind: "booking",
  id: of.id,
  part,
  at: null,
  customer: { name: of.contactName, detail: { kind: "phone", value: of.contactPhone! } },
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
  more: Partial<FoundVisitDto> = {},
): FoundVisitDto => ({
  kind: "order",
  id,
  part: "past",
  at,
  customer: { name, detail: { kind: "phone", value: detail } },
  order: {
    orderNumber: 7,
    label: null,
    tables: [],
    counter: false,
    status: "paid",
    credited: null,
    total,
    online: false,
    ...of,
  },
  booking: null,
  ...more,
});

export const LI = visit(booking("b2", "Li Bo", "655 010 204", "2027-01-02", "14:00", 2));
export const BO = visit(
  booking("b1", "Bo Li", "612 345 678", "2027-01-08", "21:00", 4, {
    payments: [deposit("s4", "S/4", "2026-12-07", "40.00")],
  }),
);
export const TERRACE = order("o1", "Bo Li", "X1234567L", "2026-12-13T14:10:00Z", "84.00", {
  tables: ["Terrace 3"],
});
export const ONLINE = order(
  "o2",
  "Bo Li",
  "bo.li@terrace.example.com",
  "2026-12-02T19:15:00Z",
  "25.00",
  { orderNumber: 1042, counter: true, online: true },
);
export const GONE = visit(
  booking("b3", "Bo Li", "612 345 678", "2026-11-20", "21:00", 3, {
    status: "cancelled",
    tableName: "Terrace 5",
  }),
  "past",
);
export const LEFT = order("o3", "Li Bo", "655 010 204", "2026-11-07T13:20:00Z", "46.20", {
  tables: ["Terrace 5"],
  status: "left_without_paying",
});
export const LINDQVIST = order(
  "o4",
  "Bo Lindqvist",
  "bo.lindqvist@example.com",
  "2026-10-18T11:40:00Z",
  "31.40",
  { orderNumber: 871, counter: true, online: true },
);
/** The design's answer to "bo li". */
export const ROWS = [LI, BO, TERRACE, ONLINE, GONE, LEFT, LINDQVIST];
/** A guest who has sat down: the row is the order, and says who booked. */
export const SEATED = order(
  "o5",
  "Eva",
  "600 000 005",
  "2026-12-24T11:30:00Z",
  "12.00",
  {
    tables: ["Terrace 1"],
    status: "open",
  },
  {
    booking: booking("b5", "Eva", "600 000 005", "2026-12-24", "12:30", 2, {
      status: "seated",
      tabId: "o5",
    }),
  },
);

export const found = (rows: FoundVisitDto[], more = {}) => ({
  state: "ready",
  rows,
  total: rows.length,
  page: 0,
  pageSize: 50,
  timeZone: "Europe/Madrid",
  ...more,
});

const ORDER_DETAIL = {
  row: {
    ...ONLINE.order,
    kind: "bill",
    id: "o2",
    at: ONLINE.at,
    partyId: null,
    partyName: null,
    saleId: "s2",
    invoiceNumber: "A/2318",
    invoiceType: "F2",
    correctives: [],
    stillOwed: null,
    staff: [],
    departedAt: null,
  },
  timeZone: "Europe/Madrid",
  guest: { collection: { name: "Bo Li", email: "bo.li@terrace.example.com", wantedAt: ONLINE.at } },
  lines: [],
  discounts: [],
  invoices: [],
  tenders: [],
  payments: [],
  party: null,
  departure: null,
  reprints: [],
  invoicePdfDownloads: [],
  deliveries: null,
  reissue: null,
};

/** The page with the real Bookings module, answered by `find`. */
export async function mountFind(
  find: DashboardApi["findCustomers"] | ReturnType<typeof vi.fn>,
  { bookings = true, theme, api = {} }: { bookings?: boolean; theme?: Theme; api?: object } = {},
) {
  const request = vi.fn(async (path: string) => {
    if (path === "/management-api/tables")
      return [{ id: "t5", label: "Terrace 5", zoneId: "z", planTableId: null, createdAt: "" }];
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
        getOrder: vi.fn().mockResolvedValue(ORDER_DETAIL),
        getOrderMoney: vi.fn(() => new Promise(() => undefined)),
        liveData: new LiveData(),
        ...api,
      } as unknown as DashboardApi,
      customerBookings: customerBookingsFor(
        new Map([[module, ctx]]),
        bookings ? ["booking.manage"] : [],
      ),
      canInspectInvoices: true,
    },
    theme,
  );
  return { el, host, root: el.shadowRoot!, request };
}
