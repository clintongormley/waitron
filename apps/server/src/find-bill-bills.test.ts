import { createDepartment, createServiceZone } from "@waitron/venue-service";
import { offerProducts } from "./testing/zone-offers.js";
import { openRefunds } from "./find-bill-refunds.js";
import { TORTE } from "./testing/venue-dessert.js";
import { billRefundFields } from "./testing/bill-payment-fixture.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { addFixtureExtra } from "./testing/portion-bill.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { abandonHeldOrder } from "./testing/order-writer-fixture.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import {
  menuItems,
  workingOrders,
  workingOrderLines,
  billAdvances,
  billPayments,
  refunds,
  floorZones,
  invoiceCorrections,
  sales,
  tenders,
  saleSettlements,
  lineServiceCancellations,
  diningTables,
  partyTables,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { VENUE_SERVICE } from "./modules.js";
import { readFindBills, readFindBill } from "./find-bill-bills.js";
import { parseBillsQuery } from "./find-bill-query.js";
import {
  provisionOrderVenue,
  parked,
  parkedBy,
  placedIssuedBill,
  collect,
  credit,
  departed,
  type OrderVenue,
} from "./testing/order-venue.js";
import { combineParties } from "./testing/table-action-fixture.js";
import { closingEditsForTest, partyRevision } from "./testing/party-close-fixture.js";
import { inTx, refundsSeenOn, seatedWith, send, strandedPending } from "./testing/bill-venue.js";
import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { CANCEL_REASON, cancelItemRequest, reasonIdOf } from "./testing/cancel-line.js";

import { outstandingOf } from "./bill-payment-money.js";
import { readBillBalance } from "./bill-balance.js";
import { readPaymentsByBill } from "./bill-payment-rows.js";
import { readIssuedSales } from "./sale-due.js";
import { endMeal } from "./meal-end.js";
import { assignProductUnit, clearProductUnit, createUnit, setProductVariants } from "@waitron/menu";
import { parkOrder } from "./working-order-open.js";
import { republishMenus } from "./testing/publish-menu.js";
import { saveDraftForTest as saveDraft } from "./testing/draft-command-fixture.js";
import { readOrderStateCounts } from "./order-state-counts.js";
import { deferredCloseKit } from "./testing/deferred-close-fixture.js";
import { insertCorrective } from "./testing/replacement-fixture.js";
import { listOrders } from "./orders-list.js";
import type { GiveBackPlan, GiveBackRequest } from "./give-back-plan.js";
import * as splitFixture from "./testing/split-after-print-fixture.js";
import { REISSUE_CUSTOMER, reissue } from "./testing/reissued-receipt.js";
import { correctCustomer } from "./testing/customer-fix.js";

const store = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let venue: OrderVenue;
beforeEach(async () => {
  venue = await provisionOrderVenue(store.db);
});
const query = (values: Record<string, string> = {}) => parseBillsQuery(new URLSearchParams(values));
const list = (values: Record<string, string> = {}) =>
  inTx(venue, (tx) => readFindBills(tx, query(values)));
async function named(label: string, ...names: string[]) {
  const id = await parked(venue, ...(names.length ? names : ["Small beer"]));
  await inTx(venue, (tx) =>
    tx.update(workingOrders).set({ label, billName: label }).where(eq(workingOrders.id, id)),
  );
  return id;
}
async function contribute(
  id: string,
  amount: string,
  tip = "0.00",
  extra: Record<string, unknown> = {},
) {
  const result = await send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    ...(tip === "0.00"
      ? { method: "cash", tendered: amount }
      : { method: "card", entry: "reader", addedTip: tip }),
    applied: amount,
    tip,
    ...extra,
  });
  expect(result.status, JSON.stringify(result.json)).toBe(200);
  return (result.json as { payment: { id: string } }).payment.id;
}

