import { unusedBookingRoom } from "@waitron/venue-service/testing/booking-room.js";
// A stand-in for boot's `core.seatTable` (apps/server/src/parties.ts), which a module cannot import.
// It reproduces the table read, the `table.not_found`/`table.inactive`/`tab.already_open` guards on
// a table a party holds, and these writes of seating: a party, the `working_orders` insert whose id
// is the tab id, opened from the dashboard as boot binds it, and the party's membership of the
// table. The order number is a counter; the verbs ignore it.
//
// Its booking-payment verbs (apps/server/src/booking-advance.ts) record what they are asked; an
// issue writes a bare `sales` row in series "F" with no fiscal record, so `booking_advances` can
// name it, a description reads that row as left untouched until a credit names it (its corrective
// then dated 2026-12-07, and never emailed nor taken off by a bill), and a credit refuses as core
// does unless the waiting payments are exactly those confirmed; a give-back refuses
// `advance.not_waiting` once a credit has named the payment, and `refuseWaitingAdvances` refuses
// until then.
//
// `table.inactive`/`tab.already_open`/`advance.not_waiting` are apps/server's codes, declared here
// so the package's production errors.ts does not claim them.
import "@waitron/shared";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { AppError, centsToDecimal, decimalToCents } from "@waitron/shared";
import {
  tableInService,
  diningTables,
  invoiceSeries,
  parties,
  partyTables,
  sales,
  withTransaction,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import type {
  BookingPaymentDelivery,
  CoreServices,
  CreditBookingAdvancesRequest,
  IssueBookingAdvanceRequest,
} from "@waitron/module";
import {
  createBooking,
  updateBooking,
  type BookingCloser,
  type UpdateBookingPatch,
} from "../bookings.js";

declare module "@waitron/shared" {
  interface ErrorParams {
    "table.inactive": { tableId: string };
    "tab.already_open": { tableId: string };
    "advance.not_waiting": { advanceSaleId: string };
  }
}

export interface FakeCoreConfig {
  nodeId: string;
}

let nextOrderNumber = 0;

export interface FakeCore extends CoreServices {
  issued: IssueBookingAdvanceRequest[];
  /** What a read of the ways a payment's document can go answers; none until a test sets some. */
  ways: BookingPaymentDelivery;
  /** The table each of those reads named. */
  waysAsked: (string | null)[];
  emailed: { saleId: string; requestKey: string; personId: string; recipient: string }[];
  credited: CreditBookingAdvancesRequest[];
}

export function fakeCore(cfg: FakeCoreConfig): FakeCore {
  const issued: IssueBookingAdvanceRequest[] = [];
  const emailed: FakeCore["emailed"] = [];
  const credited: CreditBookingAdvancesRequest[] = [];
  let correctiveNumbers = 0;
  const creditOf = (saleId: string) => credited.find((req) => req.saleIds.includes(saleId));
  const isCredited = (saleId: string) => creditOf(saleId) !== undefined;
  const kinds = new Map<string, "ticket" | "full">();
  const describe = async (tx: Transaction, saleIds: readonly string[]) => {
    const rows = await tx
      .select({ id: sales.id, number: sales.invoiceNumber, total: sales.total })
      .from(sales)
      .where(inArray(sales.id, [...saleIds]));
    const byId = new Map(rows.map((row) => [row.id, row]));
    return saleIds.map((saleId) => {
      const row = byId.get(saleId)!;
      const total = centsToDecimal(row.total);
      return {
        saleId,
        place: "outside_waitron" as const,
        documentSaleId: saleId,
        invoiceNumber: `F/${row.number}`,
        issuedOn: "2026-12-07",
        total,
        kind: kinds.get(saleId) ?? ("ticket" as const),
        waiting: !isCredited(saleId),
        left: isCredited(saleId) ? null : total,
        outcome: !isCredited(saleId)
          ? null
          : creditOf(saleId)!.outcome === "kept"
            ? { kind: "kept" as const, on: "2026-12-07" }
            : { kind: "given_back" as const, on: "2026-12-07", place: "outside_waitron" as const },
        correctiveGoes: isCredited(saleId) ? null : ("none" as const),
        usedOn: null,
      };
    });
  };
  const waysAsked: (string | null)[] = [];
  const fake: FakeCore = {
    issued,
    ways: {
      drawers: [],
      receipt: { printers: [], startsOn: null },
      invoice: { printers: [], startsOn: null },
      emailAvailable: false,
    },
    waysAsked,
    emailed,
    credited,
    bookingAdvances: {
      applySeatedAdvances: async () => {},
      withIssuance: (db, fn) => withTransaction(db, fn),
      async readBookingPaymentDelivery(_tx, tableId) {
        waysAsked.push(tableId);
        return fake.ways;
      },
      async issueBookingAdvance(tx, req) {
        issued.push(req);
        let [series] = await tx
          .select({ id: invoiceSeries.id })
          .from(invoiceSeries)
          .where(and(eq(invoiceSeries.nodeId, cfg.nodeId), eq(invoiceSeries.code, "F")));
        series ??= (
          await tx
            .insert(invoiceSeries)
            .values({ nodeId: cfg.nodeId, code: "F", purpose: "full" })
            .returning({ id: invoiceSeries.id })
        )[0]!;
        const numbered = await tx
          .select({ id: sales.id })
          .from(sales)
          .where(eq(sales.seriesId, series.id));
        const [sale] = await tx
          .insert(sales)
          .values({
            source: "dashboard",
            nodeId: cfg.nodeId,
            seriesId: series.id,
            invoiceNumber: numbered.length + 1,
            issuedAt: "2026-12-07T11:00:00.000Z",
            issuedOffsetMinutes: 60,
            total: decimalToCents(req.amount),
            vatBreakdown: [],
            locale: "es-ES",
            invoiceLocales: ["es-ES"],
            fiscalBackend: "none",
            fiscalState: "not_applicable",
          })
          .returning({ id: sales.id });
        kinds.set(sale!.id, req.invoice.kind);
        return { saleId: sale!.id };
      },
      describeAdvances: describe,
      async creditBookingAdvances(tx, req) {
        const waiting = (await describe(tx, req.saleIds)).filter((payment) => payment.waiting);
        const named = new Map(req.payments.map((payment) => [payment.saleId, payment]));
        const confirmed =
          named.size === req.payments.length &&
          named.size === waiting.length &&
          waiting.every((payment) => {
            const shown = named.get(payment.saleId);
            return shown?.amount === payment.left && shown.invoiceNumber === payment.invoiceNumber;
          });
        if (!confirmed) throw new AppError("booking.payments_changed", {});
        if (waiting.length === 0) return [];
        credited.push(req);
        return waiting.map(({ saleId }) => ({
          saleId,
          correctiveSaleId: randomUUID(),
          invoiceNumber: `R/${++correctiveNumbers}`,
          emailed: false,
        }));
      },
      async refuseWaitingAdvances(tx, saleIds) {
        if ((await describe(tx, saleIds)).some(({ waiting }) => waiting))
          throw new AppError("booking.payments_changed", {});
      },
      async giveBackBookingAdvance(tx, req) {
        const [payment] = await describe(tx, [req.saleId]);
        if (!payment!.waiting) {
          throw new AppError("advance.not_waiting", { advanceSaleId: req.saleId });
        }
        return this.creditBookingAdvances(tx, {
          saleIds: [req.saleId],
          payments: [req.payment],
          place: req.place,
          note: req.note,
          outcome: "given_back",
          authz: req.authz,
          personId: req.personId,
        });
      },
      async emailBookingAdvance(_tx, saleId, req) {
        emailed.push({ saleId, ...req });
        return { id: randomUUID(), status: "queued" };
      },
    },
    floorPlanSets: {
      copyLayouts: () => Promise.reject(new Error("unused floor plan sets")),
      readLayouts: () => Promise.reject(new Error("unused floor plan sets")),
      zonesShowing: () => Promise.reject(new Error("unused floor plan sets")),
    },
    floorDeletion: {
      removeSets: async () => {},
      readImpact: async () => {
        throw new Error("unused floor deletion");
      },
      clear: async () => {
        throw new Error("unused floor deletion");
      },
    },
    bookingRoom: {
      ...unusedBookingRoom(),
      day: async () => ({ periods: [], zones: [] }),
      async read(tx, { arrivals }) {
        const rows = await tx
          .select({ id: diningTables.id, zoneId: diningTables.zoneId })
          .from(diningTables);
        const units = rows.map(({ id, zoneId }, order) => ({
          tableIds: [id],
          zoneId,
          order,
          seats: 0,
        }));
        return {
          layoutOf: new Map([...arrivals.keys()].map((id) => [id, "floor"])),
          layouts: new Map([["floor", { units, tables: [] }]]),
          inUse: [],
        };
      },
      arrival: async (_tx, { date, time }) => ({
        instant: new Date(`${date}T${time}Z`),
        businessDay: date,
      }),
    },
    bookingTableOffLayout: async () => undefined,
    async seatTable(tx: Transaction, req) {
      for (const tableId of req.tableIds) {
        const [table] = await tx
          .select({ inService: tableInService(diningTables.id) })
          .from(diningTables)
          .where(eq(diningTables.id, tableId));
        if (table === undefined) throw new AppError("table.not_found", { tableId });
        if (!table.inService) throw new AppError("table.inactive", { tableId });
        const [held] = await tx
          .select({ id: partyTables.id })
          .from(partyTables)
          .where(and(eq(partyTables.tableId, tableId), isNull(partyTables.leftAt)));
        if (held !== undefined) throw new AppError("tab.already_open", { tableId });
      }
      const [party] = await tx
        .insert(parties)
        .values({ guestCount: req.guestCount, openedBy: req.operatorId, name: req.name })
        .returning({ id: parties.id });
      const tabId = randomUUID();
      nextOrderNumber += 1;
      await tx.insert(workingOrders).values({
        id: tabId,
        source: "dashboard",
        deviceId: null,
        nodeId: cfg.nodeId,
        orderNumber: nextOrderNumber,
        partyId: party!.id,
        dining: "eat_in",
      });
      await tx
        .insert(partyTables)
        .values(req.tableIds.map((tableId) => ({ partyId: party!.id, tableId })));
      return { tabId, partyId: party!.id };
    },
  };
  return fake;
}

const unasked = () => Promise.reject(new Error("core asked about a booking with no payments"));

/** Closes a booking that has no payments, confirming none, so core is never asked. */
export const UNPAID_CLOSER: BookingCloser = {
  core: { creditBookingAdvances: unasked },
  payments: [],
  managementSessionId: "unused",
  personId: "unused",
};

export function createTestBooking(
  tx: Transaction,
  input: Parameters<typeof createBooking>[1],
  checkLayout?: CoreServices["bookingTableOffLayout"],
) {
  const core = fakeCore({ nodeId: "unused" });
  return createBooking(tx, input, checkLayout, core.bookingRoom);
}

export function updateTestBooking(
  tx: Transaction,
  id: string,
  patch: UpdateBookingPatch,
  checkLayout?: CoreServices["bookingTableOffLayout"],
) {
  return updateBooking(tx, id, patch, checkLayout, fakeCore({ nodeId: "unused" }).bookingRoom);
}
