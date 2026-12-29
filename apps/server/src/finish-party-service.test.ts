import { pressClose } from "./testing/exactly-paid-fixture.js";
import * as closing from "./bill-reopen-close.js";
import { readBillBalance } from "./bill-balance.js";
import { openTillSession } from "./testing/session-device.js";
import { letTheTillPrintReceipts, takeTheTillsPrinter } from "./testing/receipt-printing-till.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import { billRefundFields, paySavedBillInCash } from "./testing/bill-payment-fixture.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  refunds,
  billPayments,
  billReopenings,
  invoiceDeliveries,
  lineServiceCancellations,
  parties,
  partyTables,
  personRoles,
  roles,
  printJobs,
  serviceCommands,
  sales,
  saleLines,
  tenders,
  ticketItems,
  orderGroups,
  workingOrderLines,
  workingOrders,
  withTransaction,
} from "@waitron/db";
import { adjustments } from "@waitron/adjustments";
import { IssuanceRefusal } from "@waitron/core";
import { AppError } from "@waitron/shared";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { readBillEditState } from "./bill-editing.js";
import { finishPartyService, readPartyFinishReadiness } from "./finish-party-service.js";
import { saveDraft } from "./order-drafts.js";
import { finishTable } from "./party-close.js";
import { closedBillMoney } from "./closed-bill-money.js";
import { fiscalRecordCount, refundAsManager, send } from "./testing/bill-venue.js";
import { discountRowsHeldOn } from "./testing/bill-discounts.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { readOrderRevision } from "./working-order-context.js";
import { listStationQueue } from "./working-order-station-queue.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { markServed } from "./working-order-serving.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { fireGroup } from "./order-group-release.js";
import { createStation } from "./kitchen.js";
import { setMadeHere } from "./testing/made-here-fixture.js";
import { routeProductTo } from "./testing/zone-offers.js";
import { printedLines } from "./testing/decode-ticket.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import { combineParties } from "./testing/table-action-fixture.js";
import {
  watchDerivationsAndLock,
  watchedDerivationCount,
  watchedOrder,
} from "./testing/watched-scrypt.js";

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);
afterEach(async () => {
  await watchedOrder();
  vi.restoreAllMocks();
});
import {
  billWith,
  inTx,
  placeGrouped,
  provisionAdjustmentVenue,
  REASONS,
  rowsOf,
  takeawayRates,
  type AdjustmentVenue,
  PINS,
} from "./testing/adjustment-venue.js";
import { applyAdjustment } from "./adjustments-apply.js";

import { ask, giveBackBody } from "./testing/full-invoice-give-back.js";

let venue: AdjustmentVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
  },
});

async function fixture(
  paid = true,
  release: "hold" | "fire" = "hold",
  extras = false,
  byLitre = false,
  shape: "grouped" | "portions" = "grouped",
  on: AdjustmentVenue = venue,
) {
  const p = await billWith(
    on,
    [
      extras ? { name: "Pizza", quantity: "2", olives: 2 } : { name: "Burger", quantity: "2" },
      { name: "Water" },
    ],
    { release, ...(shape === "grouped" ? { shape } : {}) },
  );
  if (byLitre)
    await venue.db
      .update(workingOrderLines)
      .set({ soldInEach: false, countAsPortions: false, unitName: { en: "l" } })
      .where(eq(workingOrderLines.id, (await rowsOf(venue, p.billId))[1]!.id));
  if (paid)
    await paySavedBillInCash(
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      {
        personId: venue.staffId,
        sessionId: await openTillSession(venue.db, {
          deviceId: venue.cfg.origin.deviceId,
          personId: venue.staffId,
        }),
      },
      p.billId,
      "26.00",
    );
  const [party] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
  return {
    ...p,
    lines: await rowsOf(venue, p.billId),
    body: {
      expectedPartyRevision: party!.revision,
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, p.billId))],
      submissionId: randomUUID(),
    },
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

async function post(
  p: Fixture,
  body: unknown = p.body,
  cookie = venue.cookie.staff,
  headers: Record<string, string> = {},
) {
  const response = await venue.app.request(`/api/parties/${p.partyId}/finish`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, ...headers },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function snapshot(p: Fixture) {
  return {
    party: await venue.db.select().from(parties).where(eq(parties.id, p.partyId)),
    tables: await venue.db.select().from(partyTables).where(eq(partyTables.partyId, p.partyId)),
    bill: await venue.db.select().from(workingOrders).where(eq(workingOrders.id, p.billId)),
    tickets: await ticketItemsWithBill(venue.db).where(
      eq(workingOrderLines.workingOrderId, p.billId),
    ),
    lines: await venue.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, p.billId)),
    cancellations: await venue.db
      .select()
      .from(lineServiceCancellations)
      .orderBy(lineServiceCancellations.lineId),
    adjustments: await venue.db.select().from(adjustments).orderBy(adjustments.id),
    commands: await venue.db.select().from(serviceCommands).orderBy(serviceCommands.id),
    jobs: await venue.db.select().from(printJobs).orderBy(printJobs.id),
    sales: await venue.db.select().from(sales).orderBy(sales.id),
    saleLines: await venue.db.select().from(saleLines).orderBy(saleLines.id),
    tenders: await venue.db.select().from(tenders).orderBy(tenders.id),
  };
}

async function refundExcessAndClose(p: Fixture, overpaid: string) {
  const [payment] = await venue.db
    .select()
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, p.billId))
    .orderBy(sql`rowid`)
    .limit(1);
  const paid = await refundAsManager(
    { app: venue.app, cookie: venue.cookie.manager, adminId: venue.managerId },
    p.billId,
    payment!.id,
    overpaid,
    { overpaid: true, withoutPin: true },
  );
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  expect((await snapshot(p)).bill[0]?.status).toBe("open");
  expect(await pressClose(venue, venue.cookie.manager, p.billId)).toMatchObject({ status: 200 });
}

async function expectExcess(p: Fixture, overpaid: string) {
  expect(await inTx(venue, (tx) => readBillBalance(tx, p.billId, { now: null }))).toMatchObject({
    status: "open",
    overpaid,
  });
}

async function confirm(p: Fixture) {
  const [bill] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, p.billId));
  const cancellations = [];
  for (const line of p.lines.filter((line) => line.parentLineId === null))
    cancellations.push({
      lineId: line.id,
      quantity: line.quantity,
      expectedBillRevision: bill!.revision,
      expectedContext: await readCancellationContext(venue.db, p.partyId, line.id),
      reasonId: venue.reasonId.houseVoid,
    });
  return { ...p.body, cancellations };
}

