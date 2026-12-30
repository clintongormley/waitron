import { count, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../client.js";
import { checkFailed, refusalOn, triggerRaised } from "../constraint-target.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { UNIQUE_VIOLATION } from "../sql-state.js";
import { withTransaction } from "../tenancy.js";
import { captureError } from "../testing/errors.js";
import { seedDevice, seedNode, seedPerson, seedVenue, seedWorkingOrder } from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import {
  REOPENED_BILL_CLOSE_REFUSAL,
  REOPENED_BILL_DOCUMENT_REFUSAL,
  REOPENED_BILL_PAYMENT_REFUSAL,
  REOPENED_BILL_RETURN_REFUSAL,
  REOPENING_CHANGE_REFUSAL,
  REOPENING_DELETE_REFUSAL,
  REOPENING_INSERT_REFUSAL,
  TRANSITION_REFUSAL,
} from "../trigger-refusals.js";
import { billReopenings } from "./bill-reopenings.js";
import { workingOrders } from "./orders.js";
import { parties } from "./parties.js";
import { saleReissues, saleSettlements, sales, tenders } from "./sales.js";
import { invoiceSeries } from "./series.js";

const PERSON = "cccccccc-0000-4000-8000-000000000001";
const AT = "2026-12-08T12:00:00.000Z";
const LATER = "2026-12-08T13:00:00.000Z";
/** Earlier than every other time here, as after a clock stepped back. */
const EARLIER = "2026-12-08T11:00:00.000Z";

const HARBOUR = {
  counterpartyTaxId: "B12345674",
  counterpartyLegalName: "Harbour Foods",
  counterpartyCountryCode: "ES",
};
const LIGHTHOUSE = { ...HARBOUR, counterpartyTaxId: "A58818501" };

describe("bill_reopenings and the triggers that hold a reopened bill", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  let db: Database;
  let nodeId: string;
  let seriesId: string;
  let nextInvoice = 0;

  beforeEach(async () => {
    db = suite.db;
    nextInvoice = 0;
    await seedPerson(db, { id: PERSON, displayName: "Cashier" });
    await seedVenue(db, { name: "Reopenings", invoiceLocales: ["es"] });
    nodeId = await seedNode(db);
    const [series] = await db
      .insert(invoiceSeries)
      .values({ nodeId, code: "RB", purpose: "standard" })
      .returning({ id: invoiceSeries.id });
    seriesId = series!.id;
  });

  /** A closed bill and the receipt issued for it. */
  async function closedBill(
    status: "placed" | "settled",
    extra: { partyId?: string; billNumber?: number } = {},
    sale: Partial<typeof sales.$inferInsert> = {},
  ): Promise<{ billId: string; saleId: string }> {
    const bill = await seedWorkingOrder(db, {
      deviceId: null,
      nodeId,
      status,
      openedAt: AT,
      ...(status === "settled" ? { settledAt: AT } : {}),
      ...extra,
    });
    return { billId: bill.id, saleId: await issue({ workingOrderId: bill.id, ...sale }) };
  }

  async function issue(of: Partial<typeof sales.$inferInsert>): Promise<string> {
    nextInvoice += 1;
    const [sale] = await db
      .insert(sales)
      .values({
        source: "operator_script",
        nodeId,
        seriesId,
        invoiceNumber: nextInvoice,
        issuedAt: AT,
        issuedOffsetMinutes: 0,
        total: 1000,
        vatBreakdown: [],
        locale: "es",
        invoiceLocales: ["es"],
        fiscalBackend: "none",
        fiscalState: "not_applicable",
        ...of,
      })
      .returning({ id: sales.id });
    return sale!.id;
  }

  async function reopen(
    billId: string,
    saleId: string,
    statusBefore: "placed" | "settled",
    other: Partial<typeof billReopenings.$inferInsert> = {},
  ): Promise<string> {
    const [row] = await db
      .insert(billReopenings)
      .values({
        workingOrderId: billId,
        reopenedAt: LATER,
        reopenedBy: PERSON,
        statusBefore,
        settledAtBefore: statusBefore === "settled" ? AT : null,
        reopenedVersionId: saleId,
        ...other,
      })
      .returning({ id: billReopenings.id });
    return row!.id;
  }

  function closeReopening(id: string, how: "unchanged" | "printed" = "unchanged") {
    return withTransaction(db, async (tx) =>
      tx
        .update(billReopenings)
        .set({ closedAt: LATER, closedBy: PERSON, closedHow: how })
        .where(eq(billReopenings.id, id)),
    );
  }

  function update(billId: string, set: string): Promise<unknown> {
    return withTransaction(db, async (tx) =>
      tx.run(sql`update working_orders set ${sql.raw(set)} where id = ${billId}`),
    );
  }

  async function bill(billId: string) {
    const [row] = await db.select().from(workingOrders).where(eq(workingOrders.id, billId));
    return row!;
  }

  async function salesCount(): Promise<number> {
    const [row] = await db.select({ n: count() }).from(sales);
    return row!.n;
  }

  /** A bill reopened and back to `open`, as Reopen leaves it. */
  async function reopenedBill(
    status: "placed" | "settled",
    extra: { partyId?: string; billNumber?: number } = {},
  ) {
    const closed = await closedBill(status, extra);
    const reopeningId = await reopen(closed.billId, closed.saleId, status);
    await update(
      closed.billId,
      `status = 'open'${status === "settled" ? ", settled_at = null" : ""}`,
    );
    return { ...closed, reopeningId };
  }

  describe("a closed bill going back to open", () => {
    it.each(["placed", "settled"] as const)(
      "a %s bill with a sale goes back to open while its reopening is open, and files nothing",
      async (status) => {
        const { billId, saleId } = await closedBill(status);
        await reopen(billId, saleId, status);
        const before = await salesCount();
        await update(billId, `status = 'open'${status === "settled" ? ", settled_at = null" : ""}`);
        const row = await bill(billId);
        expect(row.status).toBe("open");
        expect(row.settledAt).toBeNull();
        expect(await salesCount()).toBe(before);
      },
    );

    it.each(["placed", "settled"] as const)(
      "a %s bill with a sale and no reopening does not go back to open",
      async (status) => {
        const { billId } = await closedBill(status);
        const error = await captureError(() =>
          update(billId, `status = 'open'${status === "settled" ? ", settled_at = null" : ""}`),
        );
        expect(triggerRaised(error, TRANSITION_REFUSAL)).toBe(true);
        expect((await bill(billId)).status).toBe(status);
      },
    );

    it.each(["placed", "settled"] as const)(
      "a %s bill whose only reopening is closed does not go back to open",
      async (status) => {
        const { billId, saleId } = await closedBill(status);
        await closeReopening(await reopen(billId, saleId, status));
        const error = await captureError(() =>
          update(billId, `status = 'open'${status === "settled" ? ", settled_at = null" : ""}`),
        );
        expect(triggerRaised(error, TRANSITION_REFUSAL)).toBe(true);
      },
    );

    it("a settled bill does not go back to open keeping its settled time", async () => {
      const { billId, saleId } = await closedBill("settled");
      await reopen(billId, saleId, "settled");
      const error = await captureError(() => update(billId, `status = 'open'`));
      expect(triggerRaised(error, TRANSITION_REFUSAL)).toBe(true);
      expect((await bill(billId)).status).toBe("settled");
    });

    it("a reopened bill does not change its label on the way back to open", async () => {
      const { billId, saleId } = await closedBill("placed");
      await reopen(billId, saleId, "placed");
      const error = await captureError(() => update(billId, `status = 'open', label = 'Window'`));
      expect(triggerRaised(error, TRANSITION_REFUSAL)).toBe(true);
    });

    it("a bill settled since its reopening was written does not go back to open", async () => {
      const { billId, saleId } = await closedBill("placed");
      await reopen(billId, saleId, "placed");
      await update(billId, `status = 'settled', settled_at = '${AT}'`);
      const error = await captureError(() => update(billId, `status = 'open', settled_at = null`));
      expect(triggerRaised(error, TRANSITION_REFUSAL)).toBe(true);
    });
  });

  describe("one open reopening per bill", () => {
    it("refuses a second open reopening of the same bill", async () => {
      const { billId, saleId } = await closedBill("placed");
      await reopen(billId, saleId, "placed");
      const error = await captureError(() => reopen(billId, saleId, "placed"));
      expect(
        refusalOn(error, UNIQUE_VIOLATION, {
          table: "bill_reopenings",
          columns: ["working_order_id"],
        }),
      ).toBe(true);
    });

    it("accepts a new reopening once the last one is closed", async () => {
      const { billId, saleId } = await closedBill("placed");
      await closeReopening(await reopen(billId, saleId, "placed"));
      await reopen(billId, saleId, "placed");
      const rows = await db
        .select()
        .from(billReopenings)
        .where(eq(billReopenings.workingOrderId, billId));
      expect(rows).toHaveLength(2);
    });
  });

  describe("a reopened bill closes only once its reopening is closed", () => {
    it.each([
      ["placed", "status = 'placed'"],
      ["settled", `status = 'settled', settled_at = '${LATER}'`],
      ["abandoned", "status = 'abandoned'"],
    ])("refuses going to %s while the reopening is open", async (_to, set) => {
      const { billId } = await reopenedBill("placed");
      const error = await captureError(() => update(billId, set));
      expect(triggerRaised(error, REOPENED_BILL_CLOSE_REFUSAL)).toBe(true);
      expect((await bill(billId)).status).toBe("open");
    });

    it.each([
      ["placed", "status = 'placed'", null],
      ["settled", `status = 'settled', settled_at = '${AT}'`, AT],
    ] as const)(
      "accepts a bill reopened from %s going back to it once the reopening is closed",
      async (before, set, settledAt) => {
        const { billId, reopeningId } = await reopenedBill(before);
        // Another bill's later reopening, from the other status, decides nothing here.
        await reopenedBill(before === "placed" ? "settled" : "placed");
        await closeReopening(reopeningId);
        await update(billId, set);
        expect(await bill(billId)).toMatchObject({ status: before, settledAt });
      },
    );

    it.each([
      ["placed", "settled", `status = 'settled', settled_at = '${AT}'`],
      ["placed", "abandoned", "status = 'abandoned'"],
      ["settled", "placed", "status = 'placed'"],
      ["settled", "settled at another time", `status = 'settled', settled_at = '${LATER}'`],
      ["settled", "abandoned", "status = 'abandoned'"],
    ] as const)(
      "refuses a bill reopened from %s going to %s once the reopening is closed",
      async (before, _to, set) => {
        const { billId, reopeningId } = await reopenedBill(before);
        await closeReopening(reopeningId);
        const error = await captureError(() => update(billId, set));
        expect(triggerRaised(error, REOPENED_BILL_RETURN_REFUSAL)).toBe(true);
        expect((await bill(billId)).status).toBe("open");
      },
    );

    it("goes back to what the latest reopening recorded, even one dated before the first", async () => {
      const { billId, saleId, reopeningId } = await reopenedBill("placed");
      await closeReopening(reopeningId);
      await update(billId, "status = 'placed'");
      await update(billId, `status = 'settled', settled_at = '${AT}'`);
      const second = await reopen(billId, saleId, "settled", { reopenedAt: EARLIER });
      await update(billId, "status = 'open', settled_at = null");
      await withTransaction(db, async (tx) =>
        tx
          .update(billReopenings)
          .set({ closedAt: EARLIER, closedHow: "day_close" })
          .where(eq(billReopenings.id, second)),
      );
      const error = await captureError(() => update(billId, "status = 'placed'"));
      expect(triggerRaised(error, REOPENED_BILL_RETURN_REFUSAL)).toBe(true);
      await update(billId, `status = 'settled', settled_at = '${AT}'`);
      expect(await bill(billId)).toMatchObject({ status: "settled", settledAt: AT });
    });

    it.each([
      ["settled", `status = 'settled', settled_at = '${LATER}'`],
      ["abandoned", "status = 'abandoned'"],
    ])("accepts a bill back at placed going on to %s", async (to, set) => {
      const { billId, reopeningId } = await reopenedBill("placed");
      await closeReopening(reopeningId);
      await update(billId, "status = 'placed'");
      await update(billId, set);
      expect((await bill(billId)).status).toBe(to);
    });

    it.each([
      ["placed", "status = 'placed'"],
      ["settled", `status = 'settled', settled_at = '${LATER}'`],
      ["abandoned", "status = 'abandoned'"],
    ])("accepts an open bill never reopened going to %s", async (to, set) => {
      const row = await seedWorkingOrder(db, {
        deviceId: null,
        nodeId,
        status: "open",
        openedAt: AT,
      });
      await update(row.id, set);
      expect((await bill(row.id)).status).toBe(to);
    });

    it("accepts other changes to a reopened bill, such as its label", async () => {
      const { billId } = await reopenedBill("placed");
      await update(billId, `label = 'Window'`);
      expect((await bill(billId)).label).toBe("Window");
    });
  });

  describe("a reopened bill keeps its document, customer, party and bill number", () => {
    async function party(): Promise<string> {
      const [row] = await db.insert(parties).values({ openedBy: PERSON }).returning();
      return row!.id;
    }

    const changes = [
      ["invoice_type", "invoice_type = 'F1'"],
      ["recipient_tax_id", "recipient_tax_id = 'B12345678'"],
      ["recipient_legal_name", "recipient_legal_name = 'Acme'"],
      ["recipient_address", "recipient_address = 'Calle 1'"],
      ["recipient_country_code", "recipient_country_code = 'ES'"],
      ["recipient_identifier_type", "recipient_identifier_type = '02'"],
      ["recipient_identifier_country_code", "recipient_identifier_country_code = 'FR'"],
      ["bill_number", "bill_number = 2"],
    ] as const;

    it.each(changes)("refuses a change of %s while the reopening is open", async (_c, set) => {
      const { billId } = await reopenedBill("placed", { partyId: await party(), billNumber: 1 });
      const error = await captureError(() => update(billId, set));
      expect(triggerRaised(error, REOPENED_BILL_DOCUMENT_REFUSAL)).toBe(true);
    });

    it.each(["", "status = 'placed', "])(
      "refuses a change of bill number once the reopening is closed and the bill is still open (%s)",
      async (back) => {
        const { billId, reopeningId } = await reopenedBill("placed", {
          partyId: await party(),
          billNumber: 1,
        });
        await closeReopening(reopeningId);
        const error = await captureError(() => update(billId, `${back}bill_number = 2`));
        expect(triggerRaised(error, REOPENED_BILL_DOCUMENT_REFUSAL)).toBe(true);
      },
    );

    it("refuses a change of party while the reopening is open", async () => {
      const { billId } = await reopenedBill("placed", { partyId: await party() });
      const other = await party();
      const error = await captureError(() => update(billId, `party_id = '${other}'`));
      expect(triggerRaised(error, REOPENED_BILL_DOCUMENT_REFUSAL)).toBe(true);
    });

    /** A bill reopened from `before`, whose table then finishes unless `finished` is false. */
    async function reopenedFrom(before: string | null, finished = true) {
      const closed = await closedBill("placed", {
        ...(before === null ? {} : { partyId: before, billNumber: 1 }),
      });
      const reopeningId = await reopen(closed.billId, closed.saleId, "placed", {
        partyAtReopening: before,
      });
      await update(closed.billId, "status = 'open'");
      if (before !== null && finished) await finish(before);
      return { ...closed, reopeningId };
    }

    const finish = (partyId: string) =>
      db.update(parties).set({ state: "closed", closedAt: LATER }).where(eq(parties.id, partyId));

    it("accepts a new table and number for a reopened bill whose table has finished, once", async () => {
      const { billId } = await reopenedFrom(await party());
      const next = await party();
      await update(billId, "party_id = null, bill_number = null");
      await update(billId, `party_id = '${next}', bill_number = 4`);
      expect(await bill(billId)).toMatchObject({ partyId: next, billNumber: 4, status: "open" });
      const error = await captureError(() => update(billId, "party_id = null, bill_number = null"));
      expect(triggerRaised(error, REOPENED_BILL_DOCUMENT_REFUSAL)).toBe(true);
    });

    it("refuses a new table for a reopened bill whose table is open, or that had none", async () => {
      const next = await party();
      for (const { billId } of [await reopenedFrom(await party(), false), await reopenedFrom(null)])
        for (const set of [`party_id = '${next}'`, "bill_number = 7"]) {
          const error = await captureError(() => update(billId, set));
          expect(triggerRaised(error, REOPENED_BILL_DOCUMENT_REFUSAL)).toBe(true);
        }
    });

    it.each(changes.filter(([column]) => column !== "bill_number"))(
      "refuses a change of %s though the table has finished",
      async (_c, set) => {
        const { billId } = await reopenedFrom(await party());
        for (const also of ["", ", party_id = null"]) {
          const error = await captureError(() => update(billId, set + also));
          expect(triggerRaised(error, REOPENED_BILL_DOCUMENT_REFUSAL)).toBe(true);
        }
      },
    );

    it("refuses a new table once the reopening is closed and the bill is still open", async () => {
      const { billId, reopeningId } = await reopenedFrom(await party());
      await closeReopening(reopeningId);
      const error = await captureError(() => update(billId, "party_id = null"));
      expect(triggerRaised(error, REOPENED_BILL_DOCUMENT_REFUSAL)).toBe(true);
    });

    it("accepts a change of party and bill number once the bill is back at placed", async () => {
      const { billId, reopeningId } = await reopenedBill("placed", {
        partyId: await party(),
        billNumber: 1,
      });
      await closeReopening(reopeningId);
      await update(billId, "status = 'placed'");
      const other = await party();
      await update(billId, `party_id = '${other}', bill_number = 3`);
      const row = await bill(billId);
      expect(row.partyId).toBe(other);
      expect(row.billNumber).toBe(3);
    });

    it("accepts a change of invoice type on an open bill never reopened", async () => {
      const row = await seedWorkingOrder(db, {
        deviceId: null,
        nodeId,
        status: "open",
        openedAt: AT,
      });
      await update(row.id, `invoice_type = 'F2', party_id = '${await party()}'`);
      expect((await bill(row.id)).invoiceType).toBe("F2");
    });
  });

  describe("a reopened bill's sale takes no tender or settlement", () => {
    function tender(saleId: string) {
      return withTransaction(db, async (tx) =>
        tx.insert(tenders).values({ saleId, method: "cash", amount: 1000, settledAt: LATER }),
      );
    }

    function settle(saleId: string) {
      return withTransaction(db, async (tx) =>
        tx.insert(saleSettlements).values({ saleId, settledAt: LATER }),
      );
    }

    it("refuses a tender while the reopening is open", async () => {
      const { saleId } = await reopenedBill("placed");
      const error = await captureError(() => tender(saleId));
      expect(triggerRaised(error, REOPENED_BILL_PAYMENT_REFUSAL)).toBe(true);
    });

    it("refuses a settlement while the reopening is open", async () => {
      const { billId, saleId } = await closedBill("placed");
      await tender(saleId);
      await reopen(billId, saleId, "placed");
      const error = await captureError(() => settle(saleId));
      expect(triggerRaised(error, REOPENED_BILL_PAYMENT_REFUSAL)).toBe(true);
    });

    it("accepts a tender and a settlement once the reopening is closed", async () => {
      const { saleId, reopeningId } = await reopenedBill("placed");
      await closeReopening(reopeningId);
      await tender(saleId);
      await settle(saleId);
      const rows = await db
        .select()
        .from(saleSettlements)
        .where(eq(saleSettlements.saleId, saleId));
      expect(rows).toHaveLength(1);
    });

    it("accepts a tender and a settlement on a bill never reopened", async () => {
      const { saleId } = await closedBill("placed");
      await tender(saleId);
      await settle(saleId);
      const rows = await db
        .select()
        .from(saleSettlements)
        .where(eq(saleSettlements.saleId, saleId));
      expect(rows).toHaveLength(1);
    });
  });

  describe("the reopening row", () => {
    async function reopening(id: string) {
      const [row] = await db.select().from(billReopenings).where(eq(billReopenings.id, id));
      return row!;
    }

    it("is closed once, by the day close with no person", async () => {
      const { reopeningId } = await reopenedBill("placed");
      await withTransaction(db, async (tx) =>
        tx
          .update(billReopenings)
          .set({ closedAt: LATER, closedHow: "day_close" })
          .where(eq(billReopenings.id, reopeningId)),
      );
      const row = await reopening(reopeningId);
      expect(row.closedHow).toBe("day_close");
      expect(row.closedBy).toBeNull();
    });

    it("records the close and the corrective once, and refuses a second close", async () => {
      const { saleId, reopeningId } = await reopenedBill("placed");
      await closeReopening(reopeningId, "printed");
      expect((await reopening(reopeningId)).closedHow).toBe("printed");
      const second = await captureError(() => closeReopening(reopeningId, "printed"));
      expect(triggerRaised(second, REOPENING_CHANGE_REFUSAL)).toBe(true);
      const correctiveSaleId = await byDifferences(saleId);
      const corrective = await captureError(() =>
        withTransaction(db, async (tx) =>
          tx
            .update(billReopenings)
            .set({ correctiveSaleId })
            .where(eq(billReopenings.id, reopeningId)),
        ),
      );
      expect(triggerRaised(corrective, REOPENING_CHANGE_REFUSAL)).toBe(true);
    });

    it.each([
      ["reopened_by", `reopened_by = '${PERSON}x'`],
      ["reopened_at", `reopened_at = '${AT}'`],
      ["status_before", `status_before = 'settled', settled_at_before = '${AT}'`],
      ["reopened_version_id", "reopened_version_id = 'other'"],
      ["working_order_id", "working_order_id = 'other'"],
      ["authorized_by", `authorized_by = '${PERSON}'`],
      ["reopened_by_close", "reopened_by_close = 1"],
    ])("refuses a change of %s on an open reopening", async (_c, set) => {
      const { reopeningId } = await reopenedBill("placed");
      const error = await captureError(() =>
        withTransaction(db, async (tx) =>
          tx.run(sql`update bill_reopenings set ${sql.raw(set)} where id = ${reopeningId}`),
        ),
      );
      expect(triggerRaised(error, REOPENING_CHANGE_REFUSAL)).toBe(true);
    });

    const BY_CLOSE = { reopenedBy: null, reopenedByClose: true };

    it("is written and closed by the day close, naming nobody", async () => {
      const { billId, saleId } = await closedBill("placed");
      const id = await reopen(billId, saleId, "placed", BY_CLOSE);
      expect(await reopening(id)).toMatchObject({ ...BY_CLOSE, authorizedBy: null });
      await withTransaction(db, async (tx) =>
        tx
          .update(billReopenings)
          .set({ closedAt: LATER, closedHow: "day_close" })
          .where(eq(billReopenings.id, id)),
      );
      expect(await reopening(id)).toMatchObject({
        ...BY_CLOSE,
        closedBy: null,
        closedHow: "day_close",
      });
    });

    it.each([
      ["nobody outside the day close", { reopenedBy: null }],
      ["a person on a day-close reopening", { reopenedByClose: true }],
      ["a day-close reopening somebody authorized", { ...BY_CLOSE, authorizedBy: PERSON }],
    ])("refuses %s", async (_c, other) => {
      const { billId, saleId } = await closedBill("placed");
      const error = await captureError(() => reopen(billId, saleId, "placed", other));
      expect(checkFailed(error, "bill_reopenings_reopener_ck")).toBe(true);
    });

    it.each([
      ["by a person", { closedBy: PERSON, closedHow: "day_close" }],
      ["as printed", { closedHow: "printed" }],
      ["as unchanged", { closedHow: "unchanged" }],
    ] as const)("refuses closing a day-close reopening %s", async (_c, set) => {
      const { billId, saleId } = await closedBill("placed");
      const id = await reopen(billId, saleId, "placed", BY_CLOSE);
      const error = await captureError(() =>
        withTransaction(db, async (tx) =>
          tx
            .update(billReopenings)
            .set({ closedAt: LATER, ...set })
            .where(eq(billReopenings.id, id)),
        ),
      );
      expect(checkFailed(error, "bill_reopenings_reopener_ck")).toBe(true);
    });

    it.each([false, true])("refuses a delete (closed: %s)", async (closed) => {
      const { reopeningId } = await reopenedBill("placed");
      if (closed) await closeReopening(reopeningId);
      const error = await captureError(() =>
        withTransaction(db, async (tx) =>
          tx.delete(billReopenings).where(eq(billReopenings.id, reopeningId)),
        ),
      );
      expect(triggerRaised(error, REOPENING_DELETE_REFUSAL)).toBe(true);
    });

    it("keeps the lines its correction prints with that correction, once", async () => {
      const { saleId, reopeningId } = await reopenedBill("placed");
      const correctiveSaleId = await byDifferences(saleId);
      const write = (set: Partial<typeof billReopenings.$inferInsert>) =>
        withTransaction(db, async (tx) =>
          tx.update(billReopenings).set(set).where(eq(billReopenings.id, reopeningId)),
        );
      const close = { closedAt: LATER, closedHow: "printed" } as const;
      const printedLines = { version: 1 };
      for (const refused of [
        { printedLines },
        { ...close, printedLines },
        { ...close, correctiveSaleId, printedLines: [] },
      ])
        expect(
          checkFailed(await captureError(() => write(refused)), "bill_reopenings_printed_lines_ck"),
        ).toBe(true);

      await write({ ...close, correctiveSaleId, printedLines });

      expect((await reopening(reopeningId)).printedLines).toEqual(printedLines);
      const second = await captureError(() => write({ printedLines: { version: 2 } }));
      expect(triggerRaised(second, REOPENING_CHANGE_REFUSAL)).toBe(true);
    });

    it("keeps where its approver's PIN was typed and the party it was reopened from", async () => {
      const { deviceId } = await seedDevice(db);
      const partyId = (await db.insert(parties).values({ openedBy: PERSON }).returning())[0]!.id;
      const { billId, saleId } = await closedBill("placed", { partyId });
      const kept = {
        authorizedBy: PERSON,
        approvedOnDeviceId: deviceId,
        approvedInSessionId: "session-1",
        partyAtReopening: partyId,
      };
      const id = await reopen(billId, saleId, "placed", kept);
      const [row] = await db.select().from(billReopenings).where(eq(billReopenings.id, id));
      expect(row).toMatchObject(kept);
      for (const column of [
        "approved_on_device_id",
        "approved_in_session_id",
        "party_at_reopening",
      ]) {
        const error = await captureError(() =>
          db.run(sql`update bill_reopenings set ${sql.raw(column)} = null where id = ${id}`),
        );
        expect(triggerRaised(error, REOPENING_CHANGE_REFUSAL), column).toBe(true);
      }
    });

    it.each([
      ["a device with no session", { authorizedBy: PERSON, approvedInSessionId: null }],
      ["a session with no device", { authorizedBy: PERSON, approvedOnDeviceId: null }],
      ["a place with no approver", { authorizedBy: null }],
    ])("refuses %s for the approver's PIN", async (_c, other) => {
      const { deviceId } = await seedDevice(db);
      const { billId, saleId } = await closedBill("placed");
      const error = await captureError(() =>
        reopen(billId, saleId, "placed", {
          approvedOnDeviceId: deviceId,
          approvedInSessionId: "session-1",
          ...other,
        }),
      );
      expect(checkFailed(error, "bill_reopenings_approved_where_ck")).toBe(true);
    });

    it("refuses a close with no way of closing", async () => {
      const { reopeningId } = await reopenedBill("placed");
      const error = await captureError(() =>
        withTransaction(db, async (tx) =>
          tx
            .update(billReopenings)
            .set({ closedAt: LATER })
            .where(eq(billReopenings.id, reopeningId)),
        ),
      );
      expect(checkFailed(error, "bill_reopenings_closed_ck")).toBe(true);
    });

    it("refuses a close that changed nothing naming a corrective", async () => {
      const { saleId, reopeningId } = await reopenedBill("placed");
      const correctiveSaleId = await issue({
        correctsSaleId: saleId,
        correctionReason: "other",
        total: -100,
      });
      const close = (closedHow: "unchanged" | "printed") =>
        withTransaction(db, async (tx) =>
          tx
            .update(billReopenings)
            .set({ closedAt: LATER, closedHow, correctiveSaleId })
            .where(eq(billReopenings.id, reopeningId)),
        );
      const error = await captureError(() => close("unchanged"));
      expect(checkFailed(error, "bill_reopenings_unchanged_ck")).toBe(true);
      await close("printed");
      expect((await reopening(reopeningId)).correctiveSaleId).toBe(correctiveSaleId);
    });

    it.each([
      ["placed, from settled", "placed", { statusBefore: "settled", settledAtBefore: AT }],
      ["settled, from placed", "settled", { statusBefore: "placed", settledAtBefore: null }],
      ["settled, with another settled time", "settled", { settledAtBefore: LATER }],
      ["settled, with no settled time", "settled", { settledAtBefore: null }],
    ] as const)("refuses a reopening of a bill %s", async (_name, status, wrong) => {
      const { billId, saleId } = await closedBill(status);
      const error = await captureError(() => reopen(billId, saleId, status, wrong));
      expect(triggerRaised(error, REOPENING_INSERT_REFUSAL)).toBe(true);
    });

    it("refuses a reopening written already closed", async () => {
      const { billId, saleId } = await closedBill("placed");
      const error = await captureError(() =>
        reopen(billId, saleId, "placed", { closedAt: LATER, closedHow: "unchanged" }),
      );
      expect(triggerRaised(error, REOPENING_INSERT_REFUSAL)).toBe(true);
    });

    it("refuses a reopening naming another bill's receipt, or a corrective of it", async () => {
      const { billId } = await closedBill("placed");
      const { saleId: other } = await closedBill("placed");
      const corrective = await issue({
        correctsSaleId: other,
        correctionReason: "other",
        total: -100,
      });
      for (const version of [other, corrective]) {
        const error = await captureError(() => reopen(billId, version, "placed"));
        expect(triggerRaised(error, REOPENING_INSERT_REFUSAL)).toBe(true);
      }
    });

    /** A correction by substitution of `saleId`, whose newest version until now is `latest`. */
    const restate = (saleId: string, latest: string) =>
      issue({
        correctsSaleId: saleId,
        restatesSaleId: latest,
        restatedTotal: 900,
        restatedVatBreakdown: [],
        correctionReason: "article_80",
        total: -100,
      });
    const byDifferences = (saleId: string, total = -100) =>
      issue({ correctsSaleId: saleId, correctionReason: "article_80", total });
    const replace = (saleId: string) =>
      issue({ correctsSaleId: saleId, correctionReason: "other", replacesOriginal: true });

    async function link(originalSaleId: string, creditSaleId: string, invoiceSaleId: string) {
      await db.insert(saleReissues).values({ originalSaleId, creditSaleId, invoiceSaleId });
      return { credit: creditSaleId, invoice: invoiceSaleId };
    }
    const makeFullInvoice = async (receipt: string) =>
      link(
        receipt,
        await issue({ creditsSaleId: receipt, total: -1000 }),
        await issue({ ...HARBOUR }),
      );
    const moveCustomer = async (invoice: string) =>
      link(
        invoice,
        await issue({
          ...HARBOUR,
          correctsSaleId: invoice,
          correctionReason: "other",
          total: -1000,
        }),
        await issue({ ...LIGHTHOUSE }),
      );

    /** What each shape is issued as, then what it leaves: the document that stands for the bill, and
     * the bill's other documents. */
    const shapes: [
      string,
      Partial<typeof sales.$inferInsert>,
      (own: string) => Promise<{ stands: string; others: string[] }>,
    ][] = [
      [
        "corrected twice by substitution",
        {},
        async (receipt) => {
          const first = await restate(receipt, receipt);
          return { stands: await restate(receipt, first), others: [receipt, first] };
        },
      ],
      [
        "corrected by differences",
        {},
        async (receipt) => ({ stands: receipt, others: [await byDifferences(receipt)] }),
      ],
      [
        "made a full invoice",
        {},
        async (receipt) => {
          const { credit, invoice } = await makeFullInvoice(receipt);
          return { stands: invoice, others: [receipt, credit] };
        },
      ],
      [
        "corrected by substitution, then made a full invoice",
        {},
        async (receipt) => {
          const corrective = await restate(receipt, receipt);
          const { credit, invoice } = await makeFullInvoice(receipt);
          return { stands: invoice, others: [receipt, corrective, credit] };
        },
      ],
      [
        "made a full invoice corrected by substitution",
        {},
        async (receipt) => {
          const { credit, invoice } = await makeFullInvoice(receipt);
          return { stands: await restate(invoice, invoice), others: [receipt, credit, invoice] };
        },
      ],
      [
        "made a full invoice corrected by differences",
        {},
        async (receipt) => {
          const { credit, invoice } = await makeFullInvoice(receipt);
          return { stands: invoice, others: [receipt, credit, await byDifferences(invoice)] };
        },
      ],
      [
        "made a full invoice, replaced when refused",
        {},
        async (receipt) => {
          const { credit, invoice } = await makeFullInvoice(receipt);
          return { stands: await replace(invoice), others: [receipt, credit, invoice] };
        },
      ],
      [
        "issued to a customer, replaced when refused and then corrected",
        HARBOUR,
        async (invoice) => {
          const details = await restate(invoice, invoice);
          const replacement = await replace(invoice);
          return {
            stands: await restate(replacement, replacement),
            others: [invoice, details, replacement],
          };
        },
      ],
      [
        "moved to another customer",
        HARBOUR,
        async (invoice) => {
          const moved = await moveCustomer(invoice);
          return { stands: moved.invoice, others: [invoice, moved.credit] };
        },
      ],
    ];

    it.each(shapes)(
      "names the one document that stands for a bill %s",
      async (_name, sale, issued) => {
        const { billId, saleId } = await closedBill("placed", {}, sale);
        const { stands, others } = await issued(saleId);
        for (const version of others) {
          const error = await captureError(() => reopen(billId, version, "placed"));
          expect(triggerRaised(error, REOPENING_INSERT_REFUSAL)).toBe(true);
        }
        const id = await reopen(billId, stands, "placed");
        expect((await reopening(id)).reopenedVersionId).toBe(stands);
      },
    );

    it.each([
      ["made a full invoice", {}, makeFullInvoice],
      ["moved to another customer", HARBOUR, moveCustomer],
    ] as const)(
      "refuses a reopening naming the invoice of another bill %s",
      async (_name, sale, reissue) => {
        const { billId } = await closedBill("placed");
        const { saleId: other } = await closedBill("placed", {}, sale);
        const { invoice } = await reissue(other);
        const error = await captureError(() => reopen(billId, invoice, "placed"));
        expect(triggerRaised(error, REOPENING_INSERT_REFUSAL)).toBe(true);
      },
    );

    const itself = async (receipt: string) => receipt;
    const restated = (receipt: string) => restate(receipt, receipt);
    const fullInvoice = async (receipt: string) => (await makeFullInvoice(receipt)).invoice;
    const replacedInvoice = async (receipt: string) => replace(await fullInvoice(receipt));

    /** A new bill's reopening, which names the bill's `standing` document, and the close that names
     * as its corrective what `corrective` issues once that row is written. */
    async function closeNaming(
      standing: (receipt: string) => Promise<string>,
      corrective: (of: { receipt: string; version: string }) => Promise<string | null>,
    ) {
      const { billId, saleId: receipt } = await closedBill("placed");
      const version = await standing(receipt);
      const id = await reopen(billId, version, "placed");
      const correctiveSaleId = await corrective({ receipt, version });
      const close = () =>
        withTransaction(db, async (tx) =>
          tx
            .update(billReopenings)
            .set({ closedAt: LATER, closedHow: "printed", correctiveSaleId })
            .where(eq(billReopenings.id, id)),
        );
      return { id, correctiveSaleId, close };
    }

    it.each<[string, ...Parameters<typeof closeNaming>]>([
      ["a receipt", itself, ({ receipt }) => restate(receipt, receipt)],
      ["a receipt, to zero by differences", itself, ({ receipt }) => byDifferences(receipt, -1000)],
      ["a substitution", restated, ({ receipt, version }) => restate(receipt, version)],
      [
        "a substitution, to zero by differences",
        restated,
        ({ receipt }) => byDifferences(receipt, -900),
      ],
      [
        "the full invoice a receipt was made into",
        fullInvoice,
        ({ version }) => restate(version, version),
      ],
      [
        "that full invoice, to zero by differences",
        fullInvoice,
        ({ version }) => byDifferences(version, -1000),
      ],
      ["a full invoice's replacement", replacedInvoice, ({ version }) => restate(version, version)],
      ["a receipt, filing nothing", itself, async () => null],
    ])("closes naming the correction of %s", async (_name, standing, corrective) => {
      const { id, correctiveSaleId, close } = await closeNaming(standing, corrective);
      await close();
      expect(await reopening(id)).toMatchObject({ closedHow: "printed", correctiveSaleId });
    });

    it.each<[string, ...Parameters<typeof closeNaming>]>([
      ["another bill's receipt", itself, async () => (await closedBill("placed")).saleId],
      [
        "another bill's corrective",
        itself,
        async () => byDifferences((await closedBill("placed")).saleId),
      ],
      ["the bill's own receipt", itself, async ({ receipt }) => receipt],
      ["the reopened version itself", restated, async ({ version }) => version],
      [
        "a substitution of an older version",
        async (receipt) => restate(receipt, await restated(receipt)),
        async ({ receipt }) => {
          const [first] = await db
            .select({ id: sales.id })
            .from(sales)
            .where(eq(sales.restatesSaleId, receipt));
          return first!.id;
        },
      ],
      ["a replacement of the invoice", itself, ({ receipt }) => replace(receipt)],
      [
        "a correction of the receipt a full invoice was made from",
        fullInvoice,
        ({ receipt }) => byDifferences(receipt),
      ],
    ])("refuses a close naming %s", async (_name, standing, corrective) => {
      const { id, close } = await closeNaming(standing, corrective);
      expect(triggerRaised(await captureError(close), REOPENING_CHANGE_REFUSAL)).toBe(true);
      expect(await reopening(id)).toMatchObject({ closedAt: null, correctiveSaleId: null });
    });
  });
});
