// A stand-in for boot's `core.seatTable` (apps/server/src/parties.ts), which a module cannot import.
// It reproduces the table read, the `table.not_found`/`table.inactive`/`tab.already_open` guards on
// a table a party holds, and these writes of seating: a party, the `working_orders` insert whose id
// is the tab id, opened from the dashboard as boot binds it, and the party's membership of the
// table. The order number is a counter; the verbs ignore it.
//
// Its booking-payment verbs (apps/server/src/booking-advance.ts) record what they are asked; an
// issue writes a bare `sales` row in series "F" with no fiscal record, so `booking_advances` can
// name it, and a description reads that row as left untouched.
//
// `table.inactive`/`tab.already_open` are apps/server's codes, declared here so the package's
// production errors.ts does not claim them.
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
import type { CoreServices, IssueBookingAdvanceRequest } from "@waitron/module";

declare module "@waitron/shared" {
  interface ErrorParams {
    "table.inactive": { tableId: string };
    "tab.already_open": { tableId: string };
  }
}

export interface FakeCoreConfig {
  nodeId: string;
}

let nextOrderNumber = 0;

export interface FakeCore extends CoreServices {
  issued: IssueBookingAdvanceRequest[];
  emailed: { saleId: string; requestKey: string; personId: string; recipient: string }[];
}

export function fakeCore(cfg: FakeCoreConfig): FakeCore {
  const issued: IssueBookingAdvanceRequest[] = [];
  const emailed: FakeCore["emailed"] = [];
  const kinds = new Map<string, "ticket" | "full">();
  return {
    issued,
    emailed,
    bookingAdvances: {
      withIssuance: (db, fn) => withTransaction(db, fn),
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
      async describeAdvances(tx, saleIds) {
        const rows = await tx
          .select({ id: sales.id, number: sales.invoiceNumber, total: sales.total })
          .from(sales)
          .where(inArray(sales.id, [...saleIds]));
        const byId = new Map(rows.map((row) => [row.id, row]));
        return saleIds.map((saleId) => {
          const row = byId.get(saleId)!;
          return {
            saleId,
            documentSaleId: saleId,
            invoiceNumber: `F/${row.number}`,
            issuedOn: "2026-12-07",
            total: centsToDecimal(row.total),
            kind: kinds.get(saleId) ?? "ticket",
          };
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
    bookingTableOffLayout: async () => undefined,
    async seatTable(tx: Transaction, req) {
      const [table] = await tx
        .select({ inService: tableInService(diningTables.id) })
        .from(diningTables)
        .where(eq(diningTables.id, req.tableId));
      if (table === undefined) throw new AppError("table.not_found", { tableId: req.tableId });
      if (!table.inService) throw new AppError("table.inactive", { tableId: req.tableId });
      const [held] = await tx
        .select({ id: partyTables.id })
        .from(partyTables)
        .where(and(eq(partyTables.tableId, req.tableId), isNull(partyTables.leftAt)));
      if (held !== undefined) throw new AppError("tab.already_open", { tableId: req.tableId });
      const [party] = await tx
        .insert(parties)
        .values({ guestCount: req.guestCount, openedBy: req.operatorId })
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
      await tx.insert(partyTables).values({ partyId: party!.id, tableId: req.tableId });
      return { tabId, partyId: party!.id };
    },
  };
}
