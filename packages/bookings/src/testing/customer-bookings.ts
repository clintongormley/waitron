import type { DashboardBookingPayment, DashboardCustomerBooking } from "@waitron/dashboard-kit";

const DEPOSIT: DashboardBookingPayment = {
  saleId: "s-2",
  documentSaleId: "s-2",
  invoiceNumber: "S/2",
  issuedOn: "2026-11-05",
  total: "30.00",
  kind: "ticket",
  waiting: false,
  left: null,
  purpose: "deposit",
  outcome: {
    kind: "given_back",
    on: "2026-11-19",
    place: { name: "Bar", opening: "done" as const },
  },
  correctiveGoes: null,
  place: "outside_waitron" as const,
  usedOn: null,
};
/** A booking to come. */
export const BO: DashboardCustomerBooking = {
  id: "bk-bo",
  bookingDate: "2027-01-08",
  bookingTime: "21:00:00",
  partySize: 4,
  contactName: "Bo Li",
  contactPhone: "612 345 678",
  notes: null,
  tableId: null,
  tableName: null,
  tabId: null,
  status: "booked",
  payments: [],
};
export const PAST: DashboardCustomerBooking = {
  ...BO,
  id: "bk-past",
  bookingDate: "2026-11-20",
  partySize: 3,
  tableName: "Terrace 5",
  status: "cancelled",
  payments: [DEPOSIT],
};
