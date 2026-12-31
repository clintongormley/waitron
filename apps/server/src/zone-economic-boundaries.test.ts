import { cancelBillDirectly } from "./testing/cancel-bill.js";
import { observedCancelItem } from "./testing/cancel-line.js";
import { cancelItem } from "./line-cancel.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { withTransaction, workingOrderLines, billPayments, floorZones } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createCategory, createProduct } from "@waitron/menu";
import {
  createServiceZone,
  readProfileServiceScopes,
  setProfileServiceAccess,
} from "@waitron/venue-service";
import { createPinThrottle, loginWithPin } from "@waitron/identity";
import { decimal, deviceOrigin } from "@waitron/shared";
import { provisionBillVenue, type BillVenue } from "./testing/bill-venue.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { TradingAdmission } from "./trading-admission.js";
import { zoneRepairGate } from "./zone-repair-serving.js";
import { mountTillApi } from "./till-api.js";
import { overridePinAttempts } from "./till-request-fields.js";
import { markOrderPlaced } from "./working-order-counter.js";
import { priceForIssuance, issueUnpaidInvoice } from "./working-order-invoice.js";
import { updateHeldOrder, updateOrderLine } from "./working-order-held-write.js";
import { parkOrder } from "./working-order-open.js";
import { mergeBills, moveDishes } from "./bill-actions.js";
import { applyAdjustment } from "./adjustments-apply.js";
import { recordUnpaidDeparture } from "./unpaid-departure.js";
import { creditWholeInvoice, readOrderInvoice } from "./cancel-credit.js";
import { createTable } from "./testing/live-table.js";
import { openPartyTab, fireAll, splitPartyBill } from "./testing/serve-line.js";
import { readBillEditState } from "./bill-editing.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { withoutRefundNeeds } from "./testing/refund-advice.js";

let venue: BillVenue;
let offer: string;
let tableOffer: string;
let ready: TradingAdmission;
const quiet = () => {};
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-14T23:30:00Z") });
    venue = await provisionBillVenue(db);
    ready = new TradingAdmission();
    ready.admit();
    offer = await withTransaction(db, async (tx) => {
      const category = await createCategory(tx, { name: "Zone boundary dishes" });
      const product = await createProduct(tx, {
        categoryId: category.id,
        name: "Boundary dish",
        customerName: { "en-GB": "Customer dish" },
        kitchenName: "Kitchen dish",
        pricingUnit: "each",
        unitPrice: decimal("12.10"),
      });
      const offers = await offerProducts(tx, { productIds: [product.id] });
      tableOffer = (
        await offerProducts(tx, {
          zone: { zoneId: venue.zoneId },
          orderStart: "table",
          productIds: [product.id],
        })
      ).offerFor(product.id);
      return offers.offerFor(product.id);
    });
  },
});
afterAll(() => vi.useRealTimers());
const closedStates = ["unchecked", "missing", "invalid", "restart_required"] as const;
function closed(state: (typeof closedStates)[number]) {
  const admission = new TradingAdmission();
  if (state === "restart_required") admission.requireRestart();
  else if (state !== "unchecked") admission.repairOnly(state);
  return admission;
}
function fiscal(admission: TradingAdmission) {
  return { ...venue, admission, log: quiet };
}
async function held(dishes: "one" | "two" = "one") {
  const id: string = randomUUID();
  await parkOrder({ db: venue.db }, venue.cfg, {
    id,
    operatorId: venue.operatorId,
    lines:
      dishes === "one"
        ? [{ menuItemId: offer, quantity: "2" }]
        : [
            { menuItemId: offer, quantity: "1" },
            { menuItemId: offer, quantity: "1" },
          ],
  });
  const lines = await venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, id))
    .orderBy(workingOrderLines.lineNo);
  return { id, line: lines[0]!, lines };
}

