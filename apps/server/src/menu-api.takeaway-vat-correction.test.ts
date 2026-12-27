import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import {
  activityLog,
  products,
  productTakeawayVatRates,
  readVenueClock,
  takeawayVatCorrections,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { closeOfDayConfig, issueBillAtClose } from "./close-of-day.js";
import { mountMenuApi } from "./menu-api.js";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  type BillVenue,
} from "./testing/bill-venue.js";
import { clockAtIso, filedFor } from "./testing/later-sale-date-fixture.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { serveSent } from "./testing/serve-line.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

// Europe/Madrid, UTC+1 in March, its business day turning over at 05:00.
const MON_2200 = "2026-03-16T21:00:00.000Z";
const WED_1100 = "2026-03-18T10:00:00.000Z";
const THU_0500 = "2026-03-19T04:00:00.000Z";
const THU_1200 = "2026-03-19T11:00:00.000Z";
const TODAY = "2026-03-18";
const PATH = "/management-api/products/takeaway-vat";

async function productNamed(venue: BillVenue, name: string): Promise<string> {
  const [row] = await inTx(venue, (tx) =>
    tx.select({ id: products.id }).from(products).where(eq(products.name, name)),
  );
  return row!.id;
}

async function onlyRate(venue: BillVenue, productId: string, rate: number): Promise<void> {
  await inTx(venue, async (tx) => {
    await tx
      .delete(productTakeawayVatRates)
      .where(eq(productTakeawayVatRates.productId, productId));
    await tx.insert(productTakeawayVatRates).values({ productId, startsOn: null, rate });
  });
}

async function schedule(venue: BillVenue, body: Record<string, unknown>, at = WED_1100) {
  const app = new Hono();
  mountMenuApi(
    app,
    { db: venue.db, clock: clockAtIso(at), clockUnconfirmed: () => false },
    () => {},
  );
  const session = await inTx(venue, (tx) =>
    startManagementSession(tx, { method: "password", personId: venue.adminId }),
  );
  return send(app, `${MANAGEMENT_COOKIE}=${session.token}`, "PUT", PATH, body);
}

async function rowsOf(venue: BillVenue, productId: string) {
  return (
    await venue.db
      .select({ startsOn: productTakeawayVatRates.startsOn, rate: productTakeawayVatRates.rate })
      .from(productTakeawayVatRates)
      .where(eq(productTakeawayVatRates.productId, productId))
      .orderBy(sql`${productTakeawayVatRates.startsOn} nulls first`)
  ).map((row) => [row.startsOn, row.rate]);
}

const corrections = (venue: BillVenue) =>
  venue.db.select().from(takeawayVatCorrections).orderBy(takeawayVatCorrections.productId);

const correctedActivity = (venue: BillVenue) =>
  venue.db
    .select({ subjectId: activityLog.subjectId, data: activityLog.data })
    .from(activityLog)
    .where(eq(activityLog.kind, "product.takeaway_vat_corrected"));

