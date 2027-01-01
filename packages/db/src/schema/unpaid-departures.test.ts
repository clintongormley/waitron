import { seedPerson } from "../testing/seed.js";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Transaction } from "../client.js";
import { checkFailed, refusalOn, triggerRaised } from "../constraint-target.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { FOREIGN_KEY_VIOLATION, UNIQUE_VIOLATION } from "../sql-state.js";
import { isRefusal } from "../unique-violation.js";
import { withTransaction } from "../tenancy.js";
import { captureError } from "../testing/errors.js";
import { seedDevice, seedNode, seedVenue, seedWorkingOrder } from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import { billReopenings } from "./bill-reopenings.js";
import { parties } from "./parties.js";
import { sales } from "./sales.js";
import { invoiceSeries } from "./series.js";
import { standingDeparture, unpaidDepartures } from "./unpaid-departures.js";

/** An order opened from the dashboard, needing no device. */
const DASHBOARD = { source: "dashboard", deviceId: null } as const;
const STAFF = "cccccccc-0000-4000-8000-000000000001";
const SUPERVISOR = "cccccccc-0000-4000-8000-000000000002";
const MISSING = "cccccccc-3333-4000-8000-0000000000ff";
const AT = "2026-10-01T21:00:00.000Z";

let nodeId = "";
let seriesId = "";
let deviceId = "";
let nextOrder = 0;