async function tableBill() {
  return withTransaction(venue.db, async (tx) => {
    const table = await createTable(tx, {
      label: `Boundary ${randomUUID()}`,
      zoneId: venue.zoneId,
    });
    const party = await openPartyTab(tx, venue.cfg, {
      tableId: table.id,
      operatorId: venue.operatorId,
      lines: [{ menuItemId: tableOffer, quantity: "2" }],
    });
    await fireAll(tx, venue.cfg, party.tabId);
    return party;
  });
}
async function issued(id: string) {
  await withTransaction(venue.db, async (tx) => {
    await issueUnpaidInvoice(
      tx,
      { db: venue.db, backend: venue.backend, clock: venue.clock, admission: ready },
      venue.cfg,
      await priceForIssuance(tx, venue.clock, venue.backend, venue.cfg, id, { asked: true }),
      venue.operatorId,
    );
    await markOrderPlaced(tx, venue.clock, venue.cfg, id, venue.operatorId);
  });
}
async function received(id: string, amount: number, fire = true) {
  await withTransaction(venue.db, async (tx) => {
    if (fire) await fireAll(tx, venue.cfg, id);
    await tx.insert(billPayments).values({
      workingOrderId: id,
      submissionId: randomUUID(),
      fingerprint: "boundary-fixture",
      kind: "contribution",
      method: "cash",
      applied: amount,
      tendered: amount,
      state: "received",
      requestedBy: venue.operatorId,
      ...venue.cfg.origin,
      receivedAt: "2026-10-14T23:29:00.000Z",
    });
  });
}

function partyRevision(partyId: string) {
  return venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  )[0]!.revision;
}

function snapshot() {
  const tables = [
    "working_orders",
    "working_order_lines",
    "bill_payments",
    "payments",
    "sales",
    "tenders",
    "invoice_series",
    "verifactu_records",
    "order_amendments",
    "unpaid_departures",
    "adjustments",
    "sale_settlements",
  ];
  return Object.fromEntries(
    tables.map((name) => [
      name,
      venue.db.all(sql`select * from ${sql.identifier(name)} order by rowid`),
    ]),
  );
}
async function operator() {
  const session = await withTransaction(venue.db, (tx) =>
    loginWithPin(tx, { deviceId: venue.deviceId, personId: venue.adminId, pin: "1234" }),
  );
  return {
    personId: venue.adminId,
    sessionId: session.id,
    token: session.token,
    attempts: overridePinAttempts(createPinThrottle(), venue.deviceId),
  };
}

describe("direct economic orchestration before startup admission", () => {
  for (const state of closedStates) {
    it.each([
      "save",
      "line",
      "move-dishes",
      "merge",
      "adjustment",
      "departure",
      "cancel",
      "auto-issue",
      "unpaid-issue",
      "credit",
    ] as const)(`${state} blocks %s before economic writes`, async (operation) => {
      let { id, line } = await held();
      let partyId = "";
      let fromBillId = "";
      if (operation === "merge") {
        ({ tabId: id, partyId } = await tableBill());
        fromBillId = (
          await withTransaction(venue.db, (tx) =>
            splitPartyBill(tx, venue.cfg, id, [{ lineNo: 1, quantity: "1" }]),
          )
        ).billId;
      }
      if (operation === "departure") {
        const table = await tableBill();
        id = table.tabId;
        partyId = table.partyId;
        line = (
          await venue.db
            .select()
            .from(workingOrderLines)
            .where(eq(workingOrderLines.workingOrderId, id))
        )[0]!;
      }
      if (operation === "cancel" || operation === "credit") await issued(id);
      if (operation === "auto-issue") await received(id, 2420);
      const admission = closed(state);
      const deps = fiscal(admission);
      const authority = { admission, operatorId: venue.operatorId, expectedEdit: null };
      const actor = await operator();
      const command = {
        ...authority,
        submissionId: randomUUID(),
        expectedPartyRevision: 0,
        expectedRevision: 0,
        orderId: id,
        lineId: line.id,
        reasonId: venue.db.all<{ id: string }>(
          sql`select id from adjustment_reasons where kind = 'void' limit 1`,
        )[0]!.id,
        action: "cancel" as const,
        note: null,
      };
      const invoice = await withTransaction(venue.db, (tx) =>
        priceForIssuance(tx, venue.clock, venue.backend, venue.cfg, id, { asked: true }),
      );
      const before = snapshot();
      const write = () => {
        if (operation === "save")
          return updateHeldOrder(deps, venue.cfg, id, {
            ...authority,
            revision: 0,
            lines: [{ workingOrderLineId: line.id, menuItemId: offer, quantity: "1" }],
          });
        if (operation === "cancel") return cancelBillDirectly(deps, venue.cfg, id, actor);
        return withTransaction(venue.db, async (tx) => {
          if (operation === "line")
            return updateOrderLine(
              tx,
              venue.cfg,
              id,
              1,
              { portionLineNos: [], quantity: "1" },
              0,
              authority,
            );
          if (operation === "move-dishes")
            return moveDishes(tx, venue.cfg, id, null, [line.id], {
              ...authority,
              expectedEdits: [await readBillEditState(tx, id)],
            });
          if (operation === "merge")
            return mergeBills(tx, venue.cfg, id, fromBillId, {
              ...authority,
              expectedPartyRevision: partyRevision(partyId),
              expectedEdits: [
                await readBillEditState(tx, id),
                await readBillEditState(tx, fromBillId),
              ].sort((a, b) => a.billId.localeCompare(b.billId)),
            });
          if (operation === "adjustment") return applyAdjustment(tx, venue.cfg, command, "en-GB");
          if (operation === "departure")
            return recordUnpaidDeparture(
              tx,
              deps,
              venue.cfg,
              partyId,
              {
                billId: id,
                expectedPartyRevision: 0,
                expectedEdits: [await readBillEditState(tx, id)],
                reason: "Guest left",
              },
              actor,
            );
          if (operation === "auto-issue")
            return issueIfFullyPaid(tx, deps, venue.cfg, id, venue.operatorId);
          if (operation === "unpaid-issue")
            return issueUnpaidInvoice(
              tx,
              { db: venue.db, backend: venue.backend, clock: venue.clock, admission: admission },
              venue.cfg,
              invoice,
              venue.operatorId,
            );
          return creditWholeInvoice(
            tx,
            deps,
            venue.cfg,
            (await readOrderInvoice(tx, id))!,
            {
              sessionId: actor.sessionId,
            },
            { reason: "article_80", personId: actor.personId },
          );
        });
      };
      const outcome = await write().then(
        (value) => ({ value }),
        (error) => ({ error }),
      );
      expect({ outcome, rows: snapshot() }).toEqual({
        outcome: {
          error: expect.objectContaining({
            code: "venue.time_zone_not_ready",
            params: { reason: state },
          }),
        },
        rows: before,
      });
    });
  }
});

