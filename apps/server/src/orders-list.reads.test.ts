import { TORTE } from "./testing/venue-dessert.js";
import { DatabaseSync } from "node:sqlite";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { withTransaction } from "@waitron/db";
import { seatedWith, send } from "./testing/bill-venue.js";
import {
  contribute,
  credit,
  departed,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import {
  listOrders,
  listOrdersTablePage,
  ordersPageSql,
  ordersTableSql,
  type OrderListFilter,
} from "./orders-list.js";
import { NO_PENDING_OFF } from "./bill-discounts-off-sql.js";

// Wrapped before the store opens its connections, so every registration of the matcher counts.
let rankCalls = 0;
const register = DatabaseSync.prototype.function;
vi.spyOn(DatabaseSync.prototype, "function").mockImplementation(function (
  this: DatabaseSync,
  ...args: unknown[]
) {
  const callback = args.at(-1) as (...values: unknown[]) => unknown;
  if (args[0] === "waitron_search_rank")
    args[args.length - 1] = (...values: unknown[]) => {
      rankCalls++;
      return callback(...values);
    };
  return Reflect.apply(register, this, args) as void;
} as typeof register);

let venue: OrderVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
  },
});

const ANY: OrderListFilter = {
  status: "all",
  dates: "any",
  credited: false,
  limit: 50,
  scope: "all",
};

/**
 * Three bills, oldest first, that between them make `listOrders` ask every read: a party's open bill
 * holding a cash payment (payments, refunds, tables, staff), an invoiced bill with a corrective
 * (amounts due, correctives), and a debt (a departure).
 */
async function oneOfEach(): Promise<void> {
  const party = await seatedWith(venue, "Small beer", TORTE);
  await contribute(venue, party.tabId, "5.00");
  const invoiced = await placedIssuedBill(venue, "Red wine bottle");
  await credit(venue, invoiced, "2.00", "-2.20");
  await departed(venue, "Croquettes");
}

async function readsFor(limit: number, table = false) {
  return withTransaction(venue.db, async (tx) => {
    const spies = [vi.spyOn(tx, "select"), vi.spyOn(tx, "selectDistinct"), vi.spyOn(tx, "execute")];
    try {
      const page = table
        ? await listOrdersTablePage(tx, ANY, {
            page: limit === 1 ? 1 : 0,
            sortKey: "",
            sortDirection: "descending",
          })
        : await listOrders(tx, { ...ANY, limit });
      return {
        statuses: page.rows.map((row) => row.status),
        reads: spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0),
      };
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
}

describe("reads per page", () => {
  it("asks the same eight reads for three rows of every shape as for fifty, none holding a pending discount", async () => {
    for (let n = 0; n < 17; n++) await oneOfEach();
    const three = await readsFor(3);
    expect(three.statuses).toEqual(["left_without_paying", "waiting_for_payment", "open"]);
    expect(three.reads).toBe(8);
    const fifty = await readsFor(50);
    expect(fifty.statuses).toHaveLength(50);
    expect(fifty.reads).toBe(8);
    expect((await readsFor(1)).reads).toBeLessThanOrEqual(7);
    const table = await readsFor(50, true);
    expect(table.statuses).toHaveLength(50);
    expect(table.reads).toBe(9);
    const last = await readsFor(1, true);
    expect(last.statuses).toEqual(["open"]);
    expect(last.reads).toBe(7);
  });
});

describe("ranking work", () => {
  it("a word search ranks only the orders its other filters keep", async () => {
    for (const day of ["01", "02", "03", "04"]) {
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(`2026-04-${day}T12:00:00.000Z`) });
      try {
        const party = await seatedWith(venue);
        const named = await send(
          venue.app,
          venue.cookie,
          "PUT",
          `/api/parties/${party.partyId}/name`,
          { name: "Quokka", expectedPartyRevision: party.revision },
        );
        expect(named.status).toBe(200);
      } finally {
        vi.useRealTimers();
      }
    }
    async function ranked(dates: OrderListFilter["dates"]) {
      rankCalls = 0;
      const page = await withTransaction(venue.db, (tx) =>
        listOrders(tx, { ...ANY, dates, search: "quokka" }),
      );
      return { rows: page.rows.length, calls: rankCalls };
    }
    const oneDay = {
      cutoverChanges: [],
      from: "2026-04-04",
      to: "2026-04-04",
      timeZone: "Europe/Madrid",
      dayCutover: "05:00",
    };
    expect(await ranked(oneDay)).toEqual({ rows: 1, calls: 1 });
    rankCalls = 0;
    const table = await withTransaction(venue.db, (tx) =>
      listOrdersTablePage(
        tx,
        { ...ANY, dates: oneDay, search: "quokka" },
        { page: 0, sortKey: "total", sortDirection: "descending" },
      ),
    );
    expect(table).toMatchObject({
      total: 1,
      rows: [expect.objectContaining({ partyName: "Quokka" })],
    });
    expect(rankCalls).toBe(2);
    // The control: unfiltered by date, all four are ranked, so the count above is the filter's doing.
    expect((await ranked("any")).rows).toBe(4);
    expect((await ranked("any")).calls).toBeGreaterThanOrEqual(4);
  });
});