describe("unpaid_departures", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], resetPerTest: false });

  function inTx<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return withTransaction(suite.db, fn);
  }

  beforeAll(async () => {
    const db = suite.db;
    await seedPerson(db, { id: STAFF });
    await seedPerson(db, { id: SUPERVISOR, displayName: "Supervisor" });
    await seedVenue(db, {
      name: "Loc",
      invoiceLocales: ["es"],
    });
    nodeId = await seedNode(db);
    const [series] = await db
      .insert(invoiceSeries)
      .values({ nodeId, code: "FA", purpose: "standard" })
      .returning({ id: invoiceSeries.id });
    seriesId = series!.id;
    ({ deviceId } = await seedDevice(db));
  });

  /** A party, one bill of it and that bill's unsettled invoice. */
  async function invoicedBill(): Promise<{ partyId: string; billId: string; saleId: string }> {
    nextOrder += 1;
    const orderNumber = nextOrder;
    return inTx(async (tx) => {
      const [party] = await tx
        .insert(parties)
        .values({ openedBy: STAFF })
        .returning({ id: parties.id });
      const bill = await seedWorkingOrder(tx, {
        ...DASHBOARD,
        nodeId,
        orderNumber,
        status: "placed",
        openedAt: AT,
        partyId: party!.id,
      });
      const [sale] = await tx
        .insert(sales)
        .values({
          source: "device",
          deviceId,
          nodeId,
          seriesId,
          invoiceNumber: orderNumber,
          issuedAt: AT,
          issuedOffsetMinutes: 120,
          total: 3000,
          vatBreakdown: [],
          locale: "es",
          invoiceLocales: ["es"],
          fiscalBackend: "verifactu",
          fiscalState: "recorded",
          workingOrderId: bill.id,
        })
        .returning({ id: sales.id });
      return { partyId: party!.id, billId: bill.id, saleId: sale!.id };
    });
  }

  function departure(
    of: { partyId: string; billId: string; saleId: string },
    overrides: Partial<typeof unpaidDepartures.$inferInsert> = {},
  ): typeof unpaidDepartures.$inferInsert {
    return {
      partyId: of.partyId,
      workingOrderId: of.billId,
      saleId: of.saleId,
      amount: 3000,
      reason: "Se marcharon sin pagar",
      recordedBy: STAFF,
      authorizedBy: SUPERVISOR,
      source: "device",
      deviceId,
      reopenings: 0,
      ...overrides,
    };
  }

  async function recorded(): Promise<string> {
    const bill = await invoicedBill();
    const [row] = await inTx((tx) =>
      tx.insert(unpaidDepartures).values(departure(bill)).returning({ id: unpaidDepartures.id }),
    );
    return row!.id;
  }

  it("keeps what was recorded, with when", async () => {
    const bill = await invoicedBill();
    const [row] = await inTx((tx) =>
      tx.insert(unpaidDepartures).values(departure(bill)).returning(),
    );
    expect(row).toEqual({
      id: expect.any(String),
      partyId: bill.partyId,
      workingOrderId: bill.billId,
      saleId: bill.saleId,
      amount: 3000,
      reason: "Se marcharon sin pagar",
      recordedBy: STAFF,
      authorizedBy: SUPERVISOR,
      source: "device",
      deviceId,
      reopenings: 0,
      recordedAt: expect.any(String),
    });
  });

  it("keeps a departure with no party", async () => {
    const bill = await invoicedBill();
    const [row] = await inTx((tx) =>
      tx
        .insert(unpaidDepartures)
        .values(departure(bill, { partyId: null }))
        .returning(),
    );
    expect(row).toMatchObject({ partyId: null, workingOrderId: bill.billId, saleId: bill.saleId });
  });

  it("refuses a second departure of the same bill with no reopening between", async () => {
    const bill = await invoicedBill();
    await inTx((tx) => tx.insert(unpaidDepartures).values(departure(bill)));
    const error = await captureError(() =>
      inTx((tx) => tx.insert(unpaidDepartures).values(departure(bill))),
    );
    expect(
      refusalOn(error, UNIQUE_VIOLATION, {
        table: "unpaid_departures",
        columns: ["working_order_id", "reopenings"],
      }),
    ).toBe(true);
  });

  it("keeps a second departure of the same bill recorded after a reopening", async () => {
    const bill = await invoicedBill();
    await inTx((tx) => tx.insert(unpaidDepartures).values(departure(bill)));
    await inTx((tx) => tx.insert(unpaidDepartures).values(departure(bill, { reopenings: 1 })));
    const rows = await inTx((tx) =>
      tx
        .select({ reopenings: unpaidDepartures.reopenings })
        .from(unpaidDepartures)
        .where(eq(unpaidDepartures.workingOrderId, bill.billId))
        .orderBy(unpaidDepartures.reopenings),
    );
    expect(rows).toEqual([{ reopenings: 0 }, { reopenings: 1 }]);
  });

  it("refuses a departure counting fewer than no reopenings", async () => {
    const bill = await invoicedBill();
    const error = await captureError(() =>
      inTx((tx) => tx.insert(unpaidDepartures).values(departure(bill, { reopenings: -1 }))),
    );
    expect(checkFailed(error, "unpaid_departures_reopenings_ck")).toBe(true);
  });

  it("refuses a departure counting part of a reopening", async () => {
    const bill = await invoicedBill();
    const error = await captureError(() =>
      inTx((tx) => tx.insert(unpaidDepartures).values(departure(bill, { reopenings: 0.5 }))),
    );
    expect(checkFailed(error, "unpaid_departures_reopenings_ck")).toBe(true);
  });

  it.each([
    ["party", { partyId: MISSING }],
    ["bill", { workingOrderId: MISSING }],
    ["sale", { saleId: MISSING }],
    ["device", { deviceId: MISSING }],
    ["recorder", { recordedBy: MISSING }],
    ["authoriser", { authorizedBy: MISSING }],
  ] as const)("refuses a departure naming no %s", async (_, overrides) => {
    const bill = await invoicedBill();
    const error = await captureError(() =>
      inTx((tx) => tx.insert(unpaidDepartures).values(departure(bill, overrides))),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it.each([
    ["nothing", 0],
    ["a negative amount", -1],
  ])("refuses a departure owing %s", async (_, amount) => {
    const bill = await invoicedBill();
    const error = await captureError(() =>
      inTx((tx) => tx.insert(unpaidDepartures).values(departure(bill, { amount }))),
    );
    expect(checkFailed(error, "unpaid_departures_amount_ck")).toBe(true);
    const rows = await inTx((tx) =>
      tx.select().from(unpaidDepartures).where(eq(unpaidDepartures.workingOrderId, bill.billId)),
    );
    expect(rows).toEqual([]);
  });

  const NOBODY = { recordedBy: null, authorizedBy: null };
  const DAY_CLOSE = { source: "business_day_close", deviceId: null } as const;

  it("keeps a bill the day close left unpaid, naming nobody", async () => {
    const bill = await invoicedBill();
    const [row] = await inTx((tx) =>
      tx
        .insert(unpaidDepartures)
        .values(departure(bill, { ...NOBODY, ...DAY_CLOSE }))
        .returning(),
    );
    expect(row).toMatchObject({ ...NOBODY, ...DAY_CLOSE });
  });

  it.each([
    ["nobody from a till", NOBODY],
    ["nobody from the dashboard", { ...NOBODY, ...DASHBOARD }],
    ["a till departure with no recorder", { recordedBy: null }],
    ["a till departure with no authoriser", { authorizedBy: null }],
    ["a person on a day-close row", DAY_CLOSE],
    ["a recorder on a day-close row", { ...DAY_CLOSE, authorizedBy: null }],
    ["an authoriser on a day-close row", { ...DAY_CLOSE, recordedBy: null }],
  ] satisfies [string, Partial<typeof unpaidDepartures.$inferInsert>][])(
    "refuses %s",
    async (_, overrides) => {
      const bill = await invoicedBill();
      const error = await captureError(() =>
        inTx((tx) => tx.insert(unpaidDepartures).values(departure(bill, overrides))),
      );
      expect(checkFailed(error, "unpaid_departures_person_ck")).toBe(true);
    },
  );

  it("refuses an UPDATE and leaves the row as written", async () => {
    const id = await recorded();
    const error = await captureError(() =>
      inTx((tx) =>
        tx.update(unpaidDepartures).set({ amount: 1 }).where(eq(unpaidDepartures.id, id)),
      ),
    );
    expect(triggerRaised(error, "unpaid_departures is append-only")).toBe(true);
    const [row] = await inTx((tx) =>
      tx.select().from(unpaidDepartures).where(eq(unpaidDepartures.id, id)),
    );
    expect(row!.amount).toBe(3000);
  });

  it("refuses a DELETE and leaves the row in place", async () => {
    const id = await recorded();
    const error = await captureError(() =>
      inTx((tx) => tx.delete(unpaidDepartures).where(eq(unpaidDepartures.id, id))),
    );
    expect(triggerRaised(error, "unpaid_departures is append-only")).toBe(true);
    const rows = await inTx((tx) =>
      tx.select().from(unpaidDepartures).where(eq(unpaidDepartures.id, id)),
    );
    expect(rows).toHaveLength(1);
  });

  describe("standingDeparture", () => {
    type Bill = Awaited<ReturnType<typeof invoicedBill>>;

    const leave = (bill: Bill, reopenings: number) =>
      inTx((tx) => tx.insert(unpaidDepartures).values(departure(bill, { reopenings })));

    /** The bill reopened by a person, or by the box itself, and closed again. */
    const reopen = (bill: Bill, by: "person" | "box") =>
      inTx(async (tx) => {
        const [row] = await tx
          .insert(billReopenings)
          .values({
            workingOrderId: bill.billId,
            reopenedAt: AT,
            reopenedBy: by === "person" ? STAFF : null,
            reopenedByClose: by === "box",
            statusBefore: "placed",
            partyAtReopening: bill.partyId,
            reopenedVersionId: bill.saleId,
          })
          .returning({ id: billReopenings.id });
        await tx
          .update(billReopenings)
          .set({ closedAt: AT, closedHow: "day_close" })
          .where(eq(billReopenings.id, row!.id));
      });

    /** The reopenings counted by each standing row, read each way the product reads them. */
    const standing = (bill: Bill) =>
      inTx(async (tx) => {
        const built = await tx
          .select({ reopenings: unpaidDepartures.reopenings })
          .from(unpaidDepartures)
          .where(standingDeparture(unpaidDepartures, bill.billId));
        const raw = tx.all<{ reopenings: number }>(
          sql`select ud.reopenings from working_orders wo
            join unpaid_departures ud on ${standingDeparture(sql`ud`, sql`wo.id`)}
            where wo.id = ${bill.billId}`,
        );
        expect(raw).toEqual(built);
        return built.map(({ reopenings }) => reopenings);
      });

    it("holds for a bill never reopened", async () => {
      const bill = await invoicedBill();
      await leave(bill, 0);
      expect(await standing(bill)).toEqual([0]);
    });

    it("does not hold once a person has reopened the bill", async () => {
      const bill = await invoicedBill();
      await leave(bill, 0);
      await reopen(bill, "person");
      expect(await standing(bill)).toEqual([]);
    });

    it("still holds when the box itself reopened the bill", async () => {
      const bill = await invoicedBill();
      await leave(bill, 0);
      await reopen(bill, "box");
      expect(await standing(bill)).toEqual([0]);
    });

    it("holds for the last row alone of a bill left again after a reopening", async () => {
      const bill = await invoicedBill();
      await leave(bill, 0);
      await reopen(bill, "person");
      await leave(bill, 1);
      expect(await standing(bill)).toEqual([1]);
    });

    it("does not count another bill's reopening", async () => {
      const [bill, other] = [await invoicedBill(), await invoicedBill()];
      await leave(bill, 0);
      await reopen(other, "person");
      expect(await standing(bill)).toEqual([0]);
    });
  });
});