describe("finishing paid food service", () => {
  it("refuses to silently close a paid table with held dishes and returns every dish", async () => {
    const p = await fixture(true, "hold", false, true);
    const before = await snapshot(p);
    const answer = await post(p);
    expect(answer.status).toBe(409);
    expect(answer.body).toMatchObject({
      error: {
        code: "party.unserved_dishes",
        params: {
          partyId: p.partyId,
          dishes: [
            { billId: p.billId, lineId: p.lines[0]!.id, name: "Burger", quantity: "2.000" },
            {
              billId: p.billId,
              lineId: p.lines[1]!.id,
              name: "Water",
              quantity: "1.000",
              unitName: { en: "l" },
            },
          ],
        },
      },
    });
    expect(await snapshot(p)).toEqual(before);
  });

  it("cancels every confirmed dish and closes once, retaining the filed money on replay", async () => {
    const p = await fixture();
    const body = await confirm(p);
    const before = await snapshot(p);
    expect(await post(p, body)).toEqual({ status: 200, body: { state: "closed" } });
    const after = await snapshot(p);
    expect(after.party[0]?.state).toBe("closed");
    expect(after.tables.every((row) => row.leftAt !== null)).toBe(true);
    expect(after.tickets).toEqual([]);
    expect(after.cancellations.find((row) => row.lineId === p.lines[0]!.id)).toMatchObject({
      quantity: 2000,
      wasStarted: false,
    });
    expect(after.cancellations.find((row) => row.lineId === p.lines[1]!.id)).toMatchObject({
      quantity: 1000,
      wasStarted: false,
    });
    expect(after.adjustments.filter((row) => row.workingOrderId === p.billId)).toHaveLength(2);
    expect(after.adjustments.find((row) => row.lineId === p.lines[0]!.id)).toMatchObject({
      action: "cancel",
      beforeAmount: 2400,
      afterAmount: 2400,
      reduction: 0,
      nominalValue: 2400,
      requestedBy: venue.staffId,
      approvedBy: null,
    });
    expect(after.sales).toEqual(before.sales);
    expect(after.saleLines).toEqual(before.saleLines);
    expect(after.tenders).toEqual(before.tenders);
    expect(await post(p, body)).toEqual({ status: 200, body: { state: "closed" } });
    expect(await snapshot(p)).toEqual(after);
  });

  it("records a cancelled dish's reason in the browser's language for an operator with none, else the venue's", async () => {
    expect(venue.venueLocale).toBe("es-ES");
    const english = { "accept-language": "en-GB,en;q=0.9" };
    const noHeader: Record<string, string> = {};
    for (const [headers, expected] of [
      [english, REASONS.houseVoid.names.en],
      [noHeader, REASONS.houseVoid.names.es],
    ] as const) {
      const p = await fixture();
      const answer = await post(p, await confirm(p), venue.cookie.staff, headers);
      expect(answer.status).toBe(200);
      const recorded = await venue.db
        .select({ reasonName: adjustments.reasonName })
        .from(adjustments)
        .where(eq(adjustments.workingOrderId, p.billId));
      expect(recorded.map((row) => row.reasonName)).toEqual([expected, expected]);
    }
  });

  it.each(["missing", "duplicate", "extra", "quantity"])(
    "refuses a %s dish confirmation without cancelling anything",
    async (fault) => {
      const p = await fixture();
      const body = await confirm(p);
      if (fault === "missing") body.cancellations.pop();
      if (fault === "duplicate") body.cancellations[1] = body.cancellations[0]!;
      if (fault === "extra")
        body.cancellations.push({ ...body.cancellations[0]!, lineId: randomUUID() });
      if (fault === "quantity") body.cancellations[0]!.quantity = "1.000";
      const before = await snapshot(p);
      const answer = await post(p, body);
      expect(answer.status).toBe(409);
      expect(answer.body).toMatchObject({ error: { code: "party.unserved_dishes" } });
      expect(await snapshot(p)).toEqual(before);
    },
  );

  it("rolls back earlier dish cancellations if a later reason is refused", async () => {
    const p = await fixture();
    const body = await confirm(p);
    body.cancellations[1]!.reasonId = randomUUID();
    const before = await snapshot(p);
    const answer = await post(p, body);
    expect(answer.status).toBe(400);
    expect(answer.body).toMatchObject({ error: { code: "adjustment_reason.not_found" } });
    expect(await snapshot(p)).toEqual(before);
  });

  it("refuses a dish cancellation with no reason without cancelling anything", async () => {
    const p = await fixture();
    const body = await confirm(p);
    delete (body.cancellations[1] as { reasonId?: string }).reasonId;
    const before = await snapshot(p);
    const answer = await post(p, body);
    expect(answer.status).toBe(400);
    expect(answer.body).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "reasonId" } },
    });
    expect(await snapshot(p)).toEqual(before);
  });

  it("refuses a dish cancellation with no reason when called directly, writing nothing", async () => {
    const p = await fixture();
    const body = await confirm(p);
    delete (body.cancellations[1] as { reasonId?: string }).reasonId;
    const before = await snapshot(p);
    await expect(
      inTx(venue, (tx) =>
        finishPartyService(tx, venue.cfg, {
          ...body,
          partyId: p.partyId,
          operatorId: venue.staffId,
          admission: testTradingAdmission(),
        }),
      ),
    ).rejects.toMatchObject({ code: "management.request_invalid", params: { field: "reasonId" } });
    expect(await snapshot(p)).toEqual(before);
  });

  it("keeps the outstanding bill refusal ahead of the food confirmation", async () => {
    const p = await fixture(false);
    const before = await snapshot(p);
    expect(await post(p, await confirm(p))).toMatchObject({
      status: 409,
      body: { error: { code: "party.bill_outstanding" } },
    });
    expect(await snapshot(p)).toEqual(before);
  });

  it("keeps the outstanding bill refusal ahead of a dish cancellation's missing reason", async () => {
    const p = await fixture(false);
    const body = await confirm(p);
    delete (body.cancellations[1] as { reasonId?: string }).reasonId;
    const before = await snapshot(p);
    expect(await post(p, body)).toMatchObject({
      status: 409,
      body: { error: { code: "party.bill_outstanding" } },
    });
    expect(await snapshot(p)).toEqual(before);
  });

  it("lists only the unserved remainder and retains served food when finishing", async () => {
    const p = await fixture(true, "fire");
    await inTx(venue, (tx) =>
      markServed(
        tx,
        venue.cfg,
        p.partyId,
        [
          { lineId: p.lines[0]!.id, quantity: "1" },
          { lineId: p.lines[1]!.id, quantity: "1" },
        ],
        {
          expectedPartyRevision: p.body.expectedPartyRevision,
          operatorId: venue.staffId,
          submissionId: randomUUID(),
        },
      ),
    );
    const [party] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
    p.body.expectedPartyRevision = party!.revision;
    const answer = await post(p);
    expect(answer.body).toMatchObject({
      error: {
        code: "party.unserved_dishes",
        params: { dishes: [{ lineId: p.lines[0]!.id, quantity: "1.000" }] },
      },
    });
    expect(answer.body.error.params.dishes).toHaveLength(1);
    const body = await confirm(p);
    body.cancellations = [body.cancellations[0]!];
    body.cancellations[0]!.quantity = "1.000";
    expect(await post(p, body)).toMatchObject({ status: 200 });
    const after = await snapshot(p);
    expect(after.lines.map((row) => row.servedQuantity)).toEqual([1000, 1000]);
    expect(after.cancellations.find((row) => row.lineId === p.lines[0]!.id)?.quantity).toBe(1000);
  });

  it("re-prompts when the kitchen changed after confirmation, before any cancellation", async () => {
    const p = await fixture(true, "fire");
    const body = await confirm(p);
    const [ticket] = await venue.db
      .select()
      .from(ticketItems)
      .where(eq(ticketItems.workingOrderLineId, p.lines[1]!.id));
    await inTx(venue, (tx) => advanceTicketItem(tx, ticket!.id, "preparing"));
    const before = await snapshot(p);
    expect(await post(p, body)).toMatchObject({
      status: 409,
      body: { error: { code: "party.unserved_dishes" } },
    });
    expect(await snapshot(p)).toEqual(before);
  });

  it("requires the preparation answer for fired food that the kitchen has not started", async () => {
    const p = await fixture(true, "fire");
    const before = await snapshot(p);
    expect(await post(p, await confirm(p))).toMatchObject({
      status: 400,
      body: {
        error: { code: "management.request_invalid", params: { field: "preparationStarted" } },
      },
    });
    expect(await snapshot(p)).toEqual(before);
  });

  it.each([false, true])(
    "records the explicit preparation answer %s when finishing fired food",
    async (preparationStarted) => {
      const p = await fixture(true, "fire");
      const body = await confirm(p);
      expect(
        await post(p, {
          ...body,
          cancellations: body.cancellations.map((item) => ({ ...item, preparationStarted })),
        }),
      ).toMatchObject({ status: 200 });
      const after = await snapshot(p);
      expect(after.cancellations.find((row) => row.lineId === p.lines[0]!.id)?.wasStarted).toBe(
        preparationStarted,
      );
    },
  );

  it.each<[string, (printerId: string) => unknown]>([
    [
      "the till may not print receipts",
      () =>
        venue.db.run(sql`update device_profiles set capabilities = (select json_group_array(value)
          from json_each(capabilities) where value <> 'print-receipt')
          where id = (select device_profile_id from devices where id = ${venue.deviceId})`),
    ],
    ["the till has no receipt printer", () => takeTheTillsPrinter(venue)],
    [
      "the till's receipt printer is switched off",
      (printerId) => venue.db.run(sql`update printers set active = 0 where id = ${printerId}`),
    ],
  ])(
    "takes off the dishes ticked Refund and lists the corrected receipt under Alerts when %s",
    async (_when, stopPrinting) => {
      const printer = await letTheTillPrintReceipts(venue);
      const p = await fixture(true, "hold", false, false, "portions");
      await stopPrinting(printer.id);
      const confirmed = await confirm(p);
      const body = {
        ...confirmed,
        cancellations: confirmed.cancellations.map((item) => ({ ...item, removeCharge: true })),
      };
      const before = await snapshot(p);
      const records = fiscalRecordCount(venue);
      const [receipt] = before.sales.filter((sale) => sale.workingOrderId === p.billId);

      const answer = await post(p, body);

      expect(answer).toEqual({ status: 200, body: { state: "open", changedBillIds: [p.billId] } });
      expect(fiscalRecordCount(venue)).toBe(records);
      expect((await snapshot(p)).tenders).toEqual(before.tenders);
      await refundExcessAndClose(p, "26.00");
      const after = await snapshot(p);
      const filed = after.sales.filter((sale) => !before.sales.some((old) => old.id === sale.id));
      expect(filed).toEqual([expect.objectContaining({ correctsSaleId: receipt!.id })]);
      expect(fiscalRecordCount(venue)).toBe(records + 1);
      expect(await alertsOf(venue, filed[0]!.id)).toEqual(["failed"]);
      const receipts = (jobs: typeof after.jobs) =>
        jobs.filter((job) => job.saleId !== null || job.printerId === printer.id);
      expect(receipts(after.jobs)).toEqual(receipts(before.jobs));
      expect(after.party[0]?.state).toBe("open");
      const deliveries = await venue.db.select().from(invoiceDeliveries);
      expect(deliveries.filter((row) => row.saleId === filed[0]!.id)).toHaveLength(1);

      expect(await post(p, body)).toEqual(answer);
      expect(await snapshot(p)).toEqual(after);
      expect(fiscalRecordCount(venue)).toBe(records + 1);
      expect(await venue.db.select().from(invoiceDeliveries)).toEqual(deliveries);
    },
  );

  it("leaves the payments and receipt unchanged until settlement", async () => {
    await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
    const p = await fixture(true, "hold", false, false, "portions");
    const body = await confirm(p);
    const before = await snapshot(p);
    expect(
      await post(p, {
        ...body,
        approver: { personId: venue.managerId, pin: PINS.manager },
        cancellations: body.cancellations.map((item) => ({ ...item, removeCharge: true })),
      }),
    ).toMatchObject({ status: 200 });
    const after = await snapshot(p);
    expect(after.tenders).toEqual(before.tenders);
    expect(after.sales.filter((sale) => before.sales.some((old) => old.id === sale.id))).toEqual(
      before.sales,
    );
    expect(after.sales).toEqual(before.sales);
    expect(
      after.saleLines.filter((line) => before.saleLines.some((old) => old.id === line.id)),
    ).toEqual(before.saleLines);
    expect(JSON.stringify(after.commands)).not.toContain(`"${PINS.manager}"`);
  });

  it("takes all three portions off without refunding the payment or recording the unused PIN holder", async () => {
    await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
    const p = await fixture(true, "hold", false, false, "portions");
    const before = await venue.db.select().from(refunds).orderBy(refunds.id);
    const body = await confirm(p);
    const answer = await post(
      p,
      {
        ...body,
        approver: { personId: venue.staffId, pin: "9999" },
        cancellations: body.cancellations.map((item) => ({ ...item, removeCharge: true })),
      },
      venue.cookie.manager,
    );
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    const rows = (await snapshot(p)).adjustments.filter((row) => row.workingOrderId === p.billId);
    expect(rows).toHaveLength(3);
    for (const row of rows)
      expect(row).toMatchObject({ action: "cancel", chargeKept: false, approvedBy: null });
    expect(await venue.db.select().from(refunds).orderBy(refunds.id)).toEqual(before);
  });

  it("names the reopened bill's overpaid amount and keeps the charge of a dish not ticked", async () => {
    await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
    const p = await fixture();
    const confirmed = await confirm(p);
    const body = {
      ...confirmed,
      approver: { personId: venue.managerId, pin: PINS.manager },
      cancellations: confirmed.cancellations.map((item, index) =>
        index === 0 ? { ...item, removeCharge: true } : item,
      ),
    };
    const answer = await post(p, body);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    const after = await snapshot(p);
    const rows = after.adjustments.filter((row) => row.workingOrderId === p.billId);
    const water = rows.find((row) => row.lineId === p.lines[1]!.id)!;
    expect(answer.body).toEqual({
      state: "open",
      changedBillIds: [p.billId],
    });
    await expectExcess(p, "24.00");
    expect(after.lines.map((line) => line.id)).toEqual([p.lines[1]!.id]);
    expect(rows.filter((row) => row.lineId === p.lines[0]!.id)).toEqual([
      expect.objectContaining({
        action: "cancel",
        reasonId: venue.reasonId.houseVoid,
        chargeKept: false,
        preparationStarted: false,
        approvedBy: null,
        reduction: 2400,
      }),
    ]);
    expect(water).toMatchObject({ chargeKept: true, reduction: 0, approvedBy: null });
    expect(await post(p, body)).toEqual(answer);
  });

  async function joinedCancellations(p: Fixture, other: Fixture) {
    await inTx(venue, (tx) =>
      combineParties(tx, venue.cfg, {
        from: other.partyId,
        into: p.partyId,
        tables: "join",
        operatorId: venue.staffId,
      }),
    );
    const [party] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
    p.body.expectedPartyRevision = party!.revision;
    p.body.expectedEdits.push(await inTx(venue, (tx) => readBillEditState(tx, other.billId)));
    p.body.expectedEdits.sort((a, b) => a.billId.localeCompare(b.billId));
    const one = await confirm(p);
    const two = await confirm({ ...other, partyId: p.partyId });
    return { ...one, cancellations: [...one.cancellations, ...two.cancellations] };
  }

  it("records the manager who approves taking a charge off today's bill for a waiter without Take payments", async () => {
    await letTheTillPrintReceipts(venue);
    const p = await fixture(true, "hold", false, false, "portions");
    const body = await confirm(p);
    const request = {
      ...body,
      cancellations: body.cancellations.map((item) => ({ ...item, removeCharge: true })),
    };
    const held = await venue.db
      .delete(personRoles)
      .where(eq(personRoles.personId, venue.staffId))
      .returning();
    try {
      expect(await post(p, request)).toMatchObject({
        status: 403,
        body: {
          error: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
        },
      });
      const answer = await post(p, {
        ...request,
        approver: { personId: venue.managerId, pin: PINS.manager },
      });
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      const rows = await venue.db
        .select()
        .from(billReopenings)
        .where(eq(billReopenings.workingOrderId, p.billId));
      expect(rows).toMatchObject([{ reopenedBy: venue.staffId, authorizedBy: venue.managerId }]);
      const removed = (await snapshot(p)).adjustments.filter(
        (row) => row.workingOrderId === p.billId,
      );
      expect(removed.map((row) => row.approvedBy)).toEqual(
        request.cancellations.map(() => venue.managerId),
      );
    } finally {
      await venue.db.insert(personRoles).values(held);
    }
  });

  it("requires correction approval only on yesterday's bill when finishing both days", async () => {
    await letTheTillPrintReceipts(venue);
    const yesterday = await fixture(true, "hold", false, false, "portions");
    const later = await clockDayAfter(venue, yesterday.billId);
    vi.spyOn(venue.clock, "now").mockImplementation(() => later.now());
    const today = await fixture(true, "hold", false, false, "portions");
    const joined = await joinedCancellations(today, yesterday);
    const body = {
      ...joined,
      cancellations: joined.cancellations.map((item) => ({ ...item, removeCharge: true })),
    };
    expect(await post(today, body)).toMatchObject({
      status: 403,
      body: { error: { code: "authorization.not_permitted" } },
    });
    const answer = await post(today, {
      ...body,
      approver: { personId: venue.managerId, pin: PINS.manager },
    });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    const rows = await venue.db.select().from(billReopenings);
    expect(rows.find((row) => row.workingOrderId === yesterday.billId)?.authorizedBy).toBe(
      venue.managerId,
    );
    expect(rows.find((row) => row.workingOrderId === today.billId)?.authorizedBy).toBeNull();
    for (const [bill, author] of [
      [yesterday, venue.managerId],
      [today, venue.staffId],
    ] as const) {
      const [original] = await venue.db
        .select()
        .from(sales)
        .where(eq(sales.workingOrderId, bill.billId));
      await refundExcessAndClose(bill, "26.00");
      const filed = await venue.db
        .select()
        .from(sales)
        .where(eq(sales.correctsSaleId, original!.id));
      expect(filed).toMatchObject([{ authorizedBy: author, total: -2600 }]);
    }
  });

  it("keeps joined tables seated after the last emptied bill settles", async () => {
    await letTheTillPrintReceipts(venue);
    const p = await fixture();
    const other = await fixture();
    const joined = await joinedCancellations(p, other);
    expect(
      await post(p, {
        ...joined,
        cancellations: joined.cancellations.map((item) => ({ ...item, removeCharge: true })),
      }),
    ).toMatchObject({ status: 200, body: { state: "open" } });
    await refundExcessAndClose(p, "26.00");
    expect((await snapshot(p)).party[0]?.state).toBe("open");
    const kept = await send(
      venue.app,
      venue.cookie.manager,
      "POST",
      `/api/working-orders/${other.billId}/overpaid/keep-as-tip`,
      { submissionId: randomUUID(), overpaid: "26.00" },
    );
    expect(kept.status, JSON.stringify(kept.json)).toBe(200);
    expect((await snapshot(other)).bill[0]?.status).toBe("open");
    expect(await pressClose(venue, venue.cookie.manager, other.billId)).toMatchObject({
      status: 200,
    });
    expect((await snapshot(other)).bill[0]?.status).toBe("settled");
    expect((await snapshot(p)).party[0]?.state).toBe("open");
  });

  it("cancels paid dishes from every merged party bill without reassigning filed money", async () => {
    const p = await fixture();
    const other = await fixture();
    const body = await joinedCancellations(p, other);
    const before = await snapshot(p);
    const answer = await post(p, body);
    expect(answer, JSON.stringify(answer)).toMatchObject({
      status: 200,
      body: { state: "closed" },
    });
    const after = await snapshot(p);
    for (const line of [...p.lines, ...other.lines])
      expect(after.cancellations.some((row) => row.lineId === line.id)).toBe(true);
    expect(after.sales).toEqual(before.sales);
    expect(after.saleLines).toEqual(before.saleLines);
  });

  it("compares a dish's extras and replayed dish list by values regardless of order", async () => {
    const p = await fixture(true, "hold", true);
    const body = await confirm(p);
    body.cancellations[0]!.expectedContext.components.reverse();
    expect(await post(p, body)).toMatchObject({ status: 200 });
    const after = await snapshot(p);
    expect(after.tickets).toEqual([]);
    body.cancellations.reverse();
    body.cancellations[1]!.expectedContext.components.reverse();
    expect(await post(p, body)).toEqual({ status: 200, body: { state: "closed" } });
    expect(await snapshot(p)).toEqual(after);
  });

  it("finishes without confirmation once every paid dish has been served", async () => {
    const p = await fixture(true, "fire");
    const served = await inTx(venue, (tx) =>
      markServed(
        tx,
        venue.cfg,
        p.partyId,
        [
          { lineId: p.lines[0]!.id, quantity: "2" },
          { lineId: p.lines[1]!.id, quantity: "1" },
        ],
        {
          expectedPartyRevision: p.body.expectedPartyRevision,
          operatorId: venue.staffId,
          submissionId: randomUUID(),
        },
      ),
    );
    p.body.expectedPartyRevision = served.revision;
    const before = await snapshot(p);
    expect(await post(p)).toEqual({ status: 200, body: { state: "closed" } });
    const after = await snapshot(p);
    expect(after.cancellations).toEqual(before.cancellations);
    expect(after.adjustments).toEqual(before.adjustments);
    expect(after.tenders).toEqual(before.tenders);
  });

  it.each(["approved", "wrong-pin"])(
    "derives a %s approval to reopen an earlier day's receipt outside the write transaction",
    async (mode) => {
      await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
      const p = await fixture(true, "hold", false, false, "portions");
      // An earlier day's receipt: reopening it asks `sale.rectify`, which staff lack.
      const later = await clockDayAfter(venue, p.billId);
      vi.spyOn(venue.clock, "now").mockImplementation(() => later.now());
      const body = await confirm(p);
      const pin = mode === "approved" ? PINS.manager : "9999";
      const before = await snapshot(p);
      watchDerivationsAndLock(
        venue.db,
        pin,
        () => withTransaction(venue.db, async () => {}),
        () => withTransaction(venue.db, async () => {}),
      );
      const answer = await post(p, {
        ...body,
        approver: { personId: venue.managerId, pin },
        cancellations: body.cancellations.map((item) => ({ ...item, removeCharge: true })),
      });
      if (mode === "wrong-pin") {
        expect(answer).toMatchObject({ status: 401, body: { error: { code: "pin.invalid" } } });
        expect(await snapshot(p)).toEqual(before);
      } else {
        expect(answer).toMatchObject({ status: 200 });
        expect(await watchedOrder()).toEqual(["writer", "derived"]);
        expect(watchedDerivationCount()).toBe(1);
      }
    },
  );

  it.each([
    ["cancellations", null],
    ["cancellations", {}],
    ["submissionId", null],
    ["submissionId", ""],
    ["submissionId", "x".repeat(201)],
  ])("refuses malformed %s before finishing", async (field, value) => {
    const p = await fixture();
    const before = await snapshot(p);
    expect(await post(p, { ...(await confirm(p)), [field as string]: value })).toMatchObject({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field } } },
    });
    expect(await snapshot(p)).toEqual(before);
  });
});

