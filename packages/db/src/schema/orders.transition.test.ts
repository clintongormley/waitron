import { seedPerson } from "../testing/seed.js";
import { seedVenueSettings, seedBusinessDay } from "@waitron/db/testing/seed.js";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import type { Transaction } from "../client.js";
import { CORE_MIGRATIONS } from "../migrations.js";
import { OPEN_PARENT_REFUSAL, TRANSITION_REFUSAL } from "../trigger-refusals.js";
import { captureError, engineErrorMessage } from "../testing/errors.js";
import { seedDevice, seedKitchenStation, seedNode, seedVenue, seedZone } from "../testing/seed.js";
import { useVenueDb } from "../testing/venue-db.js";
import { withTransaction } from "../tenancy.js";
import { products } from "./menus.js";
import { workingOrderLines, workingOrders } from "./orders.js";
import { parties } from "./parties.js";
import { invoiceSeries } from "./series.js";
import { sales } from "./sales.js";
import { ticketItems } from "./ticket-items.js";
import { departments } from "./venue-service/service.js";

// A trigger's refusal carries its `RAISE(ABORT, …)` text and nothing else — no table, no column,
// no constraint name — so it is compared by EQUALITY against the literal the migration owns
// (`packages/db/src/trigger-refusals.ts`).

const AT = "2026-07-20T19:20:30+00:00";
// Matches LOCATION_A's invoice_locales (es, ca), so check_locales lets the draft line reach
// require_open_parent — the trigger this suite's composition-freeze case exercises.
const DESCRIPTIONS_A = { es: "Espresso", ca: "Single espresso" };

let nodeA = "";
let deviceA = "";
let deviceB = "";
let productA = "";
let nextOrderNumber = 1;

/** A moment, as this schema stores one. */
const now = (): string => new Date().toISOString();