it.each(closedStates)(
  "%s prevents route save and safe-verb mutations before terminal writes",
  async (state) => {
    const admission = closed(state);
    for (const [method, path] of [
      ["PUT", "/api/working-orders/example"],
      ["GET", "/management-api/future-write"],
      ["POST", "/api/bills/example/move-dishes"],
      ["POST", "/management-api/payments/resolve"],
    ]) {
      let writes = 0;
      const app = new Hono();
      app.use("*", zoneRepairGate(admission));
      app.all("*", (c) => {
        writes++;
        return c.json({ written: true });
      });
      const response = await app.request(path!, { method });
      expect({ status: response.status, writes }).toEqual({ status: 409, writes: 0 });
      expect(await response.json()).toEqual({
        error: { code: "venue.time_zone_not_ready", params: { reason: state } },
      });
      expect(writes).toBe(0);
    }
  },
);

it("an admitted direct issue uses the writing venue's calendar and preserves old invoices", async () => {
  const { id } = await held();
  const reading = venue.clock.now();
  const clock = {
    ...venue.clock,
    now: () => ({ ...reading, instant: new Date("2026-10-14T23:30:00Z"), offsetMinutes: 0 }),
  };
  const before = venue.db.all(sql`select * from verifactu_records order by rowid`);
  await withTransaction(venue.db, async (tx) => {
    const invoice = await priceForIssuance(tx, clock, venue.backend, venue.cfg, id, {
      asked: true,
    });
    await issueUnpaidInvoice(
      tx,
      { db: venue.db, backend: venue.backend, clock: venue.clock, admission: ready },
      venue.cfg,
      invoice,
      venue.operatorId,
    );
  });
  const [sale] = venue.db.all(
    sql`select issued_offset_minutes, issued_at from sales where working_order_id = ${id}`,
  );
  expect(sale).toEqual({ issued_offset_minutes: 120, issued_at: "2026-10-14T23:30:00.000Z" });
  const after = venue.db.all(sql`select * from verifactu_records order by rowid`);
  expect(after.slice(0, before.length)).toEqual(before);
  expect(after).toHaveLength(before.length + 1);
});