describe("A773 requested lifecycle", () => {
  /** Kitchen names, which the station's slips print, of the four dishes in line order. */
  const KITCHEN = ["GREENS", "BURG", "RIBEYE", "LOAF"];

  /**
   * A paid party with a held Salad, then a Burger fired at a station that waits for the pass when
   * `waiting` (Requested; otherwise released and queued), a released queued Steak and a released
   * Bread advanced to ready, each in its own group.
   */
  async function everyPhase(waiting: boolean) {
    const order = await billWith(venue, [{ name: "Salad" }], { release: "hold", shape: "grouped" });
    const seated = { partyId: order.partyId, tabId: order.billId };
    const place = (name: string) =>
      inTx(venue, (tx) =>
        placeGrouped(
          tx,
          venue.cfg,
          seated,
          [{ menuItemId: venue.item(name), quantity: "1" }],
          "fire",
          venue.staffId,
        ),
      );
    if (waiting) await inTx(venue, (tx) => setStationsWaitForPass(tx, true, [venue.stationId]));
    try {
      await place("Burger");
    } finally {
      if (waiting) await inTx(venue, (tx) => setStationsWaitForPass(tx, false, [venue.stationId]));
    }
    await place("Steak");
    await place("Bread");
    const lines = await rowsOf(venue, order.billId);
    const [bread] = await venue.db
      .select()
      .from(ticketItems)
      .where(eq(ticketItems.workingOrderLineId, lines[3]!.id));
    await inTx(venue, (tx) => advanceTicketItem(tx, bread!.id, "preparing"));
    await inTx(venue, (tx) => advanceTicketItem(tx, bread!.id, "ready"));
    await paySavedBillInCash(
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      {
        personId: venue.staffId,
        sessionId: await openTillSession(venue.db, {
          deviceId: venue.cfg.origin.deviceId,
          personId: venue.staffId,
        }),
      },
      order.billId,
      "49.50",
    );
    const [party] = await venue.db.select().from(parties).where(eq(parties.id, order.partyId));
    const p: Fixture = {
      ...order,
      lines,
      body: {
        expectedPartyRevision: party!.revision,
        expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, order.billId))],
        submissionId: randomUUID(),
      },
    };
    const confirmed = await confirm(p);
    return {
      p,
      body: {
        ...confirmed,
        approver: { personId: venue.managerId, pin: PINS.manager },
        cancellations: confirmed.cancellations.map((item) => ({
          ...item,
          // Only released dishes the kitchen has not started need the answer.
          ...(item.expectedContext.components.some((c) => c.firedAt !== null) &&
          item.expectedContext.stage === "not_started"
            ? { preparationStarted: false }
            : {}),
        })),
      },
    };
  }

  /** Slips in an order that does not depend on their job ids. */
  const sorted = (printed: string[][]) => printed.map((lines) => JSON.stringify(lines)).sort();

  /** Finish `body`, answering the jobs it printed, but at `receipts`, as the kitchen names each one carries. */
  async function finishPrinting(p: Fixture, body: unknown, receipts?: string) {
    const { bill, jobs } = await snapshot(p);
    const before = new Set(jobs.map((job) => job.id));
    const orderLine = `${kitchenTicketWords("es").order} ${bill[0]!.orderNumber}`;
    const answer = await post(p, body);
    const printed = (await snapshot(p)).jobs
      .filter((job) => !before.has(job.id) && job.printerId !== receipts)
      // A slip's table, order number and time differ between two parties.
      .map((job) => {
        const lines = printedLines(job.payload);
        expect(lines.some((line) => line.split(" · ").includes(orderLine))).toBe(true);
        return lines.map((line) =>
          line
            .replace(/^M-[0-9a-f]{8} · /, "")
            .replace(orderLine, "<order>")
            .replace(/ +\d\d:\d\d$/, ""),
        );
      });
    const byDish = KITCHEN.map((name) =>
      printed.filter((lines) => lines.some((line) => line.includes(name))),
    );
    return { answer, printed, byDish };
  }

  it("finishes held, Requested, waiting and ready dishes in one Finish", async () => {
    const twin = await everyPhase(false);
    const { p, body } = await everyPhase(true);
    const burger = body.cancellations[1]!.expectedContext;
    expect(burger.components).toMatchObject([
      { lineId: p.lines[1]!.id, firedAt: null, requestedAt: expect.any(String) },
    ]);
    expect(body.cancellations[1]).not.toHaveProperty("preparationStarted");
    for (const item of body.cancellations)
      for (const component of item.expectedContext.components) {
        expect(component).toHaveProperty("requestedAt");
        expect(component.stationId).toBe(venue.stationId);
      }

    const control = await finishPrinting(twin.p, twin.body);
    const result = await finishPrinting(p, body);
    expect(control.answer.status, JSON.stringify(control.answer.body)).toBe(200);
    expect(result.answer.status, JSON.stringify(result.answer.body)).toBe(200);
    expect(result.answer.body).toEqual({ state: "closed" });

    const after = await snapshot(p);
    expect(after.party[0]?.state).toBe("closed");
    expect(after.tickets).toEqual([]);
    for (const line of p.lines)
      expect(after.cancellations.find((row) => row.lineId === line.id)).toMatchObject({
        quantity: 1000,
      });
    const cancels = after.adjustments.filter(
      (row) => row.workingOrderId === p.billId && row.action === "cancel",
    );
    expect(cancels).toHaveLength(4);
    for (const row of cancels) expect(row).toMatchObject({ reduction: 0, chargeKept: true });
    // Matched by line position; ids and times differ between the two parties.
    const byPosition = (rows: typeof cancels, lines: Fixture["lines"]) =>
      lines.map((line) => {
        const row = rows.find((candidate) => candidate.lineId === line.id)!;
        const { id, workingOrderId, lineId, createdAt, stage, ...kept } = row;
        void [id, workingOrderId, lineId, createdAt];
        return { stage, kept };
      });
    const twinCancels = byPosition(
      (await snapshot(twin.p)).adjustments.filter(
        (row) => row.workingOrderId === twin.p.billId && row.action === "cancel",
      ),
      twin.p.lines,
    );
    const ownCancels = byPosition(cancels, p.lines);
    expect(ownCancels.map((row) => row.kept)).toEqual(twinCancels.map((row) => row.kept));
    expect(ownCancels.map((row) => row.stage)).toEqual([
      twinCancels[0]!.stage,
      "unsent",
      twinCancels[2]!.stage,
      twinCancels[3]!.stage,
    ]);
    expect(twinCancels[1]!.stage).toBe("fired");

    expect(result.byDish[1]).toEqual([]);
    expect(control.byDish[1]).toHaveLength(1);
    for (const index of [0, 2, 3])
      expect(result.byDish[index], KITCHEN[index]).toEqual(control.byDish[index]);
    expect(result.printed).toHaveLength(3);
  });

  it("tells the kitchen of held, Requested and ready dishes ticked Refund as of those not ticked", async () => {
    const receipts = (await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId })).id;
    const twin = await everyPhase(true);
    const { p, body } = await everyPhase(true);
    const control = await finishPrinting(twin.p, twin.body, receipts);
    const result = await finishPrinting(
      p,
      {
        ...body,
        cancellations: body.cancellations.map((item) => ({ ...item, removeCharge: true })),
      },
      receipts,
    );
    expect(control.answer.status, JSON.stringify(control.answer.body)).toBe(200);
    expect(result.answer.status, JSON.stringify(result.answer.body)).toBe(200);
    expect(control.printed).toHaveLength(3);
    expect(sorted(result.printed)).toEqual(sorted(control.printed));
  });

  it("prints identical portions ticked Refund on one slip, as it does those not ticked", async () => {
    const receipts = (await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId })).id;
    const finishFired = async (removeCharge: boolean) => {
      const p = await fixture(true, "fire", false, false, "portions");
      const body = await confirm(p);
      return finishPrinting(
        p,
        {
          ...body,
          approver: { personId: venue.managerId, pin: PINS.manager },
          cancellations: body.cancellations.map((item) => ({
            ...item,
            preparationStarted: false,
            removeCharge,
          })),
        },
        receipts,
      );
    };
    const control = await finishFired(false);
    const result = await finishFired(true);
    expect(control.answer.status, JSON.stringify(control.answer.body)).toBe(200);
    expect(result.answer.status, JSON.stringify(result.answer.body)).toBe(200);
    expect(control.byDish[1]).toHaveLength(1);
    expect(control.byDish[1]![0]!.filter((line) => line.includes("BURG"))).toEqual([
      expect.stringMatching(/ × 2$/),
    ]);
    expect(sorted(result.printed)).toEqual(sorted(control.printed));
  });

  it("tells the kitchen once of a started dish ticked Refund in a held group never printed", async () => {
    const receipts = (await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId })).id;
    // The Olives are made at the till that places them, so the held Pizza starts with them ready.
    const bar = await inTx(venue, (tx) => createStation(tx, { name: `Bar ${randomUUID()}` }));
    const till = { ...venue, cfg: { ...venue.cfg, sendingDeviceId: venue.deviceId } };
    await inTx(venue, async (tx) => {
      await routeProductTo(tx, venue.olivesId, bar.id);
      await setMadeHere(tx, venue.deviceId, [bar.id]);
    });
    let placed: Fixture[];
    try {
      placed = [
        await fixture(true, "hold", true, false, "grouped", till),
        await fixture(true, "hold", true, false, "grouped", till),
      ];
    } finally {
      await inTx(venue, async (tx) => {
        await setMadeHere(tx, venue.deviceId, []);
        await routeProductTo(tx, venue.olivesId, venue.stationId);
      });
    }
    const finishPizza = async (p: Fixture, removeCharge: boolean) => {
      const body = await confirm(p);
      const pizza = body.cancellations[0]!.expectedContext;
      expect(pizza.stage).toBe("started");
      expect(pizza.components).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ lineId: p.lines[0]!.id, firedAt: null }),
          expect.objectContaining({ state: "ready", firedAt: expect.any(String) }),
        ]),
      );
      const [group] = await venue.db
        .select()
        .from(orderGroups)
        .where(eq(orderGroups.id, p.lines[0]!.groupId!));
      expect(group).toMatchObject({ state: "held", holdPrintedAt: null });
      return finishPrinting(
        p,
        {
          ...body,
          approver: { personId: venue.managerId, pin: PINS.manager },
          cancellations: body.cancellations.map((item) => ({ ...item, removeCharge })),
        },
        receipts,
      );
    };
    const control = await finishPizza(placed[0]!, false);
    const result = await finishPizza(placed[1]!, true);
    expect(control.answer.status, JSON.stringify(control.answer.body)).toBe(200);
    expect(result.answer.status, JSON.stringify(result.answer.body)).toBe(200);
    const pizzaSlips = (printed: string[][]) =>
      printed.filter((lines) => lines.some((line) => line.includes("PIZZA")));
    expect(pizzaSlips(control.printed)).toHaveLength(1);
    expect(sorted(result.printed)).toEqual(sorted(control.printed));
  });

  it("refuses a Finish confirmed while a dish was held once its group became Requested", async () => {
    const p = await fixture();
    const body = await confirm(p);
    await inTx(venue, (tx) => setStationsWaitForPass(tx, true, [venue.stationId]));
    try {
      await inTx(venue, (tx) =>
        fireGroup(tx, venue.cfg, p.partyId, p.lines[0]!.groupId!, {
          submissionId: randomUUID(),
          expectedPartyRevision: p.body.expectedPartyRevision,
          operatorId: venue.staffId,
        }),
      );
    } finally {
      await inTx(venue, (tx) => setStationsWaitForPass(tx, false, [venue.stationId]));
    }
    const [burger] = await venue.db
      .select()
      .from(ticketItems)
      .where(eq(ticketItems.workingOrderLineId, p.lines[0]!.id));
    expect(burger).toMatchObject({ requestedAt: expect.any(String), firedAt: null });
    // Everything but the dish contexts is read again, so only a context can refuse.
    const [party] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
    const [bill] = await venue.db
      .select()
      .from(workingOrders)
      .where(eq(workingOrders.id, p.billId));
    const stale = {
      ...body,
      expectedPartyRevision: party!.revision,
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, p.billId))],
      cancellations: body.cancellations.map((item) => ({
        ...item,
        expectedBillRevision: bill!.revision,
      })),
    };
    const before = await snapshot(p);
    expect(await post(p, stale)).toMatchObject({
      status: 409,
      body: { error: { code: "party.unserved_dishes" } },
    });
    expect(await snapshot(p)).toEqual(before);
  });
});