describe("Find Bills SQL paging", () => {
  it("finds the same live table by its own label or its name for today", async () => {
    const { tableId, tabId } = await seatedWith(venue, TORTE);
    const [table] = await venue.db
      .update(diningTables)
      .set({ todayName: "Window" })
      .where(eq(diningTables.id, tableId))
      .returning({ label: diningTables.label });
    const orders = {
      status: "open",
      dates: "any",
      credited: false,
      limit: 50,
      scope: "all",
    } as const;
    for (const name of [table!.label, "Window"]) {
      expect((await list({ q: name })).rows.map((row) => row.workingOrderId)).toEqual([tabId]);
      for (const key of ["table", "search"] as const)
        expect(
          (await inTx(venue, (tx) => listOrders(tx, { ...orders, [key]: name }))).rows.map(
            (row) => row.id,
          ),
        ).toEqual([tabId]);
    }
  });

  it("finds a moved order by its typed name and drops its former table from search", async () => {
    const id = await named("Old terrace");
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ billName: "Riley", deliveryTableLabel: "Old terrace" })
        .where(eq(workingOrders.id, id)),
    );
    expect((await list({ q: "Old terrace" })).rows).toEqual([]);
    expect((await list({ q: "Riley" })).rows).toMatchObject([
      { workingOrderId: id, label: "Riley", tables: [] },
    ]);
  });

  it("counts whole portions and ignores extras and cancelled portions", async () => {
    const id = await named("Counted dishes", "Small beer");
    let parentId!: string;
    await inTx(venue, async (tx) => {
      const lines = await tx
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id));
      parentId = lines[0]!.id;
      await tx
        .update(workingOrderLines)
        .set({ quantity: 3000 })
        .where(eq(workingOrderLines.id, lines[0]!.id));
      await addFixtureExtra(tx, venue.cfg, id, parentId, venue.offerFor(TORTE));
    });
    expect(await inTx(venue, (tx) => readFindBill(tx, id))).toMatchObject({ itemCount: 3 });
    await inTx(venue, (tx) =>
      tx.insert(lineServiceCancellations).values({
        lineId: parentId,
        quantity: 1000,
        cancelledAt: new Date().toISOString(),
        wasStarted: false,
        actorId: venue.operatorId,
      }),
    );
    expect(await inTx(venue, (tx) => readFindBill(tx, id))).toMatchObject({ itemCount: 2 });
    await inTx(venue, (tx) =>
      tx
        .update(lineServiceCancellations)
        .set({ quantity: 3000 })
        .where(eq(lineServiceCancellations.lineId, parentId)),
    );
    expect(await inTx(venue, (tx) => readFindBill(tx, id))).toMatchObject({ itemCount: 0 });
  });

  it("gives a bill's invoice type and full-invoice customer, as a payment from Find bill names them", async () => {
    const id = await named("Invoiced");
    expect(await inTx(venue, (tx) => readFindBill(tx, id))).toMatchObject({
      invoiceType: "F2",
      recipient: null,
    });
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({
          invoiceType: "F1",
          recipientTaxId: "X1234567L",
          recipientLegalName: "Example Trading SL",
          recipientAddress: "2 Main Street, 28013 Madrid, Madrid",
          recipientCountryCode: "ES",
          recipientIdentifierType: "passport",
          recipientIdentifierCountryCode: "FR",
        })
        .where(eq(workingOrders.id, id)),
    );
    const customer = {
      taxId: "X1234567L",
      legalName: "Example Trading SL",
      identifierType: "passport",
      identifierCountryCode: "FR",
    };
    expect(await inTx(venue, (tx) => readFindBill(tx, id))).toMatchObject({
      invoiceType: "F1",
      recipient: customer,
    });
    expect((await list({ q: "Invoiced" })).rows).toMatchObject([{ recipient: customer }]);
  });

  it.each([
    [false, 150000, 0, 1],
    [true, 3000, 0, 3],
    [true, 2500, 0, 1],
    [false, 150000, 150000, 0],
  ] as const)(
    "counts a saved whole-portion rule %s, quantity %s and cancelled %s as %s",
    async (countAsPortions, quantity, cancelled, want) => {
      const id = await named("Saved dish", "Small beer");
      await inTx(venue, async (tx) => {
        const [line] = await tx
          .update(workingOrderLines)
          .set({ countAsPortions, quantity })
          .where(eq(workingOrderLines.workingOrderId, id))
          .returning({ id: workingOrderLines.id });
        if (cancelled > 0)
          await tx.insert(lineServiceCancellations).values({
            lineId: line!.id,
            quantity: cancelled,
            cancelledAt: new Date().toISOString(),
            wasStarted: false,
            actorId: venue.operatorId,
          });
      });
      expect(await inTx(venue, (tx) => readFindBill(tx, id))).toMatchObject({ itemCount: want });
    },
  );

  it("sorts a saved measure by its original item count after its unit changes", async () => {
    const menuItemId = venue.offerFor("Small beer");
    const { productId, variantId } = await inTx(venue, async (tx) => {
      const [offer] = await tx
        .select({ productId: menuItems.productId })
        .from(menuItems)
        .where(eq(menuItems.id, menuItemId));
      const unit = await createUnit(
        tx,
        {
          staffName: "Millilitre",
          staffAbbreviation: "ml",
          name: { en: "Millilitre" },
          abbreviation: { en: "ml" },
          precision: 0,
          measure: true,
        },
        "en",
      );
      const productId = offer!.productId!;
      await assignProductUnit(tx, productId, unit.id);
      const [variant] = await setProductVariants(
        tx,
        productId,
        [
          {
            name: "Large",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "3.00",
            available: true,
          },
        ],
        "en",
      );
      await republishMenus(tx);
      return { productId, variantId: variant!.id };
    });
    const id = randomUUID();
    await parkOrder({ db: venue.db }, venue.cfg, {
      id,
      lines: [{ menuItemId, variantId, quantity: "330" }],
      zoneId: venue.counterZone,
      operatorId: venue.operatorId,
    });
    const more = await named("Two dishes", TORTE, TORTE);
    await inTx(venue, (tx) => clearProductUnit(tx, productId));

    const result = await list({ sort: "items", direction: "ascending" });
    expect(result.rows.map((row) => [row.workingOrderId, row.itemCount])).toEqual([
      [id, 1],
      [more, 2],
    ]);
  });

  it("sorts by item count before paging in both directions across fifty rows", async () => {
    const ids: string[] = [];
    for (let n = 1; n <= 51; n++) {
      const id = await named(`Count ${n}`);
      ids.push(id);
      await inTx(venue, (tx) =>
        tx
          .update(workingOrderLines)
          .set({ quantity: n * 1000 })
          .where(eq(workingOrderLines.workingOrderId, id)),
      );
    }
    for (const direction of ["ascending", "descending"]) {
      const expected = direction === "ascending" ? ids : [...ids].reverse();
      for (const page of [0, 1]) {
        const result = await list({ sort: "items", direction, page: String(page) });
        expect(result.total).toBe(51);
        expect(result.rows.map((r) => r.workingOrderId)).toEqual(
          expected.slice(page * 50, (page + 1) * 50),
        );
      }
    }
  });

  async function openBills(filter = "") {
    const page = await send(venue.app, venue.cookie, "GET", "/api/transactions?type=open" + filter);
    expect(page.status).toBe(200);
    return page.json;
  }

  it("Open prices a table with only unsent dishes and omits a seated empty table", async () => {
    await seatedWith(venue);
    const seated = await seatedWith(venue);
    await inTx(venue, (tx) =>
      saveDraft(tx, seated.partyId, venue.operatorId, {
        billId: seated.tabId,
        draftId: null,
        revision: 0,
        lines: [{ menuItemId: venue.offerFor("Small beer"), quantity: "3" }],
      }),
    );
    const page = await openBills();
    expect(page.total).toBe(1);
    expect(page.rows).toMatchObject([
      { bill: { partyId: seated.partyId, total: "9.00", stillOwed: "9.00", unsent: true } },
    ]);
    await inTx(venue, async (tx) => tx.execute(sql`update products set available = 0`));
    expect((await openBills()).rows).toMatchObject([{ bill: { unpriced: true } }]);
  });

  it("prices unsent tables with one service read per zone on each Open refresh", async () => {
    const other = await inTx(venue, async (tx) => {
      const department = await createDepartment(tx, { name: "Garden" });
      const zone = await createServiceZone(tx, {
        name: "Outside",
        departmentId: department.id,
        orderStart: "table",
      });
      await offerProducts(tx, { zone: { zoneId: zone.id }, orderStart: "table" });
      return zone.id;
    });
    for (const quantity of ["1", "3", "2"]) {
      const seated = await seatedWith(quantity === "2" ? { ...venue, zoneId: other } : venue);
      await inTx(venue, (tx) =>
        saveDraft(tx, seated.partyId, venue.operatorId, {
          billId: seated.tabId,
          draftId: null,
          revision: 0,
          lines: [{ menuItemId: venue.offerFor("Small beer"), quantity }],
        }),
      );
    }
    const service = vi.spyOn(VENUE_SERVICE, "resolveDepartmentService");
    try {
      for (const refresh of [1, 2]) {
        const page = await openBills();
        expect(page.rows).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ bill: expect.objectContaining({ total: "3.00" }) }),
            expect.objectContaining({ bill: expect.objectContaining({ total: "9.00" }) }),
            expect.objectContaining({
              bill: expect.objectContaining({ total: "6.00", zoneId: other }),
            }),
          ]),
        );
        expect(service).toHaveBeenCalledTimes(2 * refresh);
      }
    } finally {
      service.mockRestore();
    }
  });

  it("keeps an open draft outside Find a bill while the current order count includes it", async () => {
    const seated = await seatedWith(venue, TORTE);
    await inTx(venue, (tx) =>
      saveDraft(tx, seated.partyId, venue.operatorId, {
        billId: seated.tabId,
        draftId: null,
        revision: 0,
        lines: [
          {
            menuItemId: venue.offerFor("Small beer"),
            variantId: null,
            menuVersionId: null,
            options: [],
            extras: [],
            note: null,
            quantity: "3",
            courseId: null,
            noMerge: false,
          },
        ],
      }),
    );
    expect(await inTx(venue, (tx) => readFindBill(tx, seated.tabId))).toMatchObject({
      itemCount: 1,
    });
    expect(
      (await inTx(venue, (tx) => readOrderStateCounts(tx, [seated.tabId]))).get(seated.tabId),
    ).toMatchObject({ ordered: 4, unsent: 3 });
  });

  it("an issued but unsettled projection retains received bill payments until settlement", async () => {
    const id = await parked(venue, "Croquettes");
    const paymentId = await contribute(id, "4.00");
    const saleId = randomUUID();
    const at = "2026-10-15T12:00:00.000Z";
    await inTx(venue, (tx) =>
      tx.insert(sales).values({
        id: saleId,
        workingOrderId: id,
        source: "device",
        deviceId: venue.deviceId,
        seriesId: venue.seriesId,
        nodeId: venue.cfg.nodeId,
        invoiceNumber: 900001,
        issuedAt: at,
        issuedOffsetMinutes: 120,
        total: 1000,
        vatBreakdown: [],
        locale: venue.cfg.locale,
        invoiceLocales: [venue.cfg.locale],
        fiscalBackend: "verifactu",
        fiscalState: "not_applicable",
        operatorId: venue.operatorId,
      }),
    );
    expect(await inTx(venue, (tx) => readFindBill(tx, id))).toMatchObject({
      paid: "4.00",
      stillOwed: "6.00",
      state: "part-paid",
      collectionStatus: null,
    });
    await inTx(venue, async (tx) => {
      await tx.insert(tenders).values([
        { saleId, method: "cash", amount: 400, settledAt: at, billPaymentId: paymentId },
        { saleId, method: "cash", amount: 600, settledAt: at },
      ]);
      await tx.insert(saleSettlements).values({ saleId, settledAt: at });
    });
    expect(await inTx(venue, (tx) => readFindBill(tx, id))).toMatchObject({
      paid: "10.00",
      stillOwed: "0.00",
    });
  });
  it("a printed table bill a part payment was taken on reads what its Pay window reads: the meal, the part payment as paid and the rest owed", async () => {
    const wine = Array.from({ length: 4 }, () => "Red wine bottle");
    const party = await seatedWith(venue, ...wine);
    expect(
      (await contribute(party.tabId, "30.00", "0.00", { ownReceipt: true })).length,
    ).toBeGreaterThan(0);
    const expectedPartyRevision = await partyRevision(store.db, party.partyId);
    const expectedEdits = await closingEditsForTest(store.db, party.partyId);
    await inTx(venue, (tx) =>
      endMeal(
        tx,
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
        },
        venue.cfg,
        party.partyId,
        {
          billId: party.tabId,
          expectedPartyRevision,
          expectedEdits,
          submissionId: randomUUID(),
          printAnyway: true,
        },
        venue.operatorId,
        null,
      ),
    );
    const balance = await inTx(venue, (tx) =>
      readBillBalance(tx, party.tabId, { now: new Date() }),
    );
    expect(balance).toMatchObject({
      status: "placed",
      total: "120.00",
      received: "30.00",
      outstanding: "90.00",
    });

    expect(await inTx(venue, (tx) => readFindBill(tx, party.tabId))).toMatchObject({
      total: balance.total,
      paid: balance.received,
      stillOwed: balance.outstanding,
      state: "part-paid",
    });
  });
  it("a paid counter bill a part payment was taken on reads the meal as paid and owes nothing, as its Pay window does", async () => {
    const id = await parked(venue, "Red wine bottle", "Red wine bottle");
    await placeOrder(
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      id,
      venue.operatorId,
    );
    await contribute(id, "20.00", "0.00", { ownReceipt: true });
    await contribute(id, "40.00");
    const balance = await inTx(venue, (tx) => readBillBalance(tx, id, { now: new Date() }));
    expect(balance).toMatchObject({ status: "settled", total: "60.00", received: "60.00" });

    expect(await inTx(venue, (tx) => readFindBill(tx, id))).toMatchObject({
      total: "60.00",
      paid: "60.00",
      stillOwed: "0.00",
      state: "paid-not-handed-over",
    });
  });
  it("counts both terminal payouts even when they exceed the payment on an open bill", async () => {
    const id = await parked(venue, "Red wine bottle", "Croquettes");
    const paymentId = await contribute(id, "34.00", "0.00", {
      method: "card",
      entry: "reader",
      tendered: undefined,
    });
    await inTx(venue, async (tx) => {
      for (const reason of ["First payout", "Second payout"]) {
        await tx.insert(refunds).values({
          ...billRefundFields(tx, venue.cfg.nodeId, paymentId),
          billPaymentId: paymentId,
          submissionId: randomUUID(),
          fingerprint: reason,
          appliedAmount: 2000,
          reason,
          authorizedBy: venue.adminId,
          requestedBy: venue.operatorId,
          ...venue.cfg.origin,
          state: "completed",
          completedAt: new Date().toISOString(),
        });
      }
      expect.soft(await readFindBill(tx, id)).toMatchObject({ paid: "-6.00", stillOwed: "46.00" });
      expect(await readBillBalance(tx, id, { now: null })).toMatchObject({
        received: "-6.00",
        outstanding: "46.00",
      });
    });
  });
  it("a settled counter bill whose tender later gave money back reads it as owed, as its Pay window does", async () => {
    const id = await parked(venue, "Red wine bottle");
    const paymentId = await contribute(id, "30.00");
    await inTx(venue, async (tx) => {
      const [tender] = await tx.select().from(tenders).where(eq(tenders.billPaymentId, paymentId));
      await tx.insert(refunds).values({
        saleId: tender!.saleId,
        tenderId: tender!.id,
        ...billRefundFields(tx, venue.cfg.nodeId, paymentId),
        submissionId: randomUUID(),
        fingerprint: "f",
        appliedAmount: 1000,
        reason: "error",
        authorizedBy: venue.operatorId,
        requestedBy: venue.operatorId,
        source: venue.cfg.origin.source,
        deviceId: venue.cfg.origin.deviceId,
        state: "completed",
        completedAt: new Date().toISOString(),
      });
    });
    const balance = await inTx(venue, (tx) => readBillBalance(tx, id, { now: new Date() }));
    expect(balance).toMatchObject({ status: "settled", received: "20.00", outstanding: "10.00" });

    expect(await inTx(venue, (tx) => readFindBill(tx, id))).toMatchObject({
      total: "30.00",
      paid: balance.received,
      stillOwed: balance.outstanding,
      state: "part-paid",
    });
  });
  it("a settled counter bill counts the applied tender without counting its tip as paid", async () => {
    const id = await parked(venue, "Croquettes");
    await contribute(id, "10.00", "2.00");
    expect(await inTx(venue, (tx) => readFindBill(tx, id))).toMatchObject({
      total: "10.00",
      paid: "10.00",
      stillOwed: "0.00",
      state: "paid-not-handed-over",
    });
  });
  it("a settled counter bill reads as paid what its balance reads as received once Correct invoice gave €5 back, and owes nothing", async () => {
    const id = await parked(venue, "Croquettes");
    await contribute(id, "8.00");
    await contribute(id, "2.00", "2.00");
    const [sale] = await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, id)),
    );
    const expectedSplit = await previewedSplit(venue, sale!.id, { gross: "5.00" });
    const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
    const supervisor = { personId: venue.adminId, pin: "1234" };
    const correctionId = await openedCorrection(
      venue,
      sale!.id,
      {
        submissionId: randomUUID(),
        gross: "5.00",
        reasonId: reason!.id,
        note: "Cold",
        expectedSplit,
        override: supervisor,
      },
      venue.cookie,
    );
    const page = await openBills("&staffId=" + venue.operatorId);
    expect(page.rows).toContainEqual(
      expect.objectContaining({
        correction: expect.objectContaining({ id: correctionId, saleId: sale!.id }),
      }),
    );
    const given = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/invoice-corrections/${correctionId}/cash`,
      { submissionId: randomUUID(), amount: "5.00", override: supervisor },
    );
    expect(given.status, JSON.stringify(given.json)).toBe(200);
    expect(
      await inTx(venue, (tx) =>
        tx
          .select({ state: invoiceCorrections.state })
          .from(invoiceCorrections)
          .where(eq(invoiceCorrections.id, correctionId)),
      ),
    ).toEqual([{ state: "filed" }]);

    const row = await inTx(venue, (tx) => readFindBill(tx, id));
    const balance = await inTx(venue, (tx) => readBillBalance(tx, id, { now: new Date() }));
    expect([row.paid, balance.received]).toEqual(["5.00", "5.00"]);
    expect(row).toMatchObject({
      total: "10.00",
      stillOwed: "0.00",
      state: "paid-not-handed-over",
      collectionStatus: null,
    });
  });
  it("pages 101 equal-time orders without loading their whole set into JavaScript", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 101; i++) ids.push(await named("Résumé"));
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ openedAt: "2026-10-01T12:00:00.000Z" })
        .where(inArray(workingOrders.id, ids)),
    );
    const wanted = [...ids].sort().reverse();
    const shown: string[] = [];
    for (let page = 0; page < 3; page++) {
      const result = await list({ page: String(page) });
      expect(result).toMatchObject({ total: 101, page, pageSize: 50 });
      expect(result.rows.map((row) => row.workingOrderId)).toEqual(
        wanted.slice(page * 50, page * 50 + 50),
      );
      shown.push(...result.rows.map((row) => row.workingOrderId));
    }
    expect(new Set(shown).size).toBe(101);
    expect(await list({ page: "3", q: "resume" })).toMatchObject({
      rows: [],
      total: 101,
      page: 3,
    });
    await inTx(venue, async (tx) => {
      const execute = vi.spyOn(tx, "execute");
      const session = (
        tx as unknown as {
          session: { prepareQuery: (query: { sql: string; params: unknown[] }) => unknown };
        }
      ).session;
      const prepared = vi.spyOn(session, "prepareQuery");
      const page = await readFindBills(tx, query({ page: "1" }));
      expect(page.rows).toHaveLength(50);
      const statements = execute.mock.calls.map(([statement]) =>
        typeof statement === "string"
          ? { sql: statement, params: [] }
          : new SQLiteSyncDialect().sqlToQuery(statement.getSQL()),
      );
      const bounded = statements.filter((s) => /limit \? offset \?/i.test(s.sql));
      expect(bounded).toHaveLength(1);
      expect(bounded[0]!.params.slice(-2)).toEqual([50, 50]);
      expect(statements.some((s) => /count\(\*\)/i.test(s.sql))).toBe(true);
      const hydration = prepared.mock.calls
        .map(([query]) => query)
        .filter(
          (query) =>
            query.sql.startsWith("select distinct") &&
            query.sql.includes('from "working_order_lines"'),
        );
      expect(hydration).toHaveLength(1);
      expect(hydration[0]!.params).toEqual(page.rows.map((row) => row.workingOrderId));
      prepared.mockRestore();
      execute.mockRestore();
    });
  });
  it("reports empty filtered totals", async () => {
    await named("Visible");
    expect(await list({ q: "missing" })).toMatchObject({ rows: [], total: 0 });
  });
  it("includes open and placed bills and paid counter orders awaiting handover", async () => {
    const held = await parked(venue, "Small beer");
    const party = await seatedWith(venue, TORTE);
    const placed = await parked(venue, "Octopus");
    await placeOrder(
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      placed,
      venue.operatorId,
    );
    const issued = await placedIssuedBill(venue, "Croquettes");
    expect((await collect(venue, issued, "10.00")).status).toBe(200);
    const abandoned = await parked(venue, "Small beer");
    await abandonHeldOrder({ db: venue.db }, venue.cfg, abandoned);
    const rows = (await list()).rows;
    expect(new Set(rows.map((r) => r.workingOrderId))).toEqual(
      new Set([held, party.tabId, placed, issued]),
    );
    expect(rows.find((r) => r.workingOrderId === held)?.state).toBe("held");
    expect(rows.find((r) => r.workingOrderId === party.tabId)?.state).toBe("unpaid");
    expect(rows.find((r) => r.workingOrderId === placed)?.state).toBe("unpaid");
    expect(rows.find((r) => r.workingOrderId === issued)).toMatchObject({
      state: "paid-not-handed-over",
      total: "10.00",
      paid: "10.00",
      stillOwed: "0.00",
      collectionStatus: null,
    });
    const handover = await send(venue.app, venue.cookie, "POST", `/api/orders/${issued}/collect`, {
      submissionId: randomUUID(),
    });
    expect(handover.status).toBe(200);
    expect((await list()).rows.some((r) => r.workingOrderId === issued)).toBe(false);
    await expect(inTx(venue, (tx) => readFindBill(tx, issued))).rejects.toMatchObject({
      code: "working_order.not_found",
    });
  });
  it("leaves out a counter bill closed as a deferred payment while its kitchen ticket waits, never as paid", async () => {
    const kit = deferredCloseKit(venue, venue.counterZone);
    const deferredBill = await placedIssuedBill(venue, TORTE);
    await kit.close(await kit.requestFor(deferredBill, "18.00", null));
    const url = `/api/sales/${deferredBill}?receiptPreview=1`;
    expect((await send(venue.app, venue.cookie, "GET", url)).status).toBe(200);
    const paid = await placedIssuedBill(venue, "Croquettes");
    expect((await collect(venue, paid, "10.00")).status).toBe(200);
    expect(
      venue.db.all(
        sql`select id from ticket_items where working_order_line_id in (select id from working_order_lines where working_order_id = ${deferredBill})`,
      ),
    ).not.toEqual([]);

    const found = await list();
    expect(found.rows.map((r) => r.workingOrderId)).toEqual([paid]);
    const deferred = await send(
      venue.app,
      venue.cookie,
      "GET",
      "/api/transactions?type=deferred&preset=any",
    );
    expect(deferred.status).toBe(200);
    expect(deferred.json).toMatchObject({ total: 1, rows: [{ workingOrderId: deferredBill }] });
    const settled = await send(
      venue.app,
      venue.cookie,
      "GET",
      "/api/transactions?type=paid&preset=any",
    );
    expect(settled.json).toMatchObject({ total: 1, rows: [{ workingOrderId: paid }] });
    const page = await openBills();
    expect(page.total).toBe(2);
    const bills = (page.rows as { bill: unknown }[]).map(({ bill }) => bill);
    expect(bills).toContainEqual(
      expect.objectContaining({ workingOrderId: deferredBill, deferred: true }),
    );
    expect(bills).toContainEqual(
      expect.objectContaining({ workingOrderId: paid, state: "paid-not-handed-over" }),
    );
  });
  it("derives net applied payments, tips and completed refunds from the same balance facts", async () => {
    const id = (await seatedWith(venue, TORTE)).tabId;
    const paymentId = await contribute(id, "10.00", "2.00");
    expect((await list()).rows[0]).toMatchObject({
      total: "18.00",
      paid: "10.00",
      stillOwed: "8.00",
      state: "part-paid",
    });
    const result = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${id}/payments/${paymentId}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: "4.00",
        tipAmount: "0.00",
        reason: "Returned",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    const row = (await list()).rows[0]!;
    expect(row).toMatchObject({ paid: "6.00", stillOwed: "12.00", state: "part-paid" });
    await inTx(venue, async (tx) => {
      const balance = await readBillBalance(tx, id, { now: new Date() });
      const payments = await readPaymentsByBill(tx, [id]);
      expect(row.paid).toBe(balance.received);
      expect(row.stillOwed).toBe(outstandingOf(balance.total, payments.received.get(id)));
    });
  });
  it("leaves the bill choice open when one search result covers two bills", async () => {
    const { partyId } = await joinedBills();
    const { rows } = await openBills();
    expect(rows).toMatchObject([{ bill: { partyId, total: "21.00" } }]);
    expect(rows).not.toHaveProperty("0.bill.revision");
  });

  it("opens a grouped table at the restored card even when a newer bill has no payment", async () => {
    const first = await joinedBills();
    await strandedPending(venue, first.tabId, 100);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ beforeRestore: true, openedAt: "2025-01-01T00:00:00.000Z" })
        .where(eq(workingOrders.id, first.tabId)),
    );
    expect((await openBills()).rows).toMatchObject([
      { bill: { workingOrderId: first.tabId, total: "21.00" } },
    ]);
    await venue.db.run(sql`update roles set permissions = '[]' where built_in_key = 'staff'`);
    expect((await openBills()).rows).toMatchObject([{ bill: { workingOrderId: first.otherId } }]);
  });

  async function joinedBills() {
    const first = await seatedWith(venue, "Small beer");
    const second = await seatedWith(venue, TORTE);
    await inTx(venue, async (tx) => {
      await VENUE_SERVICE.setBillName(tx, first.tabId, "Riley");
      await tx.insert(partyTables).values({
        partyId: first.partyId,
        tableId: first.tableId,
        leftAt: "2026-10-01T00:00:00Z",
      });
    });
    await inTx(venue, (tx) =>
      combineParties(tx, venue.cfg, {
        from: second.partyId,
        into: first.partyId,
        tables: "join",
        operatorId: venue.operatorId,
      }),
    );
    return { ...first, otherId: second.tabId };
  }
  it("finds a selected bill’s debt while its table stays open for another bill", async () => {
    const first = await joinedBills();
    expect(await openBills("&q=Riley")).toMatchObject({
      total: 1,
      rows: [{ bill: { partyId: first.partyId, total: "21.00", stillOwed: "21.00" } }],
    });
    const response = await send(
      venue.app,
      venue.supervisorTill,
      "POST",
      `/api/parties/${first.partyId}/unpaid-departure`,
      {
        billId: first.tabId,
        expectedPartyRevision: await partyRevision(store.db, first.partyId),
        expectedEdits: await closingEditsForTest(store.db, first.partyId),
        reason: "Guest left",
      },
    );
    expect(response).toMatchObject({ status: 200, json: { state: "open" } });
    const debt = await inTx(venue, (tx) => readFindBill(tx, first.tabId));
    expect(debt).toMatchObject({
      stillOwed: "3.00",
      state: "unpaid",
      orderStatus: "placed",
      collectionStatus: "left_without_paying",
    });
    expect(debt.departedAt).not.toBeNull();
    expect.soft(debt.tables).toHaveLength(2);
    expect
      .soft((await list({ q: "Riley" })).rows)
      .toMatchObject([{ workingOrderId: first.tabId, label: "Riley" }]);
    expect((await list()).rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ workingOrderId: first.tabId, stillOwed: "3.00" }),
      ]),
    );
  });

  it("finds a bill whose receipt was made a full invoice by that invoice's number and customer", async () => {
    const id = await placedIssuedBill(venue, "Small beer");
    const receipt = (await inTx(venue, (tx) => readIssuedSales(tx, [id]))).get(id)!.saleId;
    const swap = await reissue(venue, receipt);
    const [number] = store.db.all<{ number: string }>(sql`select sr.code || '/' || s.invoice_number
      as number from sales s join invoice_series sr on sr.id = s.series_id where s.id = ${swap.invoiceSaleId}`);

    for (const q of [number!.number, "Acme"])
      expect((await list({ q })).rows.map((r) => [r.workingOrderId, r.saleId, r.reissued])).toEqual(
        [[id, receipt, true]],
      );
  });

  it("reads one bill with the customer its receipt was made a full invoice for, as the bill menu does", async () => {
    const id = await placedIssuedBill(venue, "Small beer");
    const other = await placedIssuedBill(venue, "Small beer");
    const receipt = (await inTx(venue, (tx) => readIssuedSales(tx, [id]))).get(id)!.saleId;
    await reissue(venue, receipt);

    expect(await inTx(venue, (tx) => readFindBill(tx, id))).toMatchObject({
      reissued: true,
      latestCustomer: REISSUE_CUSTOMER.legalName,
    });
    expect(await inTx(venue, (tx) => readFindBill(tx, other))).not.toHaveProperty("latestCustomer");
  });

  it("finds a reissued bill by its full invoice's replacement number", async () => {
    const id = await placedIssuedBill(venue, "Small beer");
    const receipt = (await inTx(venue, (tx) => readIssuedSales(tx, [id]))).get(id)!.saleId;
    const swap = await reissue(venue, receipt);
    const replacement = await inTx(venue, (tx) =>
      insertCorrective(tx, swap.invoiceSaleId, { replaces: true }),
    );
    const numbers = store.db.all<{ number: string }>(sql`select sr.code || '/' || s.invoice_number
      as number from sales s join invoice_series sr on sr.id = s.series_id
      where s.id in (${swap.invoiceSaleId}, ${replacement})`);

    for (const q of numbers.map((row) => row.number))
      expect(
        (await list({ q })).rows.map((r) => r.workingOrderId),
        q,
      ).toEqual([id]);
  });

  it("finds a reissued bill by its full invoice's corrected customer name", async () => {
    const id = await placedIssuedBill(venue, "Small beer");
    const receipt = (await inTx(venue, (tx) => readIssuedSales(tx, [id]))).get(id)!.saleId;
    const swap = await reissue(venue, receipt);
    await correctCustomer(
      venue,
      swap.invoiceSaleId,
      { taxId: REISSUE_CUSTOMER.taxId, legalName: "Harbour Foods", countryCode: "ES" },
      REISSUE_CUSTOMER.address,
    );

    for (const q of ["Acme", "Harbour"])
      expect(
        (await list({ q })).rows.map((r) => r.workingOrderId),
        q,
      ).toEqual([id]);
  });

  it("reads issued debt and fresh selection independently of filters", async () => {
    const id = await placedIssuedBill(venue, "Small beer");
    const row = await inTx(venue, (tx) => readFindBill(tx, id));
    expect(row).toMatchObject({
      total: "3.00",
      paid: "0.00",
      stillOwed: "3.00",
      state: "unpaid",
      orderStatus: "placed",
      collectionStatus: "waiting_for_payment",
    });
    expect(row.invoiceNumber).toMatch(/^A\//);
    await inTx(venue, async (tx) =>
      expect(row.stillOwed).toBe((await readIssuedSales(tx, [id])).get(id)?.amountDue),
    );
    await expect(inTx(venue, (tx) => readFindBill(tx, randomUUID()))).rejects.toMatchObject({
      code: "working_order.not_found",
    });
  });
  it("filters any credited staff before counts, with no-zone allowed controls", async () => {
    const own = await parked(venue, "Small beer", TORTE);
    const other = await parkedBy(venue, venue.supervisorId, "Octopus");
    await parkedBy(venue, venue.operatorId, "Small beer");
    const placed = await parkedBy(venue, venue.supervisorId, "Small beer");
    await placeOrder(
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      placed,
      venue.supervisorId,
    );
    const party = await seatedWith(venue, "Small beer");
    await inTx(venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ creditedTo: venue.supervisorId })
        .where(eq(workingOrderLines.workingOrderId, party.tabId)),
    );
    const unzoned = await inTx(venue, async (tx) => {
      const row = await seedWorkingOrder(tx, {
        source: "operator_script",
        nodeId: venue.cfg.nodeId,
        orderNumber: 999,
        label: "No context",
      });
      return row!.id;
    });
    const [line] = await inTx(venue, (tx) =>
      tx
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, own)),
    );
    await inTx(venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ creditedTo: venue.supervisorId })
        .where(eq(workingOrderLines.id, line!.id)),
    );
    expect(
      (await list({ staffId: venue.supervisorId })).rows.map((r) => r.workingOrderId).sort(),
    ).toEqual([own, other, placed, party.tabId].sort());
    await inTx(venue, async (tx) => {
      const scope = (orderId: ReturnType<typeof sql>) => VENUE_SERVICE.orderInZones(orderId, []);
      expect(await readFindBills(tx, query(), scope)).toMatchObject({
        total: 1,
        rows: [{ workingOrderId: unzoned, zoneId: null }],
      });
      await expect(readFindBill(tx, own, scope)).rejects.toMatchObject({
        code: "working_order.not_found",
      });
      expect((await readFindBill(tx, unzoned, scope)).workingOrderId).toBe(unzoned);
    });
  });
  it("retains both staff credits, table names and exact row facts", async () => {
    const party = await seatedWith(venue, TORTE, "Small beer");
    await inTx(venue, async (tx) => {
      await tx
        .update(workingOrders)
        .set({ label: "Former table", billName: "Birthday", openedAt: "2026-10-01T02:00:00.000Z" })
        .where(eq(workingOrders.id, party.tabId));
      const [line] = await tx
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, party.tabId));
      await tx
        .update(workingOrderLines)
        .set({ creditedTo: venue.adminId })
        .where(eq(workingOrderLines.id, line!.id));
    });
    const row = await inTx(venue, (tx) => readFindBill(tx, party.tabId));
    expect(row).toMatchObject({
      workingOrderId: party.tabId,
      partyId: party.partyId,
      label: "Birthday",
      itemCount: 2,
      total: "21.00",
      paid: "0.00",
      stillOwed: "21.00",
      earlierDay: true,
      orderStatus: "open",
      state: "unpaid",
      zoneId: venue.zoneId,
    });
    expect(row.zoneName).toBeTruthy();
    expect(row.tables).toHaveLength(1);
    expect(row.staff).toContainEqual({ id: venue.adminId, name: "Administrator" });
    expect(row.staff).toContainEqual({ id: venue.operatorId, name: "Anna" });
    expect((await list({ staffId: venue.adminId })).total).toBe(1);
    expect((await list({ q: row.tables[0]! })).rows.map((r) => r.workingOrderId)).toContain(
      party.tabId,
    );
  });
  it("ranks accent-insensitive words, preserves trailing boundaries and never interpolates search SQL", async () => {
    const exact = await named("Café");
    const prefix = await named("Cafeteria");
    const inside = await named("Bookcafe");
    expect((await list({ q: "cafe" })).rows.map((r) => r.workingOrderId)).toEqual([
      exact,
      prefix,
      inside,
    ]);
    expect((await list({ q: "CAFÉ " })).rows.map((r) => r.workingOrderId)).toEqual([exact]);
    expect(await list({ q: "!!!" })).toMatchObject({ rows: [], total: 0 });
    expect(await list({ q: "' OR 1=1 --" })).toMatchObject({ rows: [], total: 0 });
    const row = await inTx(venue, (tx) => readFindBill(tx, exact));
    expect(
      (await list({ q: String(row.orderNumber) })).rows.map((r) => r.workingOrderId),
    ).toContain(exact);
  });
  it("sorts money numerically both ways and leaves missing labels last", async () => {
    const two = await named("Alpha", "Small beer");
    const ten = await named("Beta", "Croquettes");
    const empty = await inTx(venue, async (tx) => {
      await tx
        .update(workingOrderLines)
        .set({ lineTotal: 200 })
        .where(eq(workingOrderLines.workingOrderId, two));
      const row = await seedWorkingOrder(tx, {
        source: "operator_script",
        nodeId: venue.cfg.nodeId,
        orderNumber: 999,
      });
      return row!.id;
    });
    expect(
      (await list({ sort: "total", direction: "ascending" })).rows.map((r) => r.workingOrderId),
    ).toEqual([empty, two, ten]);
    expect(
      (await list({ sort: "total", direction: "descending" })).rows.map((r) => r.workingOrderId),
    ).toEqual([ten, two, empty]);
    expect(
      (await list({ sort: "tableName", direction: "ascending" })).rows.map((r) => r.workingOrderId),
    ).toEqual([two, ten, empty]);
    expect(
      (await list({ sort: "tableName", direction: "descending" })).rows.map(
        (r) => r.workingOrderId,
      ),
    ).toEqual([ten, two, empty]);
  });
  it.each([true, false])("counts only received payments (table %s)", async (table) => {
    const id = table ? (await seatedWith(venue, TORTE)).tabId : await parked(venue, TORTE);
    await inTx(venue, async (tx) => {
      const inserted = await tx
        .insert(billPayments)
        .values(
          [
            {
              state: "received" as const,
              receivedAt: new Date().toISOString(),
              applied: 1000,
              tip: 200,
              tendered: 1200,
            },
            { state: "pending" as const, applied: 300, tip: 0, tendered: 300 },
            {
              state: "failed" as const,
              failedAt: new Date().toISOString(),
              applied: 400,
              tip: 0,
              tendered: 400,
            },
            {
              state: "declined" as const,
              receivedAt: new Date().toISOString(),
              applied: 500,
              tip: 0,
              tendered: 500,
            },
          ].map((row) => ({
            ...row,
            workingOrderId: id,
            submissionId: randomUUID(),
            fingerprint: "f",
            kind: "contribution" as const,
            method: "cash" as const,
            requestedBy: venue.operatorId,
            ...venue.cfg.origin,
          })),
        )
        .returning({ id: billPayments.id });
      await tx.insert(refunds).values({
        billPaymentId: inserted[0]!.id,
        ...billRefundFields(tx, venue.cfg.nodeId, inserted[0]!.id),
        submissionId: randomUUID(),
        fingerprint: "f",
        appliedAmount: 400,
        tipAmount: 0,
        reason: "Awaiting outcome",
        authorizedBy: venue.adminId,
        requestedBy: venue.operatorId,
        ...venue.cfg.origin,
        state: "pending",
      });
    });
    const row = await inTx(venue, (tx) => readFindBill(tx, id));
    expect(await inTx(venue, (tx) => openRefunds(tx, () => sql`0`))).toEqual([]);
    expect((await openBills("&zoneId=" + randomUUID())).rows).toEqual([]);
    const filters = ["", "&q=" + row.orderNumber, "&zoneId=" + row.zoneId];
    if (table) filters.push("&q=" + encodeURIComponent(row.tables[0]!));
    for (const filter of filters)
      expect((await openBills(filter)).rows).toContainEqual(
        expect.objectContaining({
          refundBillId: id,
          amount: "4.00",
          orderNumber: row.orderNumber,
          tables: row.tables,
        }),
      );
    expect(row).toMatchObject({
      total: "18.00",
      paid: "10.00",
      stillOwed: "8.00",
      state: "part-paid",
    });
    await inTx(venue, async (tx) => {
      expect((await readPaymentsByBill(tx, [id])).received.get(id)).toBe(row.paid);
      expect((await readBillBalance(tx, id, { now: new Date() })).reserved).toBe("3.00");
    });
  });
  it("counts settled linked tenders once and leaves finished table bills out", async () => {
    const counter = await parked(venue, "Croquettes");
    await contribute(counter, "4.00");
    await contribute(counter, "6.00");
    expect((await list()).rows).toEqual([
      expect.objectContaining({
        workingOrderId: counter,
        state: "paid-not-handed-over",
        total: "10.00",
        paid: "10.00",
        stillOwed: "0.00",
      }),
    ]);
    const party = await seatedWith(venue, TORTE);
    await contribute(party.tabId, "18.00");
    expect((await list()).rows.map((row) => row.workingOrderId)).toEqual([counter]);
    await expect(inTx(venue, (tx) => readFindBill(tx, party.tabId))).rejects.toMatchObject({
      code: "working_order.not_found",
    });
  });
  it("sorts each semantic column in both directions with stable ties", async () => {
    const first = await parkedBy(venue, venue.supervisorId, "Small beer");
    const second = await parkedBy(venue, venue.operatorId, TORTE, "Small beer");
    const third = await placedIssuedBill(venue, "Croquettes");
    await contribute(second, "1.00");
    await inTx(venue, async (tx) => {
      await tx
        .update(workingOrders)
        .set({ label: "Alpha", billName: "Zulu", openedAt: "2026-10-12T12:00:00.000Z" })
        .where(eq(workingOrders.id, first));
      await tx
        .update(workingOrders)
        .set({ label: "Zulu", billName: "Alpha", openedAt: "2026-10-13T12:00:00.000Z" })
        .where(eq(workingOrders.id, second));
      // A placed order's label and opened time cannot be rewritten. Its real opening is newest.
      await tx
        .update(floorZones)
        .set({ name: "Alpha zone" })
        .where(eq(floorZones.id, venue.counterZone));
    });
    const idDesc = [first, third].sort().reverse();
    const orders: Record<string, string[]> = {
      openedAt: [first, second, third],
      tableName: [second, first, third],
      staff: [...[second, third].sort().reverse(), first],
      items: [...idDesc, second],
      total: [first, third, second],
      paid: [...idDesc, second],
      state: [first, second, third],
      zone: [...[first, second, third].sort().reverse()],
    };
    for (const [sort, ascending] of Object.entries(orders)) {
      expect(
        (await list({ sort, direction: "ascending" })).rows.map((row) => row.workingOrderId),
        sort,
      ).toEqual(ascending);
      // Null table/name remains last; ties always keep the deterministic id direction.
      const descending =
        sort === "tableName"
          ? [first, second, third]
          : sort === "items" || sort === "paid"
            ? [second, ...idDesc]
            : sort === "staff"
              ? [first, ...[second, third].sort().reverse()]
              : sort === "zone"
                ? ascending
                : [...ascending].reverse();
      expect(
        (await list({ sort, direction: "descending" })).rows.map((row) => row.workingOrderId),
        sort,
      ).toEqual(descending);
    }
  });
  it("sorts distinct recorded zones while keeping no-zone rows last", async () => {
    const counter = await parked(venue, "Small beer");
    const party = await seatedWith(venue, TORTE);
    const noZone = await inTx(venue, (tx) =>
      seedWorkingOrder(tx, {
        source: "operator_script",
        nodeId: venue.cfg.nodeId,
        orderNumber: 999,
      }),
    );
    await inTx(venue, async (tx) => {
      await tx.update(floorZones).set({ name: "Alpha" }).where(eq(floorZones.id, venue.zoneId));
      await tx.update(floorZones).set({ name: "Zulu" }).where(eq(floorZones.id, venue.counterZone));
    });
    expect(
      (await list({ sort: "zone", direction: "ascending" })).rows.map((row) => row.workingOrderId),
    ).toEqual([party.tabId, counter, noZone!.id]);
    expect(
      (await list({ sort: "zone", direction: "descending" })).rows.map((row) => row.workingOrderId),
    ).toEqual([counter, party.tabId, noZone!.id]);
  });
  it("keeps original issued totals but reads corrected debt and departed receipt identity", async () => {
    const id = await placedIssuedBill(venue, "Small beer");
    await credit(venue, id, "1.00", "-1.10");
    const row = await inTx(venue, (tx) => readFindBill(tx, id));
    expect(row).toMatchObject({
      total: "3.00",
      paid: "0.00",
      stillOwed: "1.90",
      collectionStatus: "waiting_for_payment",
    });
    expect((await list({ q: row.invoiceNumber! })).rows.map((r) => r.workingOrderId)).toEqual([id]);
    const party = await departed(venue, TORTE);
    const debt = await inTx(venue, (tx) => readFindBill(tx, party.tabId));
    expect(debt).toMatchObject({
      partyId: party.partyId,
      collectionStatus: "left_without_paying",
      total: "18.00",
      stillOwed: "18.00",
    });
    expect(debt.departedAt).not.toBeNull();
    expect(debt.tables).toHaveLength(1);
    expect((await list({ q: debt.tables[0]! })).rows.map((r) => r.workingOrderId)).toEqual([
      party.tabId,
    ]);
  });
  it("reads a replaced bill as owing what it owed, and less after a refund of its replacement", async () => {
    const id = await placedIssuedBill(venue, "Small beer");
    const owed = async () => {
      const row = await inTx(venue, (tx) => readFindBill(tx, id));
      const issued = await inTx(venue, (tx) => readIssuedSales(tx, [id]));
      return [row.stillOwed, issued.get(id)?.amountDue];
    };
    const [sale] = await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, id)),
    );
    const replacement = await inTx(venue, (tx) =>
      insertCorrective(tx, sale!.id, { replaces: true }),
    );
    expect(await owed()).toEqual(["3.00", "3.00"]);

    await inTx(venue, (tx) => insertCorrective(tx, replacement, { total: "-1.21" }));
    expect(await owed()).toEqual(["1.79", "1.79"]);
  });
  it("collects a replaced bill whose replacement was refunded at what is left", async () => {
    const id = await placedIssuedBill(venue, "Small beer");
    const [sale] = await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, id)),
    );
    const replacement = await inTx(venue, (tx) =>
      insertCorrective(tx, sale!.id, { replaces: true }),
    );
    await inTx(venue, (tx) => insertCorrective(tx, replacement, { total: "-1.21" }));

    const answer = await collect(venue, id, "1.79");

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(await inTx(venue, (tx) => readFindBill(tx, id))).toMatchObject({
      paid: "1.79",
      stillOwed: "0.00",
    });
  });
  it("marks earlier days at the venue business boundary rather than midnight", async () => {
    const id = await parked(venue, "Small beer");
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ openedAt: "2026-10-14T03:00:00.000Z" })
        .where(eq(workingOrders.id, id)),
    );
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-10-15T02:59:59.999Z"));
      expect((await inTx(venue, (tx) => readFindBill(tx, id))).earlierDay).toBe(false);
      vi.setSystemTime(new Date("2026-10-15T03:00:00.000Z"));
      expect((await inTx(venue, (tx) => readFindBill(tx, id))).earlierDay).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers collection only while the legacy collector can take a positive debt", async () => {
    const cleared = await placedIssuedBill(venue, "Small beer");
    await credit(venue, cleared, "2.73", "-3.00");
    expect(await inTx(venue, (tx) => readFindBill(tx, cleared))).toMatchObject({
      stillOwed: "0.00",
      collectionStatus: null,
    });
    const pending = await placedIssuedBill(venue, TORTE);
    await inTx(venue, (tx) =>
      tx.insert(billPayments).values({
        workingOrderId: pending,
        submissionId: randomUUID(),
        fingerprint: "f",
        kind: "contribution",
        method: "cash",
        applied: 100,
        tip: 0,
        tendered: 100,
        state: "pending",
        requestedBy: venue.operatorId,
        ...venue.cfg.origin,
      }),
    );
    expect(await inTx(venue, (tx) => readFindBill(tx, pending))).toMatchObject({
      stillOwed: "18.00",
      collectionStatus: null,
    });
  });
});

describe("Find a bill counts an advance given back as the Pay window does", () => {
  async function advanceOn(billId: string, amount: string): Promise<string> {
    await contribute(billId, amount, "0.00", { ownReceipt: true });
    const [row] = await inTx(venue, (tx) =>
      tx.select().from(billAdvances).where(eq(billAdvances.workingOrderId, billId)),
    );
    return row!.advanceSaleId;
  }
  async function giveBack(saleId: string, amount: string) {
    const request: GiveBackRequest = { purpose: "goodwill", amount, extra: "0.00", way: "cash" };
    const path = `/api/transactions/${saleId}/give-back`;
    const shown = await send(venue.app, venue.cookie, "POST", `${path}/preview`, request);
    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
    const given = await send(venue.app, venue.cookie, "POST", path, {
      ...request,
      reasonId: reason!.id,
      note: "Money given back",
      expected: (shown.json as unknown as GiveBackPlan).parts,
      refundsSeen: await refundsSeenOn(venue.app, venue.cookie, saleId),
      submissionIds: {
        refund: randomUUID(),
        extra: randomUUID(),
        correction: randomUUID(),
        leg: randomUUID(),
      },
      override: { personId: venue.adminId, pin: "1234" },
    });
    expect(given.status, JSON.stringify(given.json)).toBe(200);
  }
  async function expectAsPayWindow(billId: string, paid: string) {
    const balance = await inTx(venue, (tx) => readBillBalance(tx, billId, { now: new Date() }));
    expect(balance.received).toBe(paid);
    expect(await inTx(venue, (tx) => readFindBill(tx, billId))).toMatchObject({
      paid,
      stillOwed: balance.outstanding,
    });
  }
  const wine = () => Array.from({ length: 4 }, () => "Red wine bottle");

  it("an open bill whose advance was given back in full counts nothing paid", async () => {
    const { tabId } = await seatedWith(venue, ...wine());
    await giveBack(await advanceOn(tabId, "30.00"), "30.00");
    await expectAsPayWindow(tabId, "0.00");
  });
  it("an open bill whose advance was given back in part counts what is left of it", async () => {
    const { tabId } = await seatedWith(venue, ...wine());
    await giveBack(await advanceOn(tabId, "30.00"), "10.00");
    await expectAsPayWindow(tabId, "20.00");
  });
  it("a reopened bill whose advance was then given back in full counts nothing paid", async () => {
    const party = await seatedWith(venue, ...wine());
    const advanceId = await advanceOn(party.tabId, "30.00");
    await store.db
      .run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    await splitFixture.printed(venue, party);
    const reopened = await splitFixture.split(venue, party.tabId, venue.cookie);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const billId = reopened.json.billId as string;
    await expectAsPayWindow(billId, "30.00");
    await giveBack(advanceId, "30.00");
    await expectAsPayWindow(billId, "0.00");
  });
});

describe("Find a bill's owed and counter bills", () => {
  const ids = async (values: Record<string, string>) =>
    new Set((await list(values)).rows.map((r) => r.workingOrderId));
  async function printedAtTable(...names: string[]) {
    const party = await seatedWith(venue, ...names);
    await inTx(venue, async (tx) =>
      endMeal(
        tx,
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
        },
        venue.cfg,
        party.partyId,
        {
          billId: party.tabId,
          expectedPartyRevision: await partyRevision(store.db, party.partyId),
          expectedEdits: await closingEditsForTest(store.db, party.partyId),
          submissionId: randomUUID(),
          printAnyway: true,
        },
        venue.operatorId,
        null,
      ),
    );
    return party;
  }

  it("owes a bill left unpaid, part-paid or not, and not a seated table's printed bill", async () => {
    const left = await departed(venue, TORTE);
    const partPaid = await seatedWith(venue, "Red wine bottle");
    await contribute(partPaid.tabId, "5.00");
    const departure = await send(
      venue.app,
      venue.supervisorTill,
      "POST",
      `/api/parties/${partPaid.partyId}/unpaid-departure`,
      {
        billId: partPaid.tabId,
        expectedPartyRevision: await partyRevision(store.db, partPaid.partyId),
        reason: "Left without paying",
      },
    );
    expect(departure.status, JSON.stringify(departure.json)).toBe(200);
    const printed = await printedAtTable(TORTE);
    const presented = await placedIssuedBill(venue, "Small beer");
    await seatedWith(venue, "Octopus");
    await parked(venue, "Small beer");

    expect(await ids({ owed: "true" })).toEqual(new Set([left.tabId, partPaid.tabId]));
    expect(
      (await list({ owed: "true" })).rows.find((r) => r.workingOrderId === partPaid.tabId),
    ).toMatchObject({
      state: "part-paid",
      collectionStatus: "left_without_paying",
      stillOwed: "25.00",
    });
    expect((await ids({})).has(printed.tabId)).toBe(true);
    expect((await ids({})).has(presented)).toBe(true);
  });

  it("stops owing a bill left unpaid once a correction gives back all it owed", async () => {
    const left = await departed(venue, TORTE);
    expect(await ids({ owed: "true" })).toEqual(new Set([left.tabId]));
    await credit(venue, left.tabId, "16.36", "-18.00");
    expect(await inTx(venue, (tx) => readFindBill(tx, left.tabId))).toMatchObject({
      orderStatus: "placed",
      stillOwed: "0.00",
    });
    expect(await ids({ owed: "true" })).toEqual(new Set());
  });

  it("stops owing a bill left unpaid once Reopen bill credits its receipt", async () => {
    const left = await departed(venue, TORTE);
    expect(await ids({ owed: "true" })).toEqual(new Set([left.tabId]));
    const reopened = await splitFixture.split(venue, left.tabId, venue.cookie, venue.app, {
      to: { tableId: left.tableId },
      otherPartyId: null,
      expectedEdits: [],
    });
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    expect(await ids({ owed: "true" })).toEqual(new Set());
  });

  it("lists every counter order, held, presented or paid and waiting, and with owed both kinds", async () => {
    const held = await parked(venue, "Small beer");
    const presented = await placedIssuedBill(venue, "Small beer");
    const waiting = await placedIssuedBill(venue, "Croquettes");
    expect((await collect(venue, waiting, "10.00")).status).toBe(200);
    const seated = await seatedWith(venue, TORTE);
    const left = await departed(venue, "Octopus");

    expect(await ids({ counter: "true" })).toEqual(new Set([held, presented, waiting]));
    expect(await ids({ counter: "true", owed: "true" })).toEqual(
      new Set([held, presented, waiting, left.tabId]),
    );
    expect((await ids({})).has(seated.tabId)).toBe(true);
  });
});

describe("Find a bill on a bill reopened in place", () => {
  it("totals its live lines, not its receipt", async () => {
    const party = await seatedWith(venue, TORTE, "Croquettes");
    await store.db
      .run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    await splitFixture.printed(venue, party);
    const receipt = await inTx(venue, (tx) => readFindBill(tx, party.tabId));
    const reopened = await splitFixture.reopenInPlace(venue, party.tabId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const croquettes = (await splitFixture.dishesOf(venue, party.tabId)).find(
      (line) => line.name === "Croquettes",
    )!;
    seedUnserved(venue, party.tabId, croquettes.lineNo);
    const { path, body } = await cancelItemRequest(store.db, party.tabId, croquettes.lineNo, "1", {
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
    });
    const cancelled = await send(venue.app, venue.supervisorTill, "POST", path, body);
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);

    const read = await inTx(venue, (tx) => readFindBill(tx, party.tabId));

    expect(receipt).toMatchObject({ total: "28.00" });
    expect(read).toMatchObject({ total: "18.00", paid: "0.00", stillOwed: "18.00" });
  });
});