it("returns an authenticated settled replay without reading a current issue clock", async () => {
  const { id } = await held();
  const actor = await operator();
  const request = {
    submissionId: id,
    kind: "share" as const,
    shareOf: 1,
    method: "cash" as const,
    tendered: "24.20",
    applied: "24.20",
    tip: "0.00",
    expectedEdit: null,
  };
  const original = await takeBillPayment(
    fiscal(ready),
    { ...venue.cfg, origin: deviceOrigin(venue.deviceId) },
    id,
    request,
    actor,
  );
  const before = snapshot();
  const deps = {
    ...fiscal(closed("invalid")),
    clock: {
      ...venue.clock,
      now: () => {
        throw new Error("replay acquired an issue clock");
      },
    },
  };
  expect(
    await takeBillPayment(
      deps,
      { ...venue.cfg, origin: deviceOrigin(venue.deviceId) },
      id,
      request,
      actor,
    ),
  ).toEqual(withoutRefundNeeds(original));
  await expect(
    takeBillPayment(deps, { ...venue.cfg, origin: deviceOrigin(venue.deviceId) }, id, request, {
      ...actor,
      sessionId: randomUUID(),
    }),
  ).rejects.toMatchObject({ code: "session.required" });
  expect(snapshot()).toEqual(before);
});

it.each(["save", "line", "move-dishes", "merge", "adjustment"] as const)(
  "the actual closed till route refuses %s and changes no economic rows",
  async (operation) => {
    const { id: heldId, line } = await held();
    let id = heldId;
    let merge = {};
    if (operation === "merge") {
      const { tabId, partyId } = await tableBill();
      const from = await withTransaction(venue.db, (tx) =>
        splitPartyBill(tx, venue.cfg, tabId, [{ lineNo: 1, quantity: "1" }]),
      );
      id = tabId;
      merge = {
        fromBillId: from.billId,
        partyId,
        expectedPartyRevision: partyRevision(partyId),
        expectedEdits: await withTransaction(venue.db, async (tx) =>
          [await readBillEditState(tx, tabId), await readBillEditState(tx, from.billId)].sort(
            (a, b) => a.billId.localeCompare(b.billId),
          ),
        ),
      };
    }
    const admission = closed("invalid");
    const app = new Hono();
    mountTillApi(
      app,
      {
        ...fiscal(admission),
        cfg: venue.cfg,
        secureCookies: false,
        venueLocale: "en-GB",
        pool: venue.pool,
      },
      quiet,
    );
    const expectedEdit = await withTransaction(venue.db, (tx) => readBillEditState(tx, id));
    const body =
      operation === "save"
        ? {
            revision: 0,
            expectedEdit,
            lines: [{ menuItemId: offer, quantity: "1" }],
            dining: "eat_in",
          }
        : operation === "line"
          ? { revision: 0, expectedEdit, quantity: "1", portionLineNos: [] }
          : operation === "move-dishes"
            ? { expectedEdits: [expectedEdit], lineIds: [line.id], toBillId: null }
            : operation === "merge"
              ? merge
              : {
                  expectedEdit,
                  expectedRevision: 0,
                  submissionId: randomUUID(),
                  lineId: null,
                  action: "discount_percent",
                  reasonId: randomUUID(),
                  percentBp: 5000,
                };
    const method = operation === "save" || operation === "line" ? "PUT" : "POST";
    const path =
      operation === "save"
        ? `/api/working-orders/${id}`
        : operation === "line"
          ? `/api/working-orders/${id}/lines/1`
          : operation === "move-dishes" || operation === "merge"
            ? `/api/bills/${id}/${operation}`
            : `/api/working-orders/${id}/adjustments`;
    const before = snapshot();
    const response = await app.request(path, {
      method,
      headers: { cookie: venue.cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "venue.time_zone_not_ready", params: { reason: "invalid" } },
    });
    expect(snapshot()).toEqual(before);
  },
);