describe("a finished table's paid bills are collected (A1344)", () => {
  it("takes the card off the station and collects the bill when the unserved remainder is cancelled at Finish", async () => {
    const p = await fixture(true, "fire");
    await inTx(venue, (tx) =>
      markServed(
        tx,
        venue.cfg,
        p.partyId,
        [
          { lineId: p.lines[0]!.id, quantity: "1" },
          { lineId: p.lines[1]!.id, quantity: "1" },
        ],
        {
          expectedPartyRevision: p.body.expectedPartyRevision,
          operatorId: venue.staffId,
          submissionId: randomUUID(),
        },
      ),
    );
    const [party] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
    p.body.expectedPartyRevision = party!.revision;
    const body = await confirm(p);
    body.cancellations = [body.cancellations[0]!];
    body.cancellations[0]!.quantity = "1.000";
    const cardsOnStation = async () =>
      (await inTx(venue, (tx) => listStationQueue(tx, venue.stationId))).filter(
        (group) => group.orderId === p.billId,
      );
    const collectedAt = async () =>
      (
        await venue.db
          .select({ collectedAt: workingOrders.collectedAt })
          .from(workingOrders)
          .where(eq(workingOrders.id, p.billId))
      )[0]!.collectedAt;
    expect(await cardsOnStation()).toHaveLength(1);
    expect(await collectedAt()).toBeNull();

    expect(await post(p, body)).toMatchObject({ status: 200 });

    expect(await cardsOnStation()).toEqual([]);
    expect(await collectedAt()).not.toBeNull();
  });
});

