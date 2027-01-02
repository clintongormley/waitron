import type { CurrentOrderRow, TabLine } from "../src/api/kitchen-api.js";
import { billGross } from "../src/state/adjust-target.js";
import type { BillBalance } from "../src/api/payments-api.js";
import { vi } from "vitest";
import { TillApi } from "../src/api/client.js";
import type {
  BillRow,
  FoundBooking,
  FoundBookingPayment,
  TransactionRow,
  UpcomingBooking,
} from "../src/api/find-bill-types.js";
export const billRow = (patch: Partial<BillRow> = {}): BillRow => ({
  workingOrderId: "bill-1",
  openedAt: "2026-10-15T12:00:00Z",
  orderNumber: 42,
  label: "Lucy",
  partyId: null,
  partyName: null,
  tables: ["T9"],
  zoneId: "zone-1",
  zoneName: "Terrace",
  staff: [{ id: "staff-1", name: "Alex" }],
  itemCount: 3,
  total: "25.10",
  paid: "5.00",
  stillOwed: "20.10",
  state: "part-paid",
  earlierDay: true,
  invoiceNumber: null,
  departedAt: null,
  orderStatus: "open",
  collectionStatus: null,
  invoiceType: "F2",
  recipient: null,
  ...patch,
});
export const leftUnpaid = {
  ...billRow({
    workingOrderId: "wo-52",
    partyId: "party-5",
    label: null,
    orderStatus: "placed",
    collectionStatus: "left_without_paying",
    invoiceNumber: "S/101",
    saleId: "s-101",
    state: "unpaid",
    paid: "0.00",
    stillOwed: "52.00",
    total: "52.00",
  }),
  onceLeftUnpaid: true as true | undefined,
  edit: {
    billId: "wo-52",
    editorId: null,
    editorName: null,
    editorVersion: 4,
    draftId: null,
    draftRevision: null,
  },
  close: null,
};

export const owing: BillBalance = {
  workingOrderId: "wo-52",
  revision: 0,
  status: "placed",
  total: "52.00",
  received: "0.00",
  reserved: "0.00",
  outstanding: "52.00",
  overpaid: "0.00",
  tips: "0.00",
  payments: [],
};
export const settled: BillBalance = {
  ...owing,
  status: "settled",
  received: "52.00",
  outstanding: "0.00",
};

export const transactionRow = (patch: Partial<TransactionRow> = {}): TransactionRow => ({
  transactionId: "sale-1",
  refundId: null,
  saleId: "sale-1",
  workingOrderId: null,
  orderNumber: null,
  zoneName: null,
  scopeOrderIds: [],
  issuedAt: "2026-10-15T12:00:00Z",
  invoiceNumber: "F/0012",
  type: "full-invoice",
  tableName: "T3",
  customerName: "Mary",
  methods: [{ method: "card", last4: "0091" }],
  staff: { id: "staff-1", name: "Alex" },
  amount: "25.10",
  amountMatch: null,
  ...patch,
});
export const upcomingBooking = (patch: Partial<UpcomingBooking> = {}): UpcomingBooking => ({
  id: "booking-1",
  bookingDate: "2027-01-09",
  bookingTime: "21:00:00",
  partySize: 4,
  contactName: "Marta Ruiz",
  tables: [{ id: "table-3", name: "Terrace 3" }],
  ...patch,
});
export const foundBooking = (patch: Partial<FoundBooking> = {}): FoundBooking => ({
  ...upcomingBooking(),
  chosenBy: "person",
  dayStart: "06:00",
  contactPhone: "655 010 203",
  notes: "Birthday",
  status: "booked",
  payments: [],
  ...patch,
});
export const waitingDeposit = (patch: Partial<FoundBookingPayment> = {}): FoundBookingPayment => ({
  invoiceNumber: "S/4",
  issuedOn: "2026-12-07",
  total: "40.00",
  kind: "ticket",
  waiting: true,
  left: "40.00",
  outcome: null,
  place: "outside_waitron" as const,
  usedOn: null,
  ...patch,
});
export const billOptions = {
  timeZone: "Europe/Madrid",
  transactionStaff: [{ id: "staff-2", name: "Former worker" }],
};
export function listPage(rows: unknown[] = [billRow()], total = 51, page = 0) {
  return { ...billOptions, rows, total, page, pageSize: 50 };
}
export const resolvedDates = {
  startAt: "2026-10-14T22:00:00.000Z",
  endAt: "2026-10-15T22:00:00.000Z",
  from: "2026-10-15",
  to: "2026-10-15",
};
export function findBillApi(
  answer?: (url: URL, signal?: AbortSignal | null, body?: unknown) => Promise<Response>,
  corrections: unknown[] = [],
  waitingRefunds: unknown[] = [],
) {
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    const parsed = new URL(String(url), location.origin);
    if (parsed.pathname === "/api/refund-drawers") return json({ drawers: null });
    if (parsed.pathname === "/api/invoice-corrections")
      return json({ corrections, waitingRefunds });
    if (answer) return answer(parsed, init?.signal, init?.body);
    return json(
      parsed.pathname.endsWith("options")
        ? billOptions
        : parsed.pathname === "/api/bills"
          ? listPage()
          : { ...listPage([transactionRow()]), dates: resolvedDates },
    );
  });
  return { api: new TillApi("", fetcher), fetcher };
}
export const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });

export function openPage(bills: BillRow[], sales: TransactionRow[] = []) {
  const rows = [
    ...bills.map((bill) => ({
      transactionId: "bill:" + bill.workingOrderId,
      issuedAt: bill.openedAt,
      bill,
    })),
    ...sales,
  ];
  return { ...listPage(rows, rows.length), rows, dates: null, pageSize: 50 as const };
}

/** `lines`' dishes as the box sends them with a reopened bill. */
export const billOrderRows = (billId: string, lines: readonly TabLine[]): CurrentOrderRow[] =>
  lines
    .filter((dish) => dish.parentLineNo == null)
    .map((dish) => {
      const extras = lines.filter((line) => line.parentLineNo === dish.lineNo);
      return {
        ...dish,
        lineId: dish.id,
        workingOrderId: billId,
        billStatus: "open",
        name: dish.name!,
        netAmount: billGross([dish, ...extras]),
        readyAt: null,
        requestedAt: null,
        unitPrecision: dish.unitPrecision ?? null,
        servedQuantity: dish.servedAt ? dish.quantity : "0",
        released: true,
        kitchen: null,
        takenBy: "Marcos",
        sentAt: "2026-10-15T19:41:00.000Z",
        extras: extras.map((extra) => ({
          lineId: extra.id,
          name: extra.name!,
          quantity: extra.quantity,
          netAmount: billGross([extra]),
          unitPriceGross: extra.unitPriceGross,
          priceQuantity: extra.priceQuantity ?? "1",
          perDish: 1,
        })),
      };
    });