it.each(["move-dishes", "merge"] as const)(
  "the %s route refuses before admission ahead of a zone the till may not serve",
  async (operation) => {
    const { partyId, tabId } = await tableBill();
    const fromBillId =
      operation === "merge"
        ? (
            await withTransaction(venue.db, (tx) =>
              splitPartyBill(tx, venue.cfg, tabId, [{ lineNo: 1, quantity: "1" }]),
            )
          ).billId
        : null;
    const cashTill = /=([0-9a-f-]{36})\./.exec(venue.cookieNoCard)![1]!;
    const [{ profileId }] = venue.db.all<{ profileId: string }>(
      sql`select device_profile_id as profileId from devices where id = ${cashTill}`,
    );
    const [previous] = await withTransaction(venue.db, (tx) =>
      readProfileServiceScopes(tx, [profileId]),
    );
    try {
      await withTransaction(venue.db, async (tx) => {
        const [policy] = await tx
          .select({ departmentId: floorZones.departmentId })
          .from(floorZones)
          .where(eq(floorZones.id, venue.zoneId));
        const other = await createServiceZone(tx, {
          name: `Other ${randomUUID()}`,
          departmentId: policy!.departmentId,
        });
        await setProfileServiceAccess(tx, profileId, {
          departmentId: policy!.departmentId,
          allowedZoneIds: [other.id],
          startingZoneId: other.id,
        });
      });
      const answer = async (admission: TradingAdmission) => {
        const app = new Hono();
        mountTillApi(
          app,
          {
            ...fiscal(admission),
            cfg: venue.cfg,
            secureCookies: false,
            venueLocale: "en-GB",
            pool: venue.pool,
          },
          quiet,
        );
        const expectedEdits = await withTransaction(venue.db, async (tx) => {
          const edits = [];
          for (const billId of [tabId, ...(fromBillId === null ? [] : [fromBillId])].sort())
            edits.push(await readBillEditState(tx, billId));
          return edits;
        });
        const lines = await venue.db
          .select({ id: workingOrderLines.id })
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, tabId));
        const party = { partyId, expectedPartyRevision: partyRevision(partyId) };
        const response = await app.request(`/api/bills/${tabId}/${operation}`, {
          method: "POST",
          headers: { cookie: venue.cookieNoCard, "content-type": "application/json" },
          body: JSON.stringify(
            fromBillId === null
              ? { expectedEdits, ...party, lineIds: [lines[0]!.id], toBillId: null }
              : { expectedEdits, ...party, fromBillId },
          ),
        });
        return { status: response.status, body: await response.json() };
      };
      const before = snapshot();
      expect((await answer(ready)).body).toMatchObject({
        error: { code: "service_zone.not_allowed" },
      });
      expect(await answer(closed("invalid"))).toEqual({
        status: 409,
        body: { error: { code: "venue.time_zone_not_ready", params: { reason: "invalid" } } },
      });
      expect(snapshot()).toEqual(before);
    } finally {
      await withTransaction(venue.db, (tx) =>
        setProfileServiceAccess(tx, profileId, {
          departmentId: previous!.departmentId,
          allowedZoneIds: previous!.allowedZoneIds,
          startingZoneId: previous!.startingZoneId,
        }),
      );
    }
  },
);