describe("whether a party's service can finish, read without writing", () => {
  const empty = () => billWith(venue, []);
  async function edits(partyId: string) {
    const bills = await venue.db
      .select({ id: workingOrders.id })
      .from(workingOrders)
      .where(eq(workingOrders.partyId, partyId))
      .orderBy(workingOrders.id);
    return Promise.all(bills.map(({ id }) => inTx(venue, (tx) => readBillEditState(tx, id))));
  }
  function frozen() {
    return Object.fromEntries(
      venue.db
        .all<{ name: string }>(sql`select name from sqlite_master where type='table' order by name`)
        .map(({ name }) => [
          name,
          venue.db
            .all<Record<string, unknown>>(sql`select * from ${sql.identifier(name)} order by rowid`)
            .map((row) => (name === "devices" ? { ...row, last_seen_at: null } : row)),
        ]),
    );
  }
  async function ready(partyId: string, over: Record<string, unknown> = {}) {
    const [party] = await venue.db.select().from(parties).where(eq(parties.id, partyId));
    const args = {
      partyId,
      expectedPartyRevision: party?.revision ?? 0,
      operatorId: venue.staffId,
      expectedEdits: await edits(partyId),
      ...over,
    } as Parameters<typeof readPartyFinishReadiness>[1];
    const before = frozen();
    const answer = await inTx(venue, (tx) => readPartyFinishReadiness(tx, args)).catch(
      (error: unknown) => ({ thrown: error }),
    );
    expect(frozen()).toEqual(before);
    return answer;
  }
  const blocked = (blocker: string) => ({ ready: false, blockers: [blocker] });
  async function draft(p: { partyId: string; billId: string }, personId: string) {
    const [expectedEdit] = await edits(p.partyId);
    return inTx(venue, (tx) =>
      saveDraft(tx, p.partyId, personId, {
        billId: p.billId,
        expectedEdit: expectedEdit!,
        draftId: null,
        revision: 0,
        lines: [{ menuItemId: venue.item("Water"), quantity: "1" }],
      }),
    );
  }
  async function tipOnEmptySibling(partyId: string) {
    const billId = await inTx(venue, async (tx) => (await seedWorkingOrder(tx, { partyId })).id);
    const origin = { source: venue.cfg.origin.source, deviceId: venue.cfg.origin.deviceId };
    const [payment] = await inTx(venue, (tx) =>
      tx
        .insert(billPayments)
        .values({
          ...origin,
          workingOrderId: billId,
          submissionId: randomUUID(),
          fingerprint: "f",
          kind: "contribution",
          method: "cash",
          applied: 0,
          tip: 500,
          tendered: 500,
          state: "received",
          receivedAt: new Date().toISOString(),
          requestedBy: venue.staffId,
        })
        .returning(),
    );
    return async () =>
      inTx(venue, (tx) =>
        tx.insert(refunds).values({
          ...origin,
          billPaymentId: payment!.id,
          ...billRefundFields(tx, venue.cfg.nodeId, payment!.id),
          submissionId: randomUUID(),
          fingerprint: "f",
          appliedAmount: 0,
          tipAmount: 500,
          reason: "error",
          authorizedBy: venue.staffId,
          requestedBy: venue.staffId,
          state: "completed",
          completedAt: new Date().toISOString(),
        }),
      );
  }

  it("answers ready for a party explicit finish would close", async () => {
    const p = await empty();
    expect(await ready(p.partyId)).toEqual({ ready: true });
  });

  it("names the first blocker in explicit finish's order: revision, other bills, then service", async () => {
    const p = await fixture(false);
    expect(await ready(p.partyId, { expectedPartyRevision: -1 })).toEqual(blocked("revision"));
    expect(await ready(p.partyId)).toEqual(blocked("other_bills"));
    expect(await ready((await fixture()).partyId)).toEqual(blocked("service"));
  });

  it("names another editor, a stale draft observation and unsent work as the editor", async () => {
    const theirs = await empty();
    await draft(theirs, venue.supervisorId);
    expect(await ready(theirs.partyId)).toEqual(blocked("editor"));
    const stale = await empty();
    const old = await edits(stale.partyId);
    await draft(stale, venue.staffId);
    expect(await ready(stale.partyId, { expectedEdits: old })).toEqual(blocked("editor"));
    expect(await ready(stale.partyId)).toEqual(blocked("editor"));
  });

  it("refuses an empty bill keeping a tip as another bill, until the tip is given back", async () => {
    const p = await empty();
    const giveBack = await tipOnEmptySibling(p.partyId);
    expect(await ready(p.partyId)).toEqual(blocked("other_bills"));
    await giveBack();
    expect(await ready(p.partyId)).toEqual({ ready: true });
    const unserved = await fixture();
    await tipOnEmptySibling(unserved.partyId);
    expect(await ready(unserved.partyId)).toEqual(blocked("service"));
  });

  it("propagates a missing or closed party and malformed observations with their own codes", async () => {
    const missing = randomUUID();
    expect(await ready(missing, { expectedEdits: [] })).toMatchObject({
      thrown: { code: "party.not_open", params: { partyId: missing } },
    });
    const closed = await empty();
    const args = {
      partyId: closed.partyId,
      expectedPartyRevision: (
        await venue.db.select().from(parties).where(eq(parties.id, closed.partyId))
      )[0]!.revision,
      operatorId: venue.staffId,
      expectedEdits: await edits(closed.partyId),
    };
    await inTx(venue, (tx) => finishTable(tx, args));
    expect(await ready(closed.partyId, { expectedPartyRevision: -1 })).toMatchObject({
      thrown: { code: "party.not_open" },
    });
    for (const expectedEdits of [null, []])
      expect(await ready((await empty()).partyId, { expectedEdits })).toMatchObject({
        thrown: { code: "management.request_invalid", params: { field: "expectedEdits" } },
      });
  });
});