describe("working_orders state machine (enforce_transition)", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], resetPerTest: false });

  function inTx<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return withTransaction(suite.db, fn);
  }

  // The Drizzle builder rather than raw SQL: `id` is a `$defaultFn` column applied CLIENT-side,
  // so a raw insert is refused NOT NULL before any trigger under test fires.
  async function open(
    origin: { source: "device" | "dashboard"; deviceId: string | null } = {
      source: "device",
      deviceId: deviceA,
    },
  ): Promise<string> {
    const orderNumber = nextOrderNumber++;
    const [row] = await suite.db
      .insert(workingOrders)
      .values({
        ...origin,
        nodeId: nodeA,
        orderNumber,
        status: "open",
        openedAt: AT,
        dining: "eat_in",
      })
      .returning({ id: workingOrders.id });
    return row!.id;
  }

  /** A valid draft line while the parent is open. */
  function insertLine(orderId: string, lineNo: number): Promise<unknown> {
    return inTx((tx) =>
      tx.insert(workingOrderLines).values({
        workingOrderId: orderId,
        lineNo,
        productId: productA,
        name: "Espresso",
        descriptions: DESCRIPTIONS_A,
        quantity: 1000,
        unitPriceGross: 110,
        lineTotal: 100,
      }),
    );
  }

  /** A sale filed against the order, as the till files one. */
  async function issueSale(workingOrderId: string): Promise<void> {
    const [series] = await suite.db
      .insert(invoiceSeries)
      .values({ nodeId: nodeA, code: `I${nextOrderNumber}`, purpose: "full" })
      .returning({ id: invoiceSeries.id });
    await suite.db.insert(sales).values({
      source: "device",
      deviceId: deviceA,
      nodeId: nodeA,
      seriesId: series!.id,
      invoiceNumber: 1,
      issuedAt: AT,
      issuedOffsetMinutes: 0,
      total: 0,
      vatBreakdown: [],
      locale: "es",
      invoiceLocales: ["es"],
      fiscalBackend: "verifactu",
      fiscalState: "recorded",
      workingOrderId,
    });
  }

  async function statusOf(id: string): Promise<string> {
    const [row] = await inTx((tx) =>
      tx
        .select({ status: workingOrders.status })
        .from(workingOrders)
        .where(eq(workingOrders.id, id)),
    );
    return row!.status;
  }

  beforeAll(async () => {
    const db = suite.db;
    await seedVenue(db, {
      name: "Fixture Venue A",
      invoiceLocales: ["es", "ca"],
    });
    nodeA = await seedNode(db);
    ({ deviceId: deviceA } = await seedDevice(db));
    ({ deviceId: deviceB } = await seedDevice(db));
    await seedVenueSettings(db, {
      name: "Fixture Venue B",
      invoiceLocales: ["es", "ca"],
    });
    await seedBusinessDay(db, {});
    const [product] = await db
      .insert(products)
      .values({
        name: "Espresso",

        unitPrice: 100,
      })
      .returning({ id: products.id });
    productA = product!.id;
  });

  it("indexes the first ticket added after payment without stamping handover", async () => {
    const id = await open();
    await insertLine(id, 1);
    const [line] = await suite.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, id));
    const stationId = await seedKitchenStation(suite.db, { name: "Late preparation" });
    await suite.db
      .update(workingOrders)
      .set({ status: "settled", settledAt: AT })
      .where(eq(workingOrders.id, id));
    await suite.db.insert(ticketItems).values({ workingOrderLineId: line!.id, stationId });
    const [bill] = await suite.db.select().from(workingOrders).where(eq(workingOrders.id, id));
    expect(bill).toMatchObject({ status: "settled", collectedAt: null, kitchenTicketed: true });
  });

  it.each(["ticket", "line"] as const)(
    "removes index membership after deleting the last %s",
    async (removed) => {
      const id = await open();
      await insertLine(id, 1);
      await insertLine(id, 2);
      const lines = await suite.db
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id));
      const stationId = await seedKitchenStation(suite.db, {
        name: `Removal by ${removed}`,
        isDefault: false,
      });
      await suite.db
        .insert(ticketItems)
        .values(lines.map((line) => ({ workingOrderLineId: line.id, stationId })));
      if (removed === "ticket") {
        await suite.db
          .update(workingOrders)
          .set({ status: "settled", settledAt: AT })
          .where(eq(workingOrders.id, id));
      }
      const read = async () =>
        (await suite.db.select().from(workingOrders).where(eq(workingOrders.id, id)))[0]!
          .kitchenTicketed;
      for (const [index, line] of lines.entries()) {
        if (removed === "ticket") {
          await suite.db.delete(ticketItems).where(eq(ticketItems.workingOrderLineId, line.id));
        } else {
          await suite.db.delete(workingOrderLines).where(eq(workingOrderLines.id, line.id));
        }
        expect(await read()).toBe(index === 0);
      }
    },
  );

  describe("a bill's service context", () => {
    let zoneId: string;
    let departmentId: string;
    let otherZoneId: string;
    let otherDepartmentId: string;

    beforeAll(async () => {
      const zone = await seedZone(suite.db, { name: "Dining room" });
      const [department] = await suite.db
        .insert(departments)
        .values({ name: "Counter", tradingName: "Counter" })
        .returning({ id: departments.id });
      const otherZone = await seedZone(suite.db, { name: "Terrace", departmentId: department!.id });
      ({ id: zoneId, departmentId } = zone);
      ({ id: otherZoneId, departmentId: otherDepartmentId } = otherZone);
    });

    async function bill(status: "placed" | "settled") {
      const id = await open();
      await suite.db.execute(sql`update working_orders
        set zone_id = ${zoneId}, department_id = ${departmentId}, service_mode = 'table_tab'
        where id = ${id}`);
      await suite.db
        .update(workingOrders)
        .set({ status, settledAt: status === "settled" ? AT : null })
        .where(eq(workingOrders.id, id));
      return id;
    }

    const changes = [
      ["zone", "zone_id", () => sql`zone_id = ${otherZoneId}`, () => otherZoneId],
      [
        "department",
        "department_id",
        () => sql`department_id = ${otherDepartmentId}`,
        () => otherDepartmentId,
      ],
      ["mode", "service_mode", () => sql`service_mode = 'prepay'`, () => "prepay"],
    ] as const;

    it.each(changes)("a placed bill may change its %s", async (_name, column, change, expected) => {
      const id = await bill("placed");
      await suite.db.execute(sql`update working_orders set ${change()} where id = ${id}`);
      const { rows } = await suite.db.execute(sql`select zone_id, department_id, service_mode
        from working_orders where id = ${id}`);
      expect(rows[0]![column]).toBe(expected());
    });

    it.each(changes)("a settled bill keeps its %s", async (_name, _column, change) => {
      const id = await bill("settled");
      const error = await captureError(() =>
        suite.db.execute(sql`update working_orders
        set bill_name = 'Collected', ${change()} where id = ${id}`),
      );
      expect(engineErrorMessage(error)).toBe(TRANSITION_REFUSAL);
    });

    it.each(["placed", "settled"] as const)(
      "a %s handover stamp cannot also change the zone",
      async (status) => {
        const id = await bill(status);
        const error = await captureError(() =>
          suite.db.execute(sql`update working_orders
        set collected_at = ${AT}, zone_id = ${otherZoneId} where id = ${id}`),
        );
        expect(engineErrorMessage(error)).toBe(TRANSITION_REFUSAL);
      },
    );
  });

  it("permits open → placed, placed → settled, and open → open (label edit)", async () => {
    const id = await open();
    // open → open. Not a Spanish label: english-only.ts's SPANISH_WORDS scans string literals in
    // this file too.
    await inTx((tx) =>
      tx.update(workingOrders).set({ label: "Table 4" }).where(eq(workingOrders.id, id)),
    );
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: now() })
        .where(eq(workingOrders.id, id)),
    );
    expect(await statusOf(id)).toBe("settled");
  });

  it("refuses adding kitchen membership while settling an unticketed bill", async () => {
    const id = await open();
    await suite.db.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id));
    const error = await captureError(() =>
      suite.db
        .update(workingOrders)
        .set({ status: "settled", settledAt: AT, kitchenTicketed: true })
        .where(eq(workingOrders.id, id)),
    );
    expect(engineErrorMessage(error)).toBe(TRANSITION_REFUSAL);
  });

  it("permits open → placed → abandoned", async () => {
    const id = await open();
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, id)),
    );
    expect(await statusOf(id)).toBe("abandoned");
  });

  it("permits open → settled directly (the Mode-P walk-up, never entering placed)", async () => {
    const id = await open();
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: now() })
        .where(eq(workingOrders.id, id)),
    );
    expect(await statusOf(id)).toBe("settled");
  });

  it("rejects every transition out of settled/abandoned", async () => {
    const id = await open();
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: now() })
        .where(eq(workingOrders.id, id)),
    );
    // The status flip AND the settled_at reset both satisfy the settled_at biconditional, so the
    // ONLY thing that can reject this is the trigger treating settled as terminal.
    const e1 = await captureError(() =>
      inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ status: "abandoned", settledAt: null })
          .where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(e1)).toBe(TRANSITION_REFUSAL);

    // Even a non-status column change on an abandoned row is rejected — the trigger keys on the OLD
    // status, not on whether status itself moved.
    const id2 = await open();
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, id2)),
    );
    const e2 = await captureError(() =>
      inTx((tx) => tx.update(workingOrders).set({ label: "x" }).where(eq(workingOrders.id, id2))),
    );
    expect(engineErrorMessage(e2)).toBe(TRANSITION_REFUSAL);
  });

  it("permits a collected_at NULL→non-null stamp on a settled order (the Mode-P handover marker)", async () => {
    // A walk-up settles BEFORE it is fired, so its `collected_at` handover marker can only be
    // written by a settled → settled UPDATE — the ONE relaxation the trigger carries.
    const id = await open();
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: now() })
        .where(eq(workingOrders.id, id)),
    );
    await inTx((tx) =>
      tx.update(workingOrders).set({ collectedAt: now() }).where(eq(workingOrders.id, id)),
    );
    const [row] = await inTx((tx) =>
      tx
        .select({ id: workingOrders.id })
        .from(workingOrders)
        .where(and(eq(workingOrders.id, id), isNotNull(workingOrders.collectedAt))),
    );
    expect(row?.id).toBe(id);
  });

  it("rejects any change to a settled order other than the handover stamp or leaving its party, and a re-stamp of an already-collected one (the settled-state freeze holds)", async () => {
    // A handover cannot change the bill’s recorded facts with its stamp.
    const id = await open();
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: now() })
        .where(eq(workingOrders.id, id)),
    );
    // Rejected even though collected_at is going NULL→non-null: the label is pinned too.
    const eLabel = await captureError(() =>
      inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ collectedAt: now(), label: "x" })
          .where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(eLabel)).toBe(TRANSITION_REFUSAL);
    const before = await rowOf(id);
    const changedSettlement = new Date(Date.parse(before.settledAt!) + 1000).toISOString();
    // A bare settled_at edit: the handover relaxation requires collected_at itself to go NULL→non-null.
    const eSettledAt = await captureError(() =>
      inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ settledAt: changedSettlement })
          .where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(eSettledAt)).toBe(TRANSITION_REFUSAL);

    await inTx((tx) =>
      tx.update(workingOrders).set({ collectedAt: now() }).where(eq(workingOrders.id, id)),
    );
    // A re-stamp of an already-collected order: the handover relaxation requires the old collected_at null.
    const collected = await rowOf(id);
    const changedCollection = new Date(Date.parse(collected.collectedAt!) + 1000).toISOString();
    const eRecollect = await captureError(() =>
      inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ collectedAt: changedCollection })
          .where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(eRecollect)).toBe(TRANSITION_REFUSAL);
  });

  it("rejects placed → open and a non-status update of a placed row (the row-level freeze)", async () => {
    const id = await open();
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );
    const e1 = await captureError(() =>
      inTx((tx) =>
        tx.update(workingOrders).set({ status: "open" }).where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(e1)).toBe(TRANSITION_REFUSAL);
    // placed → placed may change only the party, the delivery table and the revision, or take its
    // handover stamp alone, so a label edit is refused.
    const e2 = await captureError(() =>
      inTx((tx) =>
        tx.update(workingOrders).set({ label: "late label" }).where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(e2)).toBe(TRANSITION_REFUSAL);
  });

  let counterZone: { id: string; departmentId: string } | undefined;

  /** A placed order with no sale, recorded in a zone with `serviceMode` (or none) and in
   * `partyId` (or none). */
  async function sentOrder(
    serviceMode: "ticket_then_pay" | "prepay" | "table_tab" | null = "ticket_then_pay",
    partyId: string | null = null,
  ): Promise<string> {
    const id = await open();
    if (serviceMode !== null) {
      counterZone ??= await seedZone(suite.db, { name: "Counter zone" });
      await suite.db.execute(sql`update working_orders
        set zone_id = ${counterZone.id}, department_id = ${counterZone.departmentId},
          service_mode = ${serviceMode}
        where id = ${id}`);
    }
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed", partyId }).where(eq(workingOrders.id, id)),
    );
    return id;
  }

  it("lets a sent Counter order (no party, pay-after-sending mode, no sale) go back to open by status alone", async () => {
    const id = await sentOrder();
    const eWithLabel = await captureError(() =>
      inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ status: "open", label: "x" })
          .where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(eWithLabel)).toBe(TRANSITION_REFUSAL);
    expect(await statusOf(id)).toBe("placed");

    const before = await rowOf(id);
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "open" }).where(eq(workingOrders.id, id)),
    );
    expect(await rowOf(id)).toEqual({ ...before, status: "open" });
  });

  it("a sent Counter order with no sale refuses going back to open with any other column", async () => {
    const id = await sentOrder();
    const columns = suite.db.all<{ name: string }>(
      sql`select name from pragma_table_info('working_orders')`,
    );
    for (const { name } of columns.filter(({ name }) => !["id", "status"].includes(name))) {
      const error = await captureError(() =>
        inTx(async (tx) =>
          tx.execute(
            sql`update working_orders set status = 'open', ${sql.identifier(name)} = ${"changed"} where id = ${id}`,
          ),
        ),
      );
      expect(engineErrorMessage(error), name).toBe(TRANSITION_REFUSAL);
      expect(await statusOf(id), name).toBe("placed");
    }
  });

  it("refuses a sent Counter order going back to open once a sale names it", async () => {
    const id = await sentOrder();
    await issueSale(id);
    const error = await captureError(() =>
      inTx((tx) =>
        tx.update(workingOrders).set({ status: "open" }).where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(error)).toBe(TRANSITION_REFUSAL);
    expect(await statusOf(id)).toBe("placed");
  });

  it("refuses a placed order with no sale going back to open while it belongs to a party", async () => {
    const id = await sentOrder("ticket_then_pay", await party());
    const error = await captureError(() =>
      inTx((tx) =>
        tx.update(workingOrders).set({ status: "open" }).where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(error)).toBe(TRANSITION_REFUSAL);
    expect(await statusOf(id)).toBe("placed");
  });

  it.each(["prepay", "table_tab", null] as const)(
    "refuses a placed order with no sale going back to open when its recorded mode is %s",
    async (serviceMode) => {
      const id = await sentOrder(serviceMode);
      const error = await captureError(() =>
        inTx((tx) =>
          tx.update(workingOrders).set({ status: "open" }).where(eq(workingOrders.id, id)),
        ),
      );
      expect(engineErrorMessage(error)).toBe(TRANSITION_REFUSAL);
      expect(await statusOf(id)).toBe("placed");
    },
  );

  it("lets an unissued placed bill save its full-invoice recipient with a revision change", async () => {
    const id = await open();
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );

    await inTx(async (tx) =>
      tx.run(sql`update working_orders
        set invoice_type = 'F1', recipient_tax_id = 'B12345678',
            recipient_legal_name = 'Customer Ltd', recipient_address = 'Main Street 1, Madrid',
            recipient_country_code = 'ES', revision = revision + 1
        where id = ${id} and revision = 0`),
    );

    const rows = await suite.db.all(sql`select invoice_type, recipient_tax_id,
      recipient_legal_name, recipient_address, recipient_country_code, revision
      from working_orders where id = ${id}`);
    expect(rows).toEqual([
      {
        invoice_type: "F1",
        recipient_tax_id: "B12345678",
        recipient_legal_name: "Customer Ltd",
        recipient_address: "Main Street 1, Madrid",
        recipient_country_code: "ES",
        revision: 1,
      },
    ]);
  });

  it("rejects a recipient change on a placed bill without advancing its revision", async () => {
    const id = await open();
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );

    const error = await captureError(() =>
      inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ recipientLegalName: "Changed customer" })
          .where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(error)).toBe(TRANSITION_REFUSAL);
  });

  it.each([
    ["without a revision", "placed", {}],
    ["during settlement", "placed", { status: "settled", settledAt: AT }],
    ["with placed handover", "placed", { collectedAt: AT }],
    ["with settled handover", "settled", { collectedAt: AT }],
  ] as const)("refuses a staged delivery change %s", async (_name, status, change) => {
    const id = await open();
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ status, ...(status === "settled" ? { settledAt: AT } : {}) })
        .where(eq(workingOrders.id, id)),
    );
    const error = await captureError(() =>
      inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ ...change, invoiceDelivery: { medium: "receipt" } })
          .where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(error)).toBe(TRANSITION_REFUSAL);
  });

  it("allows a delivery change before issuance with a placed bill revision", async () => {
    const id = await open();
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ revision: 1, invoiceDelivery: { medium: "receipt" } })
        .where(eq(workingOrders.id, id)),
    );
    const [saved] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, id)),
    );
    expect(saved).toMatchObject({
      status: "placed",
      revision: 1,
      invoiceDelivery: { medium: "receipt" },
    });
  });

  it("keeps a placed bill's recipient fixed while settling it", async () => {
    const id = await open();
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );
    const settlementError = await captureError(() =>
      inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ status: "settled", settledAt: now(), recipientLegalName: "Changed customer" })
          .where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(settlementError)).toBe(TRANSITION_REFUSAL);
  });

  it("rejects a recipient change after a placed bill has issued a sale", async () => {
    const id = await open();
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );
    await issueSale(id);

    const error = await captureError(() =>
      inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ recipientLegalName: "Changed customer", revision: 1 })
          .where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(error)).toBe(TRANSITION_REFUSAL);
  });

  it("lets an unissued placed bill change its receipt language with a revision change", async () => {
    const id = await open();
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ receiptLocale: "es-ES", revision: 1 })
        .where(eq(workingOrders.id, id)),
    );
    const [saved] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, id)),
    );
    expect(saved).toMatchObject({ status: "placed", revision: 1, receiptLocale: "es-ES" });
  });

  it.each([
    ["without a revision", "placed", {}],
    ["during settlement", "placed", { status: "settled", settledAt: AT }],
    ["during abandonment", "placed", { status: "abandoned" }],
    ["with placed handover", "placed", { collectedAt: AT }],
    ["with settled handover", "settled", { collectedAt: AT }],
  ] as const)("refuses a receipt language change %s", async (_name, status, change) => {
    const id = await open();
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ status, ...(status === "settled" ? { settledAt: AT } : {}) })
        .where(eq(workingOrders.id, id)),
    );
    const error = await captureError(() =>
      inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ ...change, receiptLocale: "es-ES" })
          .where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(error)).toBe(TRANSITION_REFUSAL);
  });

  it("refuses a receipt language change after a placed bill has issued a sale", async () => {
    const id = await open();
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );
    await issueSale(id);
    const error = await captureError(() =>
      inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ receiptLocale: "es-ES", revision: 1 })
          .where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(error)).toBe(TRANSITION_REFUSAL);
  });

  it("accepts both invoice choices at insertion and refuses a third choice", async () => {
    for (const invoiceType of ["F1", "F2"] as const) {
      const [row] = await inTx((tx) =>
        tx
          .insert(workingOrders)
          .values({
            source: "device",
            deviceId: deviceA,
            nodeId: nodeA,
            orderNumber: nextOrderNumber++,
            status: "open",
            openedAt: AT,
            dining: "eat_in",
            invoiceType,
          })
          .returning({ invoiceType: workingOrders.invoiceType }),
      );
      expect(row!.invoiceType).toBe(invoiceType);
    }
    const error = await captureError(() =>
      inTx(async (tx) =>
        tx.run(sql`
      insert into working_orders (id, source, device_id, node_id, order_number, status, opened_at, dining, invoice_type)
      values ('invalid-invoice-choice', 'device', ${deviceA}, ${nodeA}, ${nextOrderNumber++}, 'open', ${AT}, 'eat_in', 'other')
    `),
      ),
    );
    expect(engineErrorMessage(error)).toBe("invoice type must be F1 or F2");
  });

  it("refuses an invoice type outside F1 and F2", async () => {
    const id = await open();
    const error = await captureError(() =>
      inTx(async (tx) =>
        tx.run(sql`update working_orders set invoice_type = 'other' where id = ${id}`),
      ),
    );
    expect(engineErrorMessage(error)).toBe("invoice type must be F1 or F2");
  });

  // Each case changes one column alone: a dashboard order's source can move to another job source
  // with its device still empty, which the source and device check allows.
  it.each([
    ["the device that opened it", "device", () => ({ deviceId: deviceB })],
    ["its source", "dashboard", () => ({ source: "kitchen_timer" as const })],
  ] as const)("rejects changing %s on a placed order", async (_what, opener, change) => {
    const id = await open(
      opener === "device"
        ? { source: "device", deviceId: deviceA }
        : { source: "dashboard", deviceId: null },
    );
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );
    const error = await captureError(() =>
      inTx((tx) => tx.update(workingOrders).set(change()).where(eq(workingOrders.id, id))),
    );
    expect(engineErrorMessage(error)).toBe(TRANSITION_REFUSAL);
  });

  it("permits the handover stamp on a placed order alone, and keeps it when the order settles", async () => {
    const id = await open();
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );
    const stamp = now();
    await inTx((tx) =>
      tx.update(workingOrders).set({ collectedAt: stamp }).where(eq(workingOrders.id, id)),
    );
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: now() })
        .where(eq(workingOrders.id, id)),
    );
    const [row] = await inTx((tx) =>
      tx
        .select({ status: workingOrders.status, collectedAt: workingOrders.collectedAt })
        .from(workingOrders)
        .where(eq(workingOrders.id, id)),
    );
    expect(row).toEqual({ status: "settled", collectedAt: stamp });
  });

  it("rejects the handover stamp on a placed order with a label change, and a re-stamp", async () => {
    const id = await open();
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );
    const eLabel = await captureError(() =>
      inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ collectedAt: now(), label: "x" })
          .where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(eLabel)).toBe(TRANSITION_REFUSAL);
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ collectedAt: "2026-07-20T19:30:00.000Z" })
        .where(eq(workingOrders.id, id)),
    );
    const eRestamp = await captureError(() =>
      inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ collectedAt: "2026-07-20T19:40:00.000Z" })
          .where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(eRestamp)).toBe(TRANSITION_REFUSAL);
  });

  it("still permits the handover stamp on a settled order", async () => {
    const id = await open();
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: now() })
        .where(eq(workingOrders.id, id)),
    );
    const stamp = now();
    await inTx((tx) =>
      tx.update(workingOrders).set({ collectedAt: stamp }).where(eq(workingOrders.id, id)),
    );
    const [row] = await inTx((tx) =>
      tx
        .select({ collectedAt: workingOrders.collectedAt })
        .from(workingOrders)
        .where(eq(workingOrders.id, id)),
    );
    expect(row?.collectedAt).toBe(stamp);
  });

  /** A party for a bill to belong to. */
  async function party(): Promise<string> {
    await seedPerson(suite.db, { id: "person" });
    const [row] = await suite.db
      .insert(parties)
      .values({ openedBy: "person" })
      .returning({ id: parties.id });
    return row!.id;
  }

  /** A paid bill, not yet handed over, in `partyId` (or in none). */
  async function settledIn(partyId: string | null): Promise<string> {
    const id = await open();
    await inTx((tx) => tx.update(workingOrders).set({ partyId }).where(eq(workingOrders.id, id)));
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: now() })
        .where(eq(workingOrders.id, id)),
    );
    return id;
  }

  type Row = typeof workingOrders.$inferSelect;

  async function rowOf(id: string): Promise<Row> {
    const [row] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, id)),
    );
    return row!;
  }

  it("lets a settled order not yet handed over leave its party, nothing else changing", async () => {
    const id = await settledIn(await party());
    const before = await rowOf(id);
    await inTx((tx) =>
      tx.update(workingOrders).set({ partyId: null }).where(eq(workingOrders.id, id)),
    );
    expect(await rowOf(id)).toEqual({ ...before, partyId: null });
  });

  it.each([
    { change: "label", set: () => ({ label: "x" }) },
    { change: "revision", set: (old: Row) => ({ revision: old.revision + 1 }) },
    {
      change: "settledAt",
      set: (old: Row) => ({
        settledAt: new Date(Date.parse(old.settledAt!) + 1000).toISOString(),
      }),
    },
    { change: "status", set: () => ({ status: "abandoned" as const }) },
  ])(
    "refuses a settled order leaving its party with any other change ($change)",
    async ({ set }) => {
      const id = await settledIn(await party());
      const before = await rowOf(id);
      const e = await captureError(() =>
        inTx((tx) =>
          tx
            .update(workingOrders)
            .set({ ...set(before), partyId: null })
            .where(eq(workingOrders.id, id)),
        ),
      );
      expect(engineErrorMessage(e)).toBe(TRANSITION_REFUSAL);
    },
  );

  it("lets a handed-over order leave its party", async () => {
    const id = await settledIn(await party());
    await inTx((tx) =>
      tx.update(workingOrders).set({ collectedAt: now() }).where(eq(workingOrders.id, id)),
    );
    const before = await rowOf(id);
    await inTx((tx) =>
      tx.update(workingOrders).set({ partyId: null }).where(eq(workingOrders.id, id)),
    );
    expect(await rowOf(id)).toEqual({ ...before, partyId: null });
  });

  it("refuses the handover stamp together with leaving the party", async () => {
    const id = await settledIn(await party());
    const e = await captureError(() =>
      inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ collectedAt: now(), partyId: null })
          .where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(e)).toBe(TRANSITION_REFUSAL);
  });

  it("lets a settled order join or change party", async () => {
    const target = await party();
    for (const previous of [null, await party()]) {
      const id = await settledIn(previous),
        before = await rowOf(id);
      await inTx((tx) =>
        tx.update(workingOrders).set({ partyId: target }).where(eq(workingOrders.id, id)),
      );
      expect(await rowOf(id)).toEqual({ ...before, partyId: target });
    }
  });

  it.each([false, true])(
    "a settled bill may change only party, bill number, bill name and editor (collected %s)",
    async (collected) => {
      const target = await party();
      const id = await settledIn(await party());
      const editorId = await seedPerson(suite.db, {
        id: "identity-editor",
        displayName: "Identity editor",
      });
      if (collected)
        await inTx((tx) =>
          tx.update(workingOrders).set({ collectedAt: now() }).where(eq(workingOrders.id, id)),
        );
      for (const change of [
        { partyId: target },
        { billNumber: 2 },
        { billName: "Window" },
        { editorId },
        { editorVersion: 1 },
      ]) {
        const before = await rowOf(id);
        await inTx((tx) => tx.update(workingOrders).set(change).where(eq(workingOrders.id, id)));
        expect(await rowOf(id)).toEqual({ ...before, ...change });
      }
    },
  );

  it("a settled bill still refuses every other column", async () => {
    const id = await settledIn(await party());
    await inTx((tx) =>
      tx.update(workingOrders).set({ collectedAt: now() }).where(eq(workingOrders.id, id)),
    );
    const columns = suite.db.all<{ name: string }>(
      sql`select name from pragma_table_info('working_orders')`,
    );
    for (const { name } of columns.filter(
      ({ name }) =>
        !["party_id", "bill_number", "bill_name", "editor_id", "editor_version", "status"].includes(
          name,
        ),
    )) {
      const error = await captureError(() =>
        inTx(async (tx) =>
          tx.execute(
            sql`update working_orders set ${sql.identifier(name)} = ${"changed"} where id = ${id}`,
          ),
        ),
      );
      expect(engineErrorMessage(error), name).toBe(TRANSITION_REFUSAL);
    }
  });

  it.each(["placed", "settled"] as const)(
    "the %s handover stamp refuses a bill number or editor change in the same update",
    async (status) => {
      const id = await open(),
        partyId = await party();
      await inTx((tx) =>
        tx
          .update(workingOrders)
          .set({ partyId, status, ...(status === "settled" ? { settledAt: now() } : {}) })
          .where(eq(workingOrders.id, id)),
      );
      for (const change of [{ billNumber: 1 }, { editorVersion: 1 }]) {
        const error = await captureError(() =>
          inTx((tx) =>
            tx
              .update(workingOrders)
              .set({ collectedAt: now(), ...change })
              .where(eq(workingOrders.id, id)),
          ),
        );
        expect(engineErrorMessage(error)).toBe(TRANSITION_REFUSAL);
      }
    },
  );

  it("an abandoned bill refuses an editor change", async () => {
    const id = await open();
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, id)),
    );
    const error = await captureError(() =>
      inTx((tx) =>
        tx.update(workingOrders).set({ editorVersion: 1 }).where(eq(workingOrders.id, id)),
      ),
    );
    expect(engineErrorMessage(error)).toBe(TRANSITION_REFUSAL);
  });

  it("a presented bill cannot acquire a merge successor", async () => {
    const id = await sentOrder("table_tab", await party());
    const target = await open();
    for (const change of [
      { mergedIntoBillId: target },
      { status: "abandoned", mergedIntoBillId: target },
    ] as const) {
      const refusal = await captureError(() =>
        inTx((tx) => tx.update(workingOrders).set(change).where(eq(workingOrders.id, id))),
      );
      expect(engineErrorMessage(refusal)).toBe(TRANSITION_REFUSAL);
    }
  });

  it("a placed bill's identity columns change freely", async () => {
    const id = await open(),
      partyId = await party();
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );
    const before = await rowOf(id);
    const change = {
      partyId,
      billNumber: 1,
      billName: "Patio",
      editorId: "person",
      editorVersion: 2,
    };
    await inTx((tx) => tx.update(workingOrders).set(change).where(eq(workingOrders.id, id)));
    expect(await rowOf(id)).toEqual({ ...before, ...change });
  });

  // Weaker than its name: it reads the trigger's stored TEXT, which is why the refusals above
  // change one column at a time beside it.
  it("the trigger protects every column outside the settled bill exception", () => {
    const columns = suite.db
      .all<{ name: string }>(sql`select name from pragma_table_info('working_orders')`)
      .map((c) => c.name);
    const [trigger] = suite.db.all<{ sql: string }>(
      sql`select sql from sqlite_master where type = 'trigger' and name = 'working_orders_enforce_transition'`,
    );
    const text = trigger!.sql;
    const anchor =
      "-- settled: party, bill number, bill name and editor may change (owner, 2026-11-04)";
    const start = text.indexOf(anchor);
    expect(start).toBeGreaterThan(-1);
    const settled = text.indexOf("\n    OR (", start);
    const next = text.indexOf("\n    OR (", settled + 1);
    expect(settled).toBeGreaterThan(start);
    expect(next).toBeGreaterThan(settled);
    const branch = text.slice(settled, next);
    expect(columns).toContain("revision");
    for (const column of columns.filter(
      (c) => !["party_id", "bill_number", "bill_name", "editor_id", "editor_version"].includes(c),
    )) {
      if (
        [
          "advance_booking_id",
          "advance_booking_date",
          "advance_party_size",
          "advance_table_id",
        ].includes(column)
      ) {
        const firstCondition = text.slice(
          text.indexOf("  WHERE "),
          text.indexOf("    OR (old.copied_fingerprint"),
        );
        expect(firstCondition, column).toContain(`new.${column} IS NOT old.${column}`);
        continue;
      }
      if (
        [
          "allergy_answer",
          "allergy_answered_by_customer",
          "allergy_answered_by",
          "allergy_answered_at",
        ].includes(column)
      ) {
        const move = text.indexOf(
          "AND NOT (old.status = 'settled' AND new.status = 'settled' AND new.party_id IS NOT old.party_id)",
        );
        expect(move).toBeGreaterThan(-1);
        expect(text.slice(move, start)).toContain(`new.${column} IS NOT old.${column}`);
        continue;
      }
      expect(branch, column).toMatch(
        new RegExp(`new\\.("?)${column}\\1 IS old\\.\\1${column}\\1(?!\\w)`),
      );
    }
  });

  it("rejects a line write on a placed order (composition freeze via require_open_parent)", async () => {
    const id = await open();
    await insertLine(id, 1); // valid while open — the positive control for the rejections below
    await inTx((tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, id)),
    );
    const eIns = await captureError(() => insertLine(id, 2));
    expect(engineErrorMessage(eIns)).toBe(OPEN_PARENT_REFUSAL);
    const eDel = await captureError(() =>
      inTx((tx) =>
        tx
          .delete(workingOrderLines)
          .where(and(eq(workingOrderLines.workingOrderId, id), eq(workingOrderLines.lineNo, 1))),
      ),
    );
    expect(engineErrorMessage(eDel)).toBe(OPEN_PARENT_REFUSAL);
  });
});
