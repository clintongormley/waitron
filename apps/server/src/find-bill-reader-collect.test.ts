import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { drawerOpens } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { SimulatorPaymentProvider } from "@waitron/payments";
import { mountTillApi } from "./till-api.js";
import { readFindBill } from "./find-bill-bills.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import {
  fiscalRecordCount,
  inTx,
  paymentRows,
  seatedWith,
  send,
  statusOf,
  takeCashContribution,
} from "./testing/bill-venue.js";
import { departed, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { partyRevision } from "./testing/party-close-fixture.js";

const DISHES = ["House salad", "Red wine bottle", "Croquettes"];

const store = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let venue: OrderVenue;
let simulator: Hono;
beforeEach(async () => {
  venue = await provisionOrderVenue(store.db);
  simulator = new Hono();
  mountTillApi(
    simulator,
    {
      admission: testTradingAdmission(),
      db: venue.db,
      backend: venue.backend,
      clock: venue.clock,
      cfg: venue.cfg,
      secureCookies: false,
      venueLocale: "es-ES",
      cardProvider: new SimulatorPaymentProvider(venue.db),
    },
    () => {},
  );
});

async function payCard(
  app: Hono,
  billId: string,
  applied: string,
  card: Record<string, unknown>,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const path = `/api/working-orders/${billId}/payments`;
  const body = await observedPaymentBody(venue.db, path, {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 1,
    method: "card",
    applied,
    tip: "0.00",
    ...card,
  });
  return send(app, venue.cookie, "POST", path, body);
}

const onReader = (billId: string, applied: string, simulationOutcome: "captured" | "declined") =>
  payCard(simulator, billId, applied, { entry: "reader", simulationOutcome });

const opensFor = (billPaymentId: string) =>
  inTx(venue, (tx) =>
    tx
      .select({ reason: drawerOpens.reason })
      .from(drawerOpens)
      .where(eq(drawerOpens.billPaymentId, billPaymentId)),
  );

function drawerJobCount(): number {
  const [row] = venue.db.all<{ count: number }>(
    sql`select count(*) as count from print_jobs where kind = 'drawer'`,
  );
  return row!.count;
}

describe("a reader card on a bill left unpaid", () => {
  it("settles the bill, files nothing and opens no drawer when captured", async () => {
    const left = await departed(venue, ...DISHES);
    const records = fiscalRecordCount(venue);
    const drawerJobs = drawerJobCount();

    const paid = await onReader(left.tabId, "52.00", "captured");

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await statusOf(venue, left.tabId)).toBe("settled");
    const rows = await paymentRows(venue, left.tabId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ method: "card", state: "received", applied: 5200 });
    expect(fiscalRecordCount(venue)).toBe(records);
    expect(await opensFor(rows[0]!.id)).toEqual([]);
    expect(drawerJobCount()).toBe(drawerJobs);
  });

  it("keeps the debt when a reader holds it and collection is unavailable", async () => {
    const { tabId } = await departed(venue, ...DISHES);
    const paid = await payCard(simulator, tabId, "52.00", {
      entry: "reader",
      simulationOutcome: "attempting",
    });
    expect(paid.json).toMatchObject({
      outcome: "timeout",
      balance: { reserved: "52.00", outstanding: "0.00" },
    });
    expect(await inTx(venue, (tx) => readFindBill(tx, tabId))).toMatchObject({
      collectionStatus: null,
      pendingReader: true,
      stillOwed: "52.00",
    });
  });

  it("leaves the bill owed when declined", async () => {
    const left = await departed(venue, ...DISHES);

    const paid = await onReader(left.tabId, "52.00", "declined");

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const rows = await paymentRows(venue, left.tabId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ state: "failed" });
    expect(await inTx(venue, (tx) => readFindBill(tx, left.tabId))).toMatchObject({
      stillOwed: "52.00",
      collectionStatus: "left_without_paying",
    });
    await takeCashContribution(venue, left.tabId, "20.00");
    expect(await inTx(venue, (tx) => readFindBill(tx, left.tabId))).toMatchObject({
      collectionStatus: "left_without_paying",
      state: "part-paid",
      paid: "20.00",
      stillOwed: "32.00",
    });
  });

  it("opens the drawer for a hand-keyed card on the same bill", async () => {
    const left = await departed(venue, ...DISHES);
    const drawerJobs = drawerJobCount();

    const paid = await payCard(venue.app, left.tabId, "52.00", { entry: "manual" });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const rows = await paymentRows(venue, left.tabId);
    expect(rows).toHaveLength(1);
    expect(await opensFor(rows[0]!.id)).toEqual([{ reason: "card_slip" }]);
    expect(drawerJobCount()).toBe(drawerJobs + 1);
  });

  it("settles a bill part paid in cash before it was left unpaid, filing nothing", async () => {
    const party = await seatedWith(venue, ...DISHES);
    await takeCashContribution(venue, party.tabId, "20.00");
    const departure = await send(
      venue.app,
      venue.supervisorTill,
      "POST",
      `/api/parties/${party.partyId}/unpaid-departure`,
      {
        billId: party.tabId,
        expectedPartyRevision: await partyRevision(store.db, party.partyId),
        reason: "Left without paying",
      },
    );
    expect(departure.status, JSON.stringify(departure.json)).toBe(200);
    expect(await inTx(venue, (tx) => readFindBill(tx, party.tabId))).toMatchObject({
      stillOwed: "32.00",
    });
    const records = fiscalRecordCount(venue);

    const paid = await onReader(party.tabId, "32.00", "captured");

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    expect(fiscalRecordCount(venue)).toBe(records);
  });
});