describe("a free item holding a share at Finish (plan 2026-11-19 §4.3.1)", () => {
  /** A paid takeaway table of a Salad (4%) and comped Waters (21%), held unless fired. */
  async function freeWaterTable(
    waters = 1,
    release: "hold" | "fire" = "hold",
    paid = ["Salad"],
    freeFirst = false,
  ) {
    await takeawayRates(venue, { Flan: "4.00", Salad: "4.00", Soup: "4.00", Water: "21.00" });
    const paidLines = paid.map((name) => ({ name }));
    const waterLines = Array.from({ length: waters }, () => ({ name: "Water" }));
    const p = await billWith(
      venue,
      freeFirst ? [...waterLines, ...paidLines] : [...paidLines, ...waterLines],
      { release, dining: "takeaway" },
    );
    const rows = await rowsOf(venue, p.billId);
    for (const water of freeFirst ? rows.slice(0, waters) : rows.slice(paid.length))
      await inTx(venue, async (tx) => {
        const [order] = await tx
          .select({ revision: workingOrders.revision })
          .from(workingOrders)
          .where(eq(workingOrders.id, p.billId));
        await applyAdjustment(
          tx,
          venue.cfg,
          {
            admission: testTradingAdmission(),
            orderId: p.billId,
            expectedEdit: await readBillEditState(tx, p.billId),
            submissionId: randomUUID(),
            expectedRevision: order!.revision,
            lineId: water.id,
            action: "comp",
            reasonId: venue.reasonId.house,
            note: null,
            operatorId: venue.staffId,
          },
          venue.venueLocale,
        );
      });
    await paySavedBillInCash(
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      {
        personId: venue.staffId,
        sessionId: await openTillSession(venue.db, {
          deviceId: venue.cfg.origin.deviceId,
          personId: venue.staffId,
        }),
      },
      p.billId,
      "100.00",
    );
    const [party] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
    return {
      ...p,
      lines: await rowsOf(venue, p.billId),
      body: {
        expectedPartyRevision: party!.revision,
        expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, p.billId))],
        submissionId: randomUUID(),
      },
    };
  }

  async function ticked(p: Fixture, refund: [salad: boolean, water: boolean]) {
    const body = await confirm(p);
    return {
      ...body,
      cancellations: body.cancellations.map((item, index) =>
        refund[index] ? { ...item, removeCharge: true } : item,
      ),
    };
  }

  it.each([
    ["the salad ticked and the water not", [true, false], "not_listed"],
    ["the water ticked and the salad not", [false, true], "free_item"],
  ] as const)("refuses %s", async (_, refund, reason) => {
    const p = await freeWaterTable();
    const body = await ticked(p, [...refund]);
    const before = await snapshot(p);
    expect(await post(p, body, venue.cookie.manager)).toMatchObject({
      status: 409,
      body: { error: { code: "tab.free_item_with_dish", params: { reason } } },
    });
    expect(await snapshot(p)).toEqual(before);
  });

  async function finishTicked(p: Fixture, refund: [boolean, boolean]) {
    await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
    const before = await snapshot(p);
    const answer = await post(p, await ticked(p, refund), venue.cookie.manager);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    await refundExcessAndClose(p, "10.00");
    const after = await snapshot(p);
    const [receipt] = before.sales.filter((sale) => sale.workingOrderId === p.billId);
    const filed = after.sales.filter((sale) => !before.sales.some((old) => old.id === sale.id));
    expect(filed).toHaveLength(1);
    expect(filed[0]).toMatchObject({ correctsSaleId: receipt!.id });
    return { answer: answer.body, receipt: receipt!, correction: filed[0]!, after };
  }

  it("accepts both ticked and takes both off the bill by one correction to zero", async () => {
    const p = await freeWaterTable();
    const { answer, receipt, correction, after } = await finishTicked(p, [true, true]);
    expect(answer).toEqual({ state: "open", changedBillIds: [p.billId] });
    expect(receipt.total + correction.total).toBe(0);
    const cancelled = after.adjustments.filter(
      (row) => row.action === "cancel" && row.workingOrderId === p.billId,
    );
    expect(cancelled).toHaveLength(2);
    for (const row of cancelled)
      expect(row).toMatchObject({ reasonId: venue.reasonId.houseVoid, chargeKept: false });
  });

  it("takes off a free item listed before its paid dish by the same one correction", async () => {
    const p = await freeWaterTable(1, "hold", ["Salad"], true);
    const { answer, receipt, correction } = await finishTicked(p, [true, true]);
    expect(answer).toEqual({ state: "open", changedBillIds: [p.billId] });
    expect(receipt.total + correction.total).toBe(0);
  });

  it.each([
    [["Flan"], [1], "5.00", "reopen"],
    [["Flan"], [1], "5.00", "finish"],
    [["Salad", "Soup"], [2], "16.00", "finish"],
    [["Salad", "Soup"], [0, 2], "6.00", "finish"],
    [["Salad", "Soup"], [0], "6.00", "finish"],
    [["Salad", "Soup"], [0], "6.00", "cancel Water first"],
  ] as const)(
    "quotes and refunds %j with served rows %j for %s (%s)",
    async (names, indices, overpaid, route) => {
      await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
      const p = await freeWaterTable(1, "fire", [...names]);
      const served = indices.map((i) => p.lines[i]!.id);
      await inTx(venue, (tx) =>
        markServed(
          tx,
          venue.cfg,
          p.partyId,
          served.map((lineId) => ({ lineId, quantity: "1" })),
          {
            expectedPartyRevision: p.body.expectedPartyRevision,
            operatorId: venue.staffId,
            submissionId: randomUUID(),
          },
        ),
      );
      const water = p.lines.at(-1)!;
      const cancelledWater = route === "cancel Water first";
      if (cancelledWater) {
        const cancel = await cancelItemHttp(
          venue.db,
          venue.app,
          venue.cookie.manager,
          p.billId,
          water.lineNo,
          undefined,
          {
            outcome: "keep_charge",
            reasonId: venue.reasonId.houseVoid,
            preparationStarted: false,
          },
        );
        expect(cancel.status, JSON.stringify(cancel.json)).toBe(200);
        p.body.expectedEdits = [await inTx(venue, (tx) => readBillEditState(tx, p.billId))];
      }
      const [party] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
      p.body.expectedPartyRevision = party!.revision;
      const confirmed = await confirm(p);
      const cancellations = confirmed.cancellations
        .filter(
          (item) => !served.includes(item.lineId) && !(cancelledWater && item.lineId === water.id),
        )
        .map((item) => ({
          ...item,
          preparationStarted: false,
          removeCharge: item.lineId !== water.id,
        }));
      const cookie = venue.cookie.manager;
      if (route === "reopen") {
        const opened = await send(
          venue.app,
          cookie,
          "POST",
          `/api/working-orders/${p.billId}/reopen`,
          { expectedRevision: cancellations[0]!.expectedBillRevision },
        );
        expect(opened.status, JSON.stringify(opened.json)).toBe(200);
        const cancelled = await cancelItemHttp(
          venue.db,
          venue.app,
          cookie,
          p.billId,
          1,
          undefined,
          { reasonId: venue.reasonId.houseVoid, preparationStarted: false },
        );
        expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
      } else {
        expect.soft((await post(p, p.body, cookie)).body).toMatchObject({
          error: {
            params: {
              dishes: cancellations.map(({ lineId }) => ({ lineId, needsFinishPreview: true })),
            },
          },
        });
        const selected = cancellations
          .filter((item) => item.removeCharge)
          .map(({ lineId, quantity }) => ({ lineId, quantity }));
        const quote = await send(
          venue.app,
          cookie,
          "POST",
          `/api/parties/${p.partyId}/finish/preview`,
          {
            ...p.body,
            billId: p.billId,
            expectedBillRevision: cancellations[0]!.expectedBillRevision,
            selected,
          },
        );
        expect.soft(quote.json).toMatchObject({ overpaid });
        const expectedRefunds = [{ billId: p.billId, overpaid }];
        const answer = await post(p, { ...confirmed, cancellations, expectedRefunds }, cookie);
        expect(answer.body).toEqual({ state: "open", changedBillIds: [p.billId] });
      }
      await refundExcessAndClose(p, overpaid);
      if (overpaid === "5.00") {
        const filed = (await snapshot(p)).sales;
        const receipt = filed.find((row) => row.workingOrderId === p.billId)!;
        expect(
          filed.filter((row) => row.correctsSaleId === receipt.id).map((row) => row.vatBreakdown),
        ).toEqual([
          [
            { rate: "4.00", base: "-3.43", tax: "-0.14" },
            { rate: "21.00", base: "-1.18", tax: "-0.25" },
          ],
        ]);
      }
    },
  );

  it("shows the Soup's price of 6.00 once the free Water was charged on reopening", async () => {
    const p = await freeWaterTable(1, "fire", ["Salad", "Soup"]);
    const cookie = venue.cookie.manager;
    const reopening = `/api/working-orders/${p.billId}`;
    const revision = () => inTx(venue, (tx) => readOrderRevision(tx, p.billId));
    const edit = () => inTx(venue, (tx) => readBillEditState(tx, p.billId));
    const opened = await send(venue.app, cookie, "POST", `${reopening}/reopen`, {
      expectedRevision: await revision(),
    });
    expect(opened.status, JSON.stringify(opened.json)).toBe(200);
    const [free] = await inTx(venue, (tx) => discountRowsHeldOn(tx, p.billId));
    const charged = await send(venue.app, cookie, "DELETE", `${reopening}/discounts/${free!.id}`, {
      submissionId: randomUUID(),
      expectedRevision: await revision(),
      expectedEdit: await edit(),
    });
    expect(charged.status, JSON.stringify(charged.json)).toBe(200);
    const paid = await send(venue.app, cookie, "POST", `${reopening}/payments`, {
      expectedEdit: await edit(),
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "2.00",
      applied: "2.00",
      tip: "0.00",
    });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const partyRevisionNow = async () =>
      (await venue.db.select().from(parties).where(eq(parties.id, p.partyId)))[0]!.revision;
    const [salad, soup, water] = p.lines;
    await inTx(venue, async (tx) =>
      markServed(
        tx,
        venue.cfg,
        p.partyId,
        [salad!, water!].map(({ id }) => ({ lineId: id, quantity: "1" })),
        {
          expectedPartyRevision: await partyRevisionNow(),
          operatorId: venue.staffId,
          submissionId: randomUUID(),
        },
      ),
    );
    p.body.expectedPartyRevision = await partyRevisionNow();
    p.body.expectedEdits = [await edit()];
    expect.soft((await post(p, p.body, cookie)).body).toMatchObject({
      error: { params: { dishes: [{ lineId: soup!.id, needsFinishPreview: true }] } },
    });
    const quote = await send(
      venue.app,
      cookie,
      "POST",
      `/api/parties/${p.partyId}/finish/preview`,
      {
        ...p.body,
        billId: p.billId,
        expectedBillRevision: await revision(),
        selected: [{ lineId: soup!.id, quantity: soup!.quantity }],
      },
    );
    expect.soft(quote.json).toEqual({ overpaid: "6.00" });
    const confirmed = await confirm(p);
    const cancellations = confirmed.cancellations
      .filter((item) => item.lineId === soup!.id)
      .map((item) => ({ ...item, preparationStarted: false, removeCharge: true }));
    const expectedRefunds = [{ billId: p.billId, overpaid: "6.00" }];
    expect(
      (await post(p, { ...confirmed, cancellations, expectedRefunds }, cookie)).body,
    ).toMatchObject({
      state: "open",
      changedBillIds: [p.billId],
    });
    await refundExcessAndClose(p, "6.00");
    const filed = (await snapshot(p)).sales;
    const receipt = filed.find((row) => row.workingOrderId === p.billId)!;
    const corrections = filed.filter((row) => row.correctsSaleId === receipt.id);
    expect(corrections.reduce((sum, row) => sum + row.total, receipt.total)).toBe(1200);
  });

  it.each([
    ["fully served", 1],
    ["partly served, one of two water lines", 2],
  ] as const)(
    "allows goodwill after keeping the salad charged when the water was %s",
    async (_, waters) => {
      const p = await freeWaterTable(waters, "fire");
      const served = p.lines[1]!;
      const [party] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
      await inTx(venue, (tx) =>
        markServed(tx, venue.cfg, p.partyId, [{ lineId: served.id, quantity: "1" }], {
          expectedPartyRevision: party!.revision,
          operatorId: venue.staffId,
          submissionId: randomUUID(),
        }),
      );
      const [after] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
      p.body.expectedPartyRevision = after!.revision;
      const confirmed = await confirm(p);
      const before = await snapshot(p);
      const kept = await post(
        p,
        {
          ...confirmed,
          submissionId: randomUUID(),
          cancellations: confirmed.cancellations
            .filter((item) => item.lineId !== served.id)
            .map((item) => ({ ...item, preparationStarted: false })),
        },
        venue.cookie.manager,
      );
      expect(kept.status, JSON.stringify(kept.body)).toBe(200);
      const receipt = before.sales.find((sale) => sale.workingOrderId === p.billId)!;
      expect(receipt.total).toBe(1000);
      const route = `/api/transactions/${receipt.id}/give-back`;
      const cookie = venue.cookie.manager;
      const read = () => send(venue.app, cookie, "GET", route);
      expect(await read()).toMatchObject({
        status: 200,
        json: { choices: { goodwill: { available: true } }, ways: [{ moneyLeft: "10.00" }] },
      });
      const refund = await giveBackBody(
        venue,
        cookie,
        receipt.id,
        ask("goodwill", "10.00"),
        venue.reasonId.mistake,
      );
      const paid = await send(venue.app, cookie, "POST", route, refund);
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect(paid.json).toMatchObject({ parts: [{ amount: "10.00", state: "completed" }] });
      expect(await read()).toMatchObject({
        status: 200,
        json: {
          choices: {
            goodwill: { available: false },
            dishes: { available: false },
            extra: { available: false },
          },
        },
      });
    },
  );

  it.each([
    ["nothing served", false],
    ["the bread served in full", true],
  ] as const)(
    "brings the water back with exactly the paid dishes its read names, %s",
    async (_, breadServed) => {
      await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
      const p = await freeWaterTable(1, "fire", ["Salad", "Soup", "Bread"]);
      const [salad, soup, bread, water] = p.lines.map((line) => line.id) as [
        string,
        string,
        string,
        string,
      ];
      if (breadServed) {
        const [party] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
        await inTx(venue, (tx) =>
          markServed(tx, venue.cfg, p.partyId, [{ lineId: bread, quantity: "1" }], {
            expectedPartyRevision: party!.revision,
            operatorId: venue.staffId,
            submissionId: randomUUID(),
          }),
        );
        const [after] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
        p.body.expectedPartyRevision = after!.revision;
      }
      const read = await venue.app.request(
        `/api/parties/${p.partyId}/lines/${water}/cancellation`,
        { headers: { cookie: venue.cookie.manager } },
      );
      const { comesBackWith } = (await read.json()) as { comesBackWith?: string[] };
      expect(comesBackWith).toEqual(breadServed ? [] : [salad, soup, bread]);

      const confirmed = await confirm(p);
      const listed = confirmed.cancellations.filter(
        (item) => !(breadServed && item.lineId === bread),
      );
      const tick = (ids: string[]) => ({
        ...confirmed,
        submissionId: randomUUID(),
        cancellations: listed.map((item) => ({
          ...item,
          preparationStarted: false,
          ...(ids.includes(item.lineId) ? { removeCharge: true } : {}),
        })),
      });
      const paidListed = listed.map((item) => item.lineId).filter((id) => id !== water);
      if (breadServed) {
        // The till's guess before the read named them: the water follows every listed paid dish.
        const before = await snapshot(p);
        expect(await post(p, tick([...paidListed, water]), venue.cookie.manager)).toMatchObject({
          status: 409,
          body: { error: { code: "tab.free_item_with_dish", params: { reason: "free_item" } } },
        });
        expect(await snapshot(p)).toEqual(before);
      }
      const follows =
        comesBackWith!.length > 0 && comesBackWith!.every((id) => paidListed.includes(id));
      const answer = await post(
        p,
        tick([...paidListed, ...(follows ? [water] : [])]),
        venue.cookie.manager,
      );
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    },
  );
});