it.each([
  "save",
  "cancel",
  "line",
  "move-dishes",
  "adjustment",
  "auto-issue",
  "departure",
  "credit",
] as const)("%s dates one new fiscal record in the venue zone at night", async (operation) => {
  const { id: originalId, line, lines } = await held(operation === "move-dishes" ? "two" : "one");
  let id = originalId;
  const reading = venue.clock.now();
  const clock = {
    ...venue.clock,
    now: () => ({ ...reading, instant: new Date("2026-10-14T23:30:00Z"), offsetMinutes: 0 }),
  };
  const deps = { ...fiscal(ready), clock };
  let partyId = "";
  if (operation === "departure") {
    const party = await tableBill();
    id = party.tabId;
    partyId = party.partyId;
  } else if (operation === "credit") await issued(id);
  // The save lowers the count, which the whole-order save refuses for a dish the kitchen has.
  else
    await received(
      id,
      operation === "auto-issue" || operation === "line" ? 2420 : 1210,
      operation !== "save",
    );
  const actor = await operator();
  const before = venue.db.all(sql`select * from verifactu_records order by rowid`);
  const authority = { admission: ready, operatorId: venue.adminId, expectedEdit: null };
  if (operation === "save") {
    await updateHeldOrder(
      deps,
      venue.cfg,
      id,
      {
        ...authority,
        revision: 0,
        lines: [{ workingOrderLineId: line.id, menuItemId: offer, quantity: "1" }],
      },
      { fiscal: deps, saleCfg: venue.cfg },
    );
    expect(venue.db.all(sql`select * from verifactu_records order by rowid`)).toEqual(before);
    const app = new Hono();
    mountTillApi(
      app,
      { ...deps, cfg: venue.cfg, secureCookies: false, venueLocale: "en-GB", pool: venue.pool },
      quiet,
    );
    const pressed = await pressClose({ db: venue.db, app }, venue.cookie, id);
    expect(pressed.status, JSON.stringify(pressed.json)).toBe(200);
  } else if (operation === "cancel") {
    await withTransaction(venue.db, async (tx) => {
      const { target, lineId, body } = await observedCancelItem(tx, id, line.lineNo, "1");
      await cancelItem(
        tx,
        venue.cfg,
        target,
        lineId,
        { ...body, admission: ready },
        venue.adminId,
        undefined,
        {
          fallbackLocale: venue.cfg.locale,
          completeAdjustment: (billId) =>
            issueIfFullyPaid(tx, deps, venue.cfg, billId, venue.adminId),
        },
      );
    });
  } else
    await withTransaction(venue.db, async (tx) => {
      if (operation === "departure") {
        await recordUnpaidDeparture(
          tx,
          deps,
          venue.cfg,
          partyId,
          {
            billId: id,
            expectedPartyRevision: 0,
            expectedEdits: [await readBillEditState(tx, id)],
            reason: "Guest left",
          },
          actor,
        );
        return;
      }
      if (operation === "credit") {
        await creditWholeInvoice(
          tx,
          deps,
          venue.cfg,
          (await readOrderInvoice(tx, id))!,
          {
            sessionId: actor.sessionId,
          },
          { reason: "article_80", personId: actor.personId },
        );
        return;
      }
      if (operation === "line")
        await updateOrderLine(
          tx,
          venue.cfg,
          id,
          1,
          { portionLineNos: [], note: "No salt" },
          0,
          authority,
        );
      if (operation === "move-dishes")
        await moveDishes(tx, venue.cfg, id, null, [lines[1]!.id], {
          ...authority,
          expectedEdits: [await readBillEditState(tx, id)],
        });
      if (operation === "adjustment")
        await applyAdjustment(
          tx,
          venue.cfg,
          {
            ...authority,
            submissionId: randomUUID(),
            orderId: id,
            expectedRevision: 0,
            lineId: line.id,
            reasonId: venue.db.all<{ id: string }>(
              sql`select id from adjustment_reasons where kind = 'void' limit 1`,
            )[0]!.id,
            action: "cancel",
            quantity: "1",
            note: null,
          },
          "en-GB",
        );
      await issueIfFullyPaid(tx, deps, venue.cfg, id, actor.personId);
    });
  const after = venue.db.all<{ fecha_expedicion_factura: string }>(
    sql`select * from verifactu_records order by rowid`,
  );
  expect(after.slice(0, before.length)).toEqual(before);
  expect(after).toHaveLength(before.length + 1);
  expect(after.at(-1)!.fecha_expedicion_factura).toBe("2026-10-15");
  const [sale] = venue.db.all(
    sql`select issued_at, issued_offset_minutes from sales where id = (select sale_id from verifactu_records order by rowid desc limit 1)`,
  );
  expect(sale).toEqual({ issued_at: "2026-10-14T23:30:00.000Z", issued_offset_minutes: 120 });
});

it("refuses draft-save admission before attempting its first insert", async () => {
  const party = await tableBill();
  const app = new Hono();
  mountTillApi(
    app,
    {
      ...fiscal(closed("invalid")),
      cfg: venue.cfg,
      secureCookies: false,
      venueLocale: "en-GB",
      pool: venue.pool,
    },
    quiet,
  );
  const expectedEdit = await withTransaction(venue.db, (tx) => readBillEditState(tx, party.tabId));
  venue.db.run(
    sql`create trigger zone_admission_write_witness before insert on order_drafts begin select raise(abort, 'admission-write-witness'); end`,
  );
  try {
    const custom = await app.request(`/api/parties/${party.partyId}/drafts/custom-item`, {
      method: "POST",
      headers: { cookie: venue.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        billId: party.tabId,
        submissionId: randomUUID(),
        expectedEdit,
        customItemApproval: { override: { personId: venue.adminId, pin: "1234" } },
        custom: { name: "Flowers", unitPriceGross: "5.00", takeawayRateBp: null },
      }),
    });
    expect({ status: custom.status, body: await custom.json() }).toEqual({
      status: 409,
      body: { error: { code: "venue.time_zone_not_ready", params: { reason: "invalid" } } },
    });
    const response = await app.request(`/api/parties/${party.partyId}/drafts`, {
      method: "PUT",
      headers: { cookie: venue.cookie, "content-type": "application/json" },
      body: JSON.stringify({
        billId: party.tabId,
        draftId: null,
        revision: 0,
        expectedEdit,
        lines: [{ menuItemId: tableOffer, quantity: "1" }],
      }),
    });
    expect({ status: response.status, body: await response.json() }).toEqual({
      status: 409,
      body: { error: { code: "venue.time_zone_not_ready", params: { reason: "invalid" } } },
    });
  } finally {
    venue.db.run(sql`drop trigger zone_admission_write_witness`);
  }
});