describe("recording a wrong takeaway VAT rate through the route", () => {
  it("answers one product's rates from today with the recording id, the row naming the signed-in person and the clock's instant", async () => {
    const venue = await provisionBillVenue(suite.db);
    const croquettes = await productNamed(venue, "Croquettes");
    await onlyRate(venue, croquettes, 1000);

    const answer = await schedule(venue, {
      productIds: [croquettes],
      rate: "21.00",
      from: "2026-03-16",
      correction: true,
    });

    expect(answer.status).toBe(200);
    const [row] = await corrections(venue);
    expect(answer.json).toEqual({
      takeawayVatRate: "21.00",
      takeawayVatRateWas: "21.00",
      takeawayVatChanges: [],
      recordingId: row!.recordingId,
    });
    expect(row).toMatchObject({
      productId: croquettes,
      startsOn: "2026-03-16",
      rate: 2100,
      recordedOn: TODAY,
      recordedAt: WED_1100,
      recordedBy: venue.adminId,
    });
    expect(await rowsOf(venue, croquettes)).toEqual([
      [null, 1000],
      [TODAY, 2100],
    ]);
  });

  it("answers many products with their recording id, and 204 when nothing is recorded", async () => {
    const venue = await provisionBillVenue(suite.db);
    const ids = [await productNamed(venue, "Croquettes"), await productNamed(venue, "Octopus")];

    const recorded = await schedule(venue, {
      productIds: ids,
      rate: "21.00",
      from: "2026-03-16",
      correction: true,
    });
    expect(recorded.status).toBe(200);
    const rows = await corrections(venue);
    expect(rows.map((row) => row.productId).sort()).toEqual([...ids].sort());
    expect(recorded.json).toEqual({ recordingId: rows[0]!.recordingId });

    const later = await schedule(venue, { productIds: ids, rate: "4.00", from: "2026-04-01" });
    expect(later.status).toBe(204);
    expect(await corrections(venue)).toHaveLength(2);
  });

  it("answers a save sent again after a lost answer with the recording it already made, writing no second one", async () => {
    const venue = await provisionBillVenue(suite.db);
    const ids = [await productNamed(venue, "Croquettes"), await productNamed(venue, "Octopus")];
    const request = { productIds: ids, rate: "21.00", from: "2026-03-16", correction: true };

    const first = await schedule(venue, request);
    const rows = await corrections(venue);
    const activity = await correctedActivity(venue);
    const again = await schedule(venue, request);

    expect([first.status, again.status]).toEqual([200, 200]);
    expect(again.json).toEqual(first.json);
    expect(await corrections(venue)).toEqual(rows);
    expect(rows).toHaveLength(2);
    expect(await correctedActivity(venue)).toEqual(activity);
    expect(activity).toHaveLength(2);
  });

  it.each([
    ["another rate", { rate: "4.00" }, WED_1100],
    ["another first day", { from: "2026-03-15" }, WED_1100],
    ["another set of products", { products: ["Croquettes"] }, WED_1100],
    ["the same request on the next day", {}, THU_1200],
  ])("records a second correction for %s", async (_, change, at) => {
    const venue = await provisionBillVenue(suite.db);
    const named = async (names: readonly string[]) =>
      Promise.all(names.map((name) => productNamed(venue, name)));
    const { products: names, ...body } = { products: ["Croquettes", "Octopus"], ...change };
    const first = await schedule(venue, {
      productIds: await named(["Croquettes", "Octopus"]),
      rate: "21.00",
      from: "2026-03-16",
      correction: true,
    });
    const second = await schedule(
      venue,
      {
        productIds: await named(names),
        rate: "21.00",
        from: "2026-03-16",
        correction: true,
        ...body,
      },
      at,
    );

    expect([first.status, second.status]).toEqual([200, 200]);
    const firstId = (first.json as { recordingId: string }).recordingId;
    const secondId = (second.json as { recordingId: string }).recordingId;
    expect(secondId).not.toBe(firstId);
    const recorded = await corrections(venue);
    expect(recorded.filter((row) => row.recordingId === secondId)).toHaveLength(names.length);
    expect(recorded).toHaveLength(2 + names.length);
  });

  it("records a correction sent with the rate the editor showed, without comparing it", async () => {
    const venue = await provisionBillVenue(suite.db);
    const croquettes = await productNamed(venue, "Croquettes");
    await onlyRate(venue, croquettes, 1000);

    const answer = await schedule(venue, {
      productIds: [croquettes],
      rate: "21.00",
      from: "2026-03-16",
      seen: "4.00",
      correction: true,
    });

    expect(answer.status).toBe(200);
    expect(await corrections(venue)).toHaveLength(1);
  });

  it.each([
    ["a past day with correction null", "2026-03-16", null, "correction"],
    ["a past day with correction 'true'", "2026-03-16", "true", "correction"],
    ["a past day with correction 1", "2026-03-16", 1, "correction"],
    ["a past day with correction 'false'", "2026-03-16", "false", "correction"],
    ["a past day with correction 0", "2026-03-16", 0, "correction"],
  ])("refuses %s as an invalid request, writing nothing", async (_, from, correction, field) => {
    const venue = await provisionBillVenue(suite.db);
    const croquettes = await productNamed(venue, "Croquettes");
    const before = await rowsOf(venue, croquettes);

    const refused = await schedule(venue, {
      productIds: [croquettes],
      rate: "21.00",
      from,
      correction,
    });

    expect(refused.status).toBe(400);
    expect(refused.json).toEqual({ code: "management.request_invalid", params: { field } });
    expect(await rowsOf(venue, croquettes)).toEqual(before);
    expect(await corrections(venue)).toEqual([]);
  });

  it.each([
    ["a past day with correction false", "2026-03-16", { correction: false }],
    ["a past day without correction", "2026-03-16", {}],
    ["today with correction true", TODAY, { correction: true }],
  ])("refuses %s on the day field, writing nothing", async (_, from, extra) => {
    const venue = await provisionBillVenue(suite.db);
    const croquettes = await productNamed(venue, "Croquettes");
    const before = await rowsOf(venue, croquettes);

    const refused = await schedule(venue, {
      productIds: [croquettes],
      rate: "21.00",
      from,
      ...extra,
    });

    expect(refused.status).toBe(400);
    expect(refused.json).toMatchObject({
      code: "product.invalid",
      params: { field: "takeawayVatFrom" },
    });
    expect(await rowsOf(venue, croquettes)).toEqual(before);
    expect(await corrections(venue)).toEqual([]);
  });
});

describe("a takeaway meal of yesterday issued after today's correction", () => {
  it("keeps yesterday's rate", async () => {
    const venue = await provisionBillVenue(suite.db);
    const croquettes = await productNamed(venue, "Croquettes");
    await onlyRate(venue, croquettes, 400);
    const { tabId } = await seatedWith(venue);
    await inTx(venue, async (tx) => {
      await tx
        .update(workingOrders)
        .set({ dining: "takeaway", openedAt: MON_2200, trustedOpenedAt: MON_2200 })
        .where(eq(workingOrders.id, tabId));
      await addTabRound(tx, venue.cfg, tabId, [
        { menuItemId: venue.offerFor("Croquettes"), quantity: "1" },
      ]);
    });

    const corrected = await schedule(venue, {
      productIds: [croquettes],
      rate: "21.00",
      from: "2026-03-16",
      correction: true,
    });
    expect(corrected.status).toBe(200);

    serveSent(venue, tabId);
    const outcome = await withTransaction(venue.db, async (tx) =>
      issueBillAtClose(
        tx,
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: clockAtIso(THU_1200),
        },
        closeOfDayConfig(venue.cfg),
        tabId,
        { dayStartedAt: new Date(THU_0500), venueClock: await readVenueClock(tx) },
      ),
    );

    expect(outcome.kind).toBe("issued");
    const { supplyDay, rates } = await filedFor(venue, tabId);
    expect(supplyDay).toBe("2026-03-17");
    expect(rates).toEqual([400]);
  });
});