describe("Removing a charge at Finish reopens the paid bill", () => {
  async function refunded(p: Fixture, served: string[] = []) {
    const body = await confirm(p);
    return {
      ...body,
      cancellations: body.cancellations
        .filter((item) => !served.includes(item.lineId))
        .map((item) => ({
          ...item,
          preparationStarted: false,
          removeCharge: true,
        })),
    };
  }

  it("takes the unserved dish off by one substitution, prints it and names what is overpaid", async () => {
    const p = await fixture(true, "fire");
    const printer = await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
    const served = await inTx(venue, (tx) =>
      markServed(tx, venue.cfg, p.partyId, [{ lineId: p.lines[0]!.id, quantity: "2" }], {
        expectedPartyRevision: p.body.expectedPartyRevision,
        operatorId: venue.staffId,
        submissionId: randomUUID(),
      }),
    );
    p.body.expectedPartyRevision = served.revision;
    const body = await refunded(p, [p.lines[0]!.id]);
    const before = await snapshot(p);
    const [receipt] = before.sales.filter((sale) => sale.workingOrderId === p.billId);

    const answer = await post(p, body);

    expect(answer).toEqual({
      status: 200,
      body: { state: "open", changedBillIds: [p.billId] },
    });
    expect((await snapshot(p)).tenders).toEqual(before.tenders);
    await refundExcessAndClose(p, "2.00");
    const after = await snapshot(p);
    const filed = after.sales.filter((sale) => !before.sales.some((old) => old.id === sale.id));
    expect(filed).toHaveLength(1);
    expect(filed[0]).toMatchObject({
      correctsSaleId: receipt!.id,
      restatesSaleId: receipt!.id,
      restatedTotal: 2400,
    });
    const printed = after.jobs.filter(
      (job) => job.printerId === printer.id && !before.jobs.some((old) => old.id === job.id),
    );
    expect(printed).toHaveLength(1);
    expect(await alertsOf(venue, filed[0]!.id)).toEqual([]);
    const kitchen = after.jobs.filter(
      (job) => job.printerId !== printer.id && !before.jobs.some((old) => old.id === job.id),
    );
    expect(kitchen).toHaveLength(1);
    expect(printedLines(kitchen[0]!.payload).filter((line) => line.includes("STILL"))).toEqual([
      expect.stringMatching(/ × 1$/),
    ]);
    expect(after.bill[0]).toMatchObject({ status: "settled" });
    expect(after.party[0]?.state).toBe("open");
    expect(await post(p, body)).toEqual(answer);
  });

  it.each([
    ["mistake", undefined, "adjustment.note_required"],
    ["unknown", "Cold", "adjustment_reason.not_found"],
    ["complaint", undefined, "adjustment.action_not_allowed"],
  ] as const)(
    "refuses a dish ticked Refund whose reason is %s, writing nothing",
    async (reason, note, code) => {
      const p = await fixture(true, "hold", false, false, "portions");
      await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
      const body = await refunded(p);
      const reasonId = reason === "unknown" ? randomUUID() : venue.reasonId[reason];
      const before = await snapshot(p);

      const answer = await post(p, {
        ...body,
        cancellations: body.cancellations.map((item) => ({ ...item, reasonId, note })),
      });

      expect(answer.body).toMatchObject({ error: { code } });
      expect(await snapshot(p)).toEqual(before);
    },
  );

  it("records a fired dish's reason without asking approval when preparation has not started", async () => {
    const p = await fixture(true, "fire", false, false, "portions");
    await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
    const body = await refunded(p);
    const answer = await post(p, {
      ...body,
      cancellations: body.cancellations.map((item) => ({
        ...item,
        preparationStarted: false,
        reasonId: venue.reasonId.mistake,
        note: "Ordered twice",
      })),
    });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    const rows = (await snapshot(p)).adjustments.filter((row) => row.workingOrderId === p.billId);
    expect(rows).toHaveLength(body.cancellations.length);
    for (const row of rows)
      expect(row).toMatchObject({
        reasonId: venue.reasonId.mistake,
        preparationStarted: false,
        approvedBy: null,
        note: "Ordered twice",
      });
  });

  it("records the reason and note given for a started dish ticked Refund", async () => {
    const p = await fixture(true, "fire", false, false, "portions");
    await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
    const body = await refunded(p);

    const answer = await post(p, {
      ...body,
      approver: { personId: venue.managerId, pin: PINS.manager },
      cancellations: body.cancellations.map((item) => ({
        ...item,
        preparationStarted: true,
        reasonId: venue.reasonId.mistake,
        note: "Cold",
      })),
    });

    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    const rows = (await snapshot(p)).adjustments.filter((row) => row.workingOrderId === p.billId);
    for (const line of p.lines.filter((line) => line.parentLineId === null))
      expect(rows.filter((row) => row.lineId === line.id)).toEqual([
        expect.objectContaining({
          reasonId: venue.reasonId.mistake,
          note: "Cold",
          approvedBy: venue.managerId,
        }),
      ]);
  });

  it("asks Approve discounts for a started dish ticked Refund, naming it, writing nothing", async () => {
    const p = await fixture(true, "fire", false, false, "portions");
    await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
    const body = await refunded(p);
    const before = await snapshot(p);

    const answer = await post(p, {
      ...body,
      cancellations: body.cancellations.map((item) => ({ ...item, preparationStarted: true })),
    });

    expect(answer).toEqual({
      status: 403,
      body: {
        error: expect.objectContaining({
          code: "adjustment.approval_required",
          params: { approval: "served" },
        }),
      },
    });
    expect(await snapshot(p)).toEqual(before);
  });

  it("derives the Approve discounts approver's PIN outside the write transaction", async () => {
    const p = await fixture(true, "fire", false, false, "portions");
    await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
    // Staff who may reopen a receipt, so only the started dishes ask an approver.
    const [role] = await venue.db
      .insert(roles)
      .values({ name: "Rectify", nameFolded: "rectify", permissions: ["sale.rectify"] })
      .returning({ id: roles.id });
    await venue.db.insert(personRoles).values({ personId: venue.staffId, roleId: role!.id });
    try {
      const body = await refunded(p);
      watchDerivationsAndLock(
        venue.db,
        PINS.manager,
        () => withTransaction(venue.db, async () => {}),
        () => withTransaction(venue.db, async () => {}),
      );
      const answer = await post(p, {
        ...body,
        approver: { personId: venue.managerId, pin: PINS.manager },
        cancellations: body.cancellations.map((item) => ({ ...item, preparationStarted: true })),
      });
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      expect(await watchedOrder()).toEqual(["writer", "derived"]);
      expect(watchedDerivationCount()).toBe(1);
    } finally {
      await venue.db.delete(personRoles).where(eq(personRoles.roleId, role!.id));
      await venue.db.delete(roles).where(eq(roles.id, role!.id));
    }
  });

  it("rolls removal back when another bill's pending payment depends on this bill closing", async () => {
    const p = await fixture(true, "hold", false, false, "portions");
    const body = await refunded(p);
    const before = await snapshot(p);
    const check = vi
      .spyOn(closing, "refuseStoppingPendingPayment")
      .mockRejectedValueOnce(new AppError("order.payment_in_flight", { workingOrderId: "other" }));
    try {
      expect(await post(p, body)).toMatchObject({
        status: 409,
        body: { error: { code: "order.payment_in_flight" } },
      });
      expect(await snapshot(p)).toEqual(before);
    } finally {
      check.mockRestore();
    }
  });

  it("skips filing at Finish and records an incident when the tax-record check refuses close", async () => {
    const p = await fixture(true, "hold", false, false, "portions");
    await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
    const body = await refunded(p);
    const record = vi.spyOn(venue.backend, "recordCorrection").mockRejectedValue(
      new IssuanceRefusal(new AppError("fiscal.fingerprint_mismatch", {}), {
        origin: venue.cfg.origin,
        detectedAt: new Date(),
      }),
    );

    expect(await post(p, body)).toEqual({
      status: 200,
      body: { state: "open", changedBillIds: [p.billId] },
    });
    expect(record).not.toHaveBeenCalled();
    const before = await snapshot(p);
    const answer = await send(
      venue.app,
      venue.cookie.manager,
      "POST",
      `/api/working-orders/${p.billId}/close-reopened`,
      { how: "print", expectedRevision: before.bill[0]!.revision },
    );
    expect(record).toHaveBeenCalledOnce();
    expect(answer.json).toMatchObject({ code: "fiscal.fingerprint_mismatch" });
    expect(await snapshot(p)).toEqual(before);
    expect(
      venue.db.all(
        sql`select code from incidents where code = 'fiscal.fingerprint_mismatch' and acknowledged_at is null`,
      ),
    ).toEqual([{ code: "fiscal.fingerprint_mismatch" }]);
  });

  it.each(["grouped", "portions"] as const)(
    "closes a %s bill whose every dish is taken off by one correction to zero, never abandoning it",
    async (shape) => {
      const p = await fixture(true, "hold", false, false, shape);
      await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
      const before = await snapshot(p);
      const [receipt] = before.sales.filter((sale) => sale.workingOrderId === p.billId);

      const answer = await post(p, await refunded(p));

      expect(answer).toEqual({
        status: 200,
        body: { state: "open", changedBillIds: [p.billId] },
      });
      await refundExcessAndClose(p, "26.00");
      const after = await snapshot(p);
      const filed = after.sales.filter((sale) => !before.sales.some((old) => old.id === sale.id));
      expect(filed).toHaveLength(1);
      expect(filed[0]).toMatchObject({ correctsSaleId: receipt!.id });
      expect(receipt!.total + filed[0]!.total).toBe(0);
      if (shape === "grouped") expect(after.lines).toHaveLength(0);
      else expect(after.lines.map((line) => line.lineTotal)).toEqual([0, 0, 0]);
      expect(after.bill[0]).toMatchObject({ status: "settled" });
      expect(after.party[0]?.state).toBe("open");
    },
  );

  it("leaves the full amount available for refund when the last dish comes off", async () => {
    const p = await fixture(true, "hold", false, false, "portions");
    await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });

    const answer = await post(p, await refunded(p));

    expect(answer).toEqual({
      status: 200,
      body: { state: "open", changedBillIds: [p.billId] },
    });
    await expectExcess(p, "26.00");
    expect((await snapshot(p)).party[0]?.state).toBe("open");
  });

  it("still refuses a closed bill paid over before the press, filing nothing", async () => {
    const p = await fixture(true, "hold");
    await letTheTillPrintReceipts({ db: venue.db, deviceId: venue.deviceId });
    const manager = venue.cookie.manager;
    const revision = async () =>
      (await venue.db.select().from(workingOrders).where(eq(workingOrders.id, p.billId)))[0]!
        .revision;
    const reopened = await send(
      venue.app,
      manager,
      "POST",
      `/api/working-orders/${p.billId}/reopen`,
      {
        expectedRevision: await revision(),
      },
    );
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const cancelled = await cancelItemHttp(venue.db, venue.app, manager, p.billId, 2);
    expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    const closed = await send(
      venue.app,
      manager,
      "POST",
      `/api/working-orders/${p.billId}/close-reopened`,
      { how: "print", expectedRevision: await revision() },
    );
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    const money = await inTx(venue, (tx) => closedBillMoney(tx, [p.billId]));
    expect(money.get(p.billId)?.owed).toBeLessThan(0);
    const [party] = await venue.db.select().from(parties).where(eq(parties.id, p.partyId));
    p.body.expectedPartyRevision = party!.revision;
    p.body.expectedEdits = [await inTx(venue, (tx) => readBillEditState(tx, p.billId))];
    p.lines = await rowsOf(venue, p.billId);
    const body = await refunded(p);
    const before = await snapshot(p);

    const answer = await post(p, body);

    expect(answer).toMatchObject({
      status: 409,
      body: { error: { code: "party.bill_outstanding" } },
    });
    expect(await snapshot(p)).toEqual(before);
  });
});