/**
 * The wording and choice in `EXPLAIN QUERY PLAN` can change with the SQLite
 * version Node ships and with ANALYZE statistics (none are kept). If a case fails, print the plan in
 * the PR and report it; do not loosen the pattern.
 */
describe("which index a read starts from", () => {
  async function plan(filter: Partial<OrderListFilter>): Promise<string[]> {
    return withTransaction(venue.db, async (tx) => {
      const results: string[] = [];
      const paging = { page: 0, sortKey: "", sortDirection: "descending" } as const;
      for (const query of [
        ordersPageSql({ ...ANY, ...filter }, NO_PENDING_OFF),
        ordersTableSql({ ...ANY, ...filter }, paging, false, NO_PENDING_OFF),
        ordersTableSql({ ...ANY, ...filter }, paging, true, NO_PENDING_OFF),
      ]) {
        const { rows } = await tx.execute<{ detail: string }>(sql`explain query plan ${query}`);
        results.push(rows.map((row) => row.detail).join("\n"));
      }
      return results;
    });
  }

  it("Unpaid at any date reads bills through the status index", async () => {
    for (const result of await plan({ status: "unpaid" }))
      expect(result).toMatch(/working_orders_status_idx/);
  });

  it("a session without report.view reads unfinished bills and today's finished bills", async () => {
    for (const result of await plan({
      status: "all",
      scope: {
        today: {
          cutoverChanges: [],
          from: "2026-10-02",
          to: "2026-10-02",
          timeZone: "Europe/Madrid",
          dayCutover: "05:00",
        },
      },
    }))
      expect(result).toMatch(/working_orders_(taxpayer_status|opened_at)_idx/);
  });

  it("a date range reads bills through the opened-at index", async () => {
    for (const result of await plan({
      dates: {
        cutoverChanges: [],
        from: "2026-03-01",
        to: "2026-03-02",
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
      },
    }))
      expect(result).toMatch(/working_orders_opened_at_idx/);
  });

  // Passes even without rowsSql's `indexed by`; fails only once the planner picks another index.
  it("invoices with no bill are read through the bill-id index, never the credit's", async () => {
    for (const filter of [{}, { status: "unpaid" as const }]) {
      for (const result of await plan(filter)) {
        expect(result).toMatch(
          /^SEARCH s USING INDEX sales_working_order_id_key \(working_order_id=\?\)$/mu,
        );
        expect(result).not.toMatch(/sales_one_credit_uq/u);
      }
    }
  });

  // The control: if this one also names an index, the two above prove nothing.
  it("All at any date reads every bill, through neither index", async () => {
    for (const result of await plan({ status: "all" }))
      expect(result).not.toMatch(/working_orders_(taxpayer_status|opened_at)_idx/);
  });
});
