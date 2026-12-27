import { and, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { restrictRefused } from "../constraint-target.js";
import type { Transaction } from "../client.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { CHECK_VIOLATION, FOREIGN_KEY_VIOLATION } from "../sql-state.js";
import { isRefusal } from "../unique-violation.js";
import { captureError, engineErrorMessage } from "../testing/errors.js";
import { useVenueDb } from "../testing/venue-db.js";
import { withTransaction } from "../tenancy.js";
import { persons } from "./identity/persons.js";
import { drawerOpens } from "./drawer-opens.js";
import { printers } from "./printers.js";
import { randomUUID } from "node:crypto";
import { seedDevice, seedNode, seedPerson, seedVenue, seedWorkingOrder } from "../testing/seed.js";
import { sales, tenders } from "./sales.js";
import { invoiceSeries } from "./series.js";
import { refunds } from "./refunds.js";
import { billPayments } from "./bill-payments.js";

const PRINTER_A = "aaaaaaaa-0000-4000-8000-000000000021";
const PERSON = "cccccccc-0000-4000-8000-000000000001";
const AUTHORIZER = "cccccccc-0000-4000-8000-000000000002";

let deviceA = "";

describe("drawer_opens schema (cash-drawer audit — columns, defaults, CHECK, FKs)", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], resetPerTest: false });

  beforeAll(async () => {
    const db = suite.db;
    await seedVenue(db, {
      name: "Loc A",
      invoiceLocales: ["es"],
    });
    await seedPerson(db, { id: PERSON });
    await seedPerson(db, { id: AUTHORIZER, displayName: "Authorizer" });
    await db.insert(printers).values({
      id: PRINTER_A,
      name: "Impresora A",
      transport: "cloud_poll",
      pollId: "poll-a",
    });
    ({ deviceId: deviceA } = await seedDevice(db));
  });

  function inTx<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return withTransaction(suite.db, fn);
  }

  // Drizzle rather than raw SQL: `id` and `opened_at` are `$defaultFn` columns a raw insert does not
  // fill.
  async function seedOpen(
    reason: "cash_sale" | "manual",
    saleId: string | null = null,
  ): Promise<void> {
    await inTx((tx) =>
      tx.insert(drawerOpens).values({ deviceId: deviceA, personId: PERSON, reason, saleId }),
    );
  }

  it("writes and reads back a manual open (the column list, and the authorized_by/via_override defaults)", async () => {
    // The positive control for the CHECK and FK rejections below.
    await seedOpen("manual");
    const [row] = await inTx((tx) =>
      tx
        .select()
        .from(drawerOpens)
        .where(and(eq(drawerOpens.personId, PERSON), eq(drawerOpens.reason, "manual"))),
    );
    expect(row!.deviceId).toBe(deviceA);
    expect(row!.personId).toBe(PERSON);
    expect(row!.reason).toBe("manual");
    expect(row!.saleId).toBeNull();
    expect(row!.openedAt).toBeInstanceOf(Date);
    expect(row!.authorizedBy).toBeNull();
    expect(row!.viaOverride).toBe(false);
  });

  it("records authorized_by and via_override on an authorized open (new audit columns present + writable)", async () => {
    await inTx((tx) =>
      tx.insert(drawerOpens).values({
        deviceId: deviceA,
        personId: PERSON,
        reason: "manual",
        authorizedBy: AUTHORIZER,
        viaOverride: true,
      }),
    );
    const [row] = await inTx((tx) =>
      tx
        .select()
        .from(drawerOpens)
        .where(and(eq(drawerOpens.personId, PERSON), eq(drawerOpens.authorizedBy, AUTHORIZER))),
    );
    expect(row!.authorizedBy).toBe(AUTHORIZER);
    expect(row!.viaOverride).toBe(true);
  });

  it.each(["personId", "authorizedBy"] as const)("refuses an unknown %s", async (field) => {
    const error = await captureError(() =>
      inTx((tx) =>
        tx.insert(drawerOpens).values({
          deviceId: deviceA,
          reason: "manual",
          personId: PERSON,
          authorizedBy: AUTHORIZER,
          viaOverride: true,
          [field]: randomUUID(),
        }),
      ),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it("keeps the person referenced by an open", async () => {
    const personId = await seedPerson(suite.db, { displayName: "Drawer operator" });
    await inTx((tx) =>
      tx.insert(drawerOpens).values({ deviceId: deviceA, personId, reason: "manual" }),
    );
    const error = await captureError(() =>
      inTx((tx) => tx.delete(persons).where(eq(persons.id, personId))),
    );
    expect(restrictRefused(error)).toBe(true);
  });

  it("the reason CHECK accepts 'cash_sale' and rejects an unknown reason", async () => {
    await seedOpen("cash_sale");
    // Raw SQL, because the column's TypeScript type excludes unknown labels; `id` and
    // `opened_at` are `$defaultFn` columns, so the statement supplies them.
    const e = await captureError(() =>
      inTx(async (tx) =>
        tx.run(
          sql`insert into drawer_opens (id, device_id, person_id, reason, opened_at)
              values ('do-bad', ${deviceA}, ${PERSON}, 'refund', ${new Date().toISOString()})`,
        ),
      ),
    );
    expect(isRefusal(e, CHECK_VIOLATION)).toBe(true);
  });

  it("the sale binding is enforced (FK to sales)", async () => {
    // A nonexistent sale id proves the FK is wired without building a full sale fixture.
    const missingSale = "dddddddd-0000-4000-8000-0000000000ff";
    const e = await captureError(() => seedOpen("cash_sale", missingSale));
    expect(isRefusal(e, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it("records calibration against a printer without a device or sale", async () => {
    const [saved] = await inTx((tx) =>
      tx
        .insert(drawerOpens)
        .values({
          printerId: PRINTER_A,
          personId: PERSON,
          authorizedBy: AUTHORIZER,
          reason: "calibration",
        })
        .returning(),
    );
    expect(saved).toMatchObject({
      printerId: PRINTER_A,
      deviceId: null,
      saleId: null,
      personId: PERSON,
      authorizedBy: AUTHORIZER,
      reason: "calibration",
      viaOverride: false,
    });
  });

  it.each([
    { reason: "calibration" as const },
    { reason: "manual" as const, printerId: PRINTER_A },
    { reason: "cash_sale" as const, printerId: PRINTER_A },
  ])("rejects a drawer audit with an invalid target: %j", async (target) => {
    const error = await captureError(() =>
      inTx((tx) =>
        tx.insert(drawerOpens).values({
          personId: PERSON,
          ...target,
        }),
      ),
    );
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
  });

  it("refuses a calibration that names a device", async () => {
    const error = await captureError(() =>
      inTx((tx) =>
        tx.insert(drawerOpens).values({
          personId: PERSON,
          printerId: PRINTER_A,
          deviceId: deviceA,
          reason: "calibration",
        }),
      ),
    );
    expect(engineErrorMessage(error)).toBe("CHECK constraint failed: drawer_opens_target_ck");
  });

  it("refuses an open naming a device that does not exist", async () => {
    const error = await captureError(() =>
      inTx((tx) =>
        tx.insert(drawerOpens).values({
          deviceId: "dddddddd-0000-4000-8000-0000000000aa",
          personId: PERSON,
          reason: "manual",
        }),
      ),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });

  it("refuses calibration against a missing printer", async () => {
    const error = await captureError(() =>
      inTx((tx) =>
        tx.insert(drawerOpens).values({
          printerId: "missing-printer",
          personId: PERSON,
          reason: "calibration",
        }),
      ),
    );
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });
});

describe("settled-tender refund drawer targets", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], resetPerTest: false });
  let deviceId: string;
  let saleId: string;
  let refundId: string;
  let billPaymentId: string;
  let printerId: string;
  beforeAll(async () => {
    const db = suite.db;
    await seedVenue(db, {
      name: "Return drawer",
      invoiceLocales: ["en"],
    });
    await seedPerson(db, { id: PERSON });
    await seedPerson(db, { id: AUTHORIZER, displayName: "Authorizer" });
    const nodeId = await seedNode(db);
    ({ deviceId } = await seedDevice(db));
    const [series] = await db
      .insert(invoiceSeries)
      .values({ nodeId, code: "TR", purpose: "standard" })
      .returning();
    const [sale] = await db
      .insert(sales)
      .values({
        source: "device",
        deviceId,
        nodeId,
        seriesId: series!.id,
        invoiceNumber: 1,
        issuedAt: "2026-10-16T09:00:00.000Z",
        issuedOffsetMinutes: 0,
        total: 1000,
        vatBreakdown: [],
        locale: "en",
        invoiceLocales: ["en"],
        fiscalBackend: "none",
        fiscalState: "not_applicable",
      })
      .returning();
    saleId = sale!.id;
    const [tender] = await db
      .insert(tenders)
      .values({ saleId, method: "cash", amount: 1000, settledAt: "2026-10-16T09:00:00.000Z" })
      .returning();
    const [refund] = await db
      .insert(refunds)
      .values({
        saleId,
        tenderId: tender!.id,
        submissionId: randomUUID(),
        fingerprint: "drawer-target",
        appliedAmount: 1000,
        tipAmount: 0,
        reason: "Goodwill",
        requestedBy: PERSON,
        authorizedBy: AUTHORIZER,
        source: "device",
        deviceId,
        nodeId,
        method: "cash",
        manual: false,
        state: "completed",
        completedAt: "2026-10-16T09:00:00.000Z",
      })
      .returning();
    refundId = refund!.id;
    const order = await seedWorkingOrder(db, {
      source: "device",
      deviceId,
      nodeId,
      orderNumber: 1,
    });
    const [payment] = await db
      .insert(billPayments)
      .values({
        workingOrderId: order.id,
        submissionId: randomUUID(),
        fingerprint: "bill-drawer",
        kind: "contribution",
        method: "cash",
        applied: 1000,
        tip: 0,
        tendered: 1000,
        receivedAt: "2026-10-16T09:00:00.000Z",
        state: "received",
        source: "device",
        deviceId,
        requestedBy: PERSON,
      })
      .returning();
    billPaymentId = payment!.id;
    const [printer] = await db
      .insert(printers)
      .values({ name: "Drawer", transport: "cloud_poll", pollId: randomUUID() })
      .returning();
    printerId = printer!.id;
  });
  type Target = {
    reason?: string;
    deviceId?: string | null;
    saleId?: string | null;
    refundId?: string | null;
    billPaymentId?: string | null;
    printerId?: string | null;
  };
  const insert = (patch: Target = {}) =>
    withTransaction(suite.db, async (tx) => {
      const row = {
        reason: "tender_refund",
        deviceId,
        saleId,
        refundId,
        billPaymentId: null,
        printerId,
        ...patch,
      };
      await tx.run(sql`insert into drawer_opens (id,device_id,sale_id,tender_refund_id,bill_payment_id,printer_id,person_id,reason,opened_at)
      values (${randomUUID()},${row.deviceId},${row.saleId},${row.refundId},${row.billPaymentId},${row.printerId},${PERSON},${row.reason},${Date.now()})`);
      return row;
    });
  it("credits an advance once, independently of bill payments", async () => {
    const db = suite.db;
    db.run(
      sql`insert into advance_places (advance_sale_id, printer_id) values (${saleId}, ${printerId})`,
    );
    const credit = (sequence: number, kind = "cash_payment", bill: string | null = null) =>
      db.run(sql`insert into drawer_entries
        (id, printer_id, node_id, sequence, recorded_at, person_id, kind, amount, advance_sale_id, bill_payment_id)
        select ${randomUUID()}, ${printerId}, node_id, ${sequence}, issued_at, ${PERSON}, ${kind}, 1000, id, ${bill}
        from sales where id = ${saleId}`);
    const refusal = (message: string) =>
      expect.objectContaining({ cause: expect.objectContaining({ message }) });
    const invalid = refusal("CHECK constraint failed: drawer_entries_target_ck");
    expect(() => credit(1, "card_payment")).toThrow(invalid);
    expect(() => credit(1, "cash_payment", billPaymentId)).toThrow(invalid);
    credit(1);
    expect(() => credit(2)).toThrow(
      refusal("UNIQUE constraint failed: drawer_entries.advance_sale_id"),
    );
    expect(() => db.run(sql`update advance_places set printer_id = null`)).toThrow(
      refusal("advance_places is append-only"),
    );
    expect(() => db.run(sql`delete from advance_places`)).toThrow(
      refusal("advance_places is append-only"),
    );
  });

  it("accepts the original sale and settled-tender refund with their device", async () => {
    await expect(insert()).resolves.toMatchObject({
      reason: "tender_refund",
      deviceId,
      saleId,
      refundId,
    });
    const rows = suite.db.all<{ sale_id: string; tender_refund_id: string }>(
      sql`select sale_id,tender_refund_id from drawer_opens where reason='tender_refund' and device_id = ${deviceId}`,
    );
    expect(rows).toEqual([{ sale_id: saleId, tender_refund_id: refundId }]);
  });
  it.each(["cash_sale", "bill_refund", "tender_refund"])(
    "accepts a dashboard %s with a named drawer only",
    async (reason) => {
      const target = {
        reason,
        deviceId: null,
        ...(reason === "cash_sale" ? { refundId: null } : {}),
        ...(reason === "bill_refund" ? { billPaymentId, saleId: null, refundId: null } : {}),
      };
      await insert(target);
      expect(
        suite.db.all(
          sql`select device_id, printer_id from drawer_opens where reason=${reason} and device_id is null`,
        ),
      ).toEqual([{ device_id: null, printer_id: printerId }]);
      const error = await captureError(() => insert({ ...target, printerId: null }));
      expect(engineErrorMessage(error)).toBe("CHECK constraint failed: drawer_opens_target_ck");
    },
  );
  it.each(["manual", "bill_payment", "card_slip"])(
    "still requires a device for %s with a named drawer",
    async (reason) => {
      const error = await captureError(() =>
        insert({
          reason,
          deviceId: null,
          refundId: null,
          saleId: reason === "bill_payment" ? null : saleId,
          billPaymentId: reason === "bill_payment" ? billPaymentId : null,
        }),
      );
      expect(engineErrorMessage(error)).toBe("CHECK constraint failed: drawer_opens_target_ck");
    },
  );
  it.each(["saleId", "refundId"] as const)(
    "requires the %s of a settled-tender refund",
    async (field) => {
      const error = await captureError(() => insert({ [field]: null }));
      expect(engineErrorMessage(error)).toBe("CHECK constraint failed: drawer_opens_target_ck");
    },
  );
  it("does not also name a bill payment", async () => {
    const error = await captureError(() => insert({ billPaymentId }));
    expect(engineErrorMessage(error)).toBe("CHECK constraint failed: drawer_opens_target_ck");
  });
  it("requires a refund row that exists", async () => {
    const error = await captureError(() => insert({ refundId: randomUUID() }));
    expect(isRefusal(error, FOREIGN_KEY_VIOLATION)).toBe(true);
  });
  it.each(["cash_sale", "manual", "calibration", "bill_payment", "bill_refund", "card_slip"])(
    "keeps the %s target and forbids it a settled-tender refund id",
    async (reason) => {
      const target = {
        reason,
        deviceId: reason === "calibration" ? null : deviceId,
        saleId: reason === "calibration" || reason.startsWith("bill_") ? null : saleId,
        billPaymentId: reason.startsWith("bill_") ? billPaymentId : null,
      };
      await expect(insert({ ...target, refundId: null })).resolves.toMatchObject(target);
      const error = await captureError(() => insert(target));
      expect(engineErrorMessage(error)).toBe("CHECK constraint failed: drawer_opens_target_ck");
    },
  );
});
