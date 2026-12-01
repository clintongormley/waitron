import { describe, expect, it } from "vitest";
import { asc, eq } from "drizzle-orm";
import {
  activityLog,
  CORE_MIGRATIONS,
  products,
  productTakeawayVatRates,
  takeawayVatCorrections,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import {
  seedPerson,
  seedTakeawayVatRate,
  seedTaxpayer,
  seedVenueSettings,
} from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readTakeawayVatSchedules, scheduleTakeawayVatRates } from "./takeaway-vat-rates.js";
import { rateOn } from "@waitron/shared";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const app = <T>(action: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, action);

const TODAY = "2026-11-29";
const AT = new Date("2026-11-29T10:15:30.123Z");

async function spanishVenue(): Promise<void> {
  await seedTaxpayer(suite.db);
  await seedVenueSettings(suite.db, { fiscalTerritory: "ES-common" });
}

async function product(parentId: string | null = null): Promise<string> {
  const values = parentId === null ? { name: "Wine", unitPrice: 300 } : { name: "Large", parentId };
  return (await suite.db.insert(products).values(values).returning({ id: products.id }))[0]!.id;
}

function correct(
  ids: string[],
  from: string,
  rate: string,
  personId: string,
  extra: { seen?: string | null; correction?: boolean } = {},
  tx?: Transaction,
) {
  const write = (t: Transaction) =>
    scheduleTakeawayVatRates(t, ids, from, rate, {
      today: TODAY,
      personId,
      at: AT,
      correction: true,
      ...extra,
    });
  return tx === undefined ? app(write) : write(tx);
}

/** What a refused call left in its own transaction: a refusal through `app` rolls back, which
 * would hide a write made before the check. */
async function writtenIn(tx: Transaction, productId: string) {
  return {
    rates: await rowsOf(productId, tx),
    corrections: await corrections(tx),
    activity: await tx
      .select({ id: activityLog.id })
      .from(activityLog)
      .where(eq(activityLog.kind, "product.takeaway_vat_corrected")),
  };
}

async function rowsOf(productId: string, db: Database | Transaction = suite.db) {
  return db
    .select({ startsOn: productTakeawayVatRates.startsOn, rate: productTakeawayVatRates.rate })
    .from(productTakeawayVatRates)
    .where(eq(productTakeawayVatRates.productId, productId))
    .orderBy(asc(productTakeawayVatRates.startsOn));
}

async function corrections(db: Database | Transaction = suite.db) {
  return db
    .select({
      recordingId: takeawayVatCorrections.recordingId,
      productId: takeawayVatCorrections.productId,
      startsOn: takeawayVatCorrections.startsOn,
      rate: takeawayVatCorrections.rate,
      recordedOn: takeawayVatCorrections.recordedOn,
      recordedAt: takeawayVatCorrections.recordedAt,
      recordedBy: takeawayVatCorrections.recordedBy,
    })
    .from(takeawayVatCorrections);
}

describe("scheduleTakeawayVatRates with a day before today", () => {
  it("writes the rate from today, so the days up to yesterday keep the rate they had", async () => {
    await spanishVenue();
    const id = await product();
    const person = await seedPerson(suite.db);
    await seedTakeawayVatRate(suite.db, id, { rate: 1000 });
    const recordingId = await correct([id], "2026-09-15", "21.00", person);
    expect(recordingId).toEqual(expect.any(String));
    const schedule = (await app((tx) => readTakeawayVatSchedules(tx, [id]))).get(id)!;
    expect(rateOn(schedule, "2026-09-15")).toBe("10.00");
    expect(rateOn(schedule, "2026-11-28")).toBe("10.00");
    expect(rateOn(schedule, TODAY)).toBe("21.00");
    expect(await rowsOf(id)).toEqual([
      { startsOn: null, rate: 1000 },
      { startsOn: TODAY, rate: 2100 },
    ]);
  });

  it("saves a correction from an existing row's start and leaves that row as it was", async () => {
    await spanishVenue();
    const id = await product();
    const person = await seedPerson(suite.db);
    await seedTakeawayVatRate(suite.db, id, { rate: 2100 });
    await seedTakeawayVatRate(suite.db, id, { startsOn: "2026-10-01", rate: 1000 });
    await correct([id], "2026-10-01", "21.00", person);
    expect(await rowsOf(id)).toEqual([
      { startsOn: null, rate: 2100 },
      { startsOn: "2026-10-01", rate: 1000 },
      { startsOn: TODAY, rate: 2100 },
    ]);
    expect(await corrections()).toMatchObject([{ productId: id, startsOn: "2026-10-01" }]);
  });

  it("records the product and every variant following it, deleted or not, but not a variant with its own rate", async () => {
    await spanishVenue();
    const parent = await product();
    const following = await product(parent);
    const deletedFollowing = await product(parent);
    const own = await product(parent);
    const person = await seedPerson(suite.db);
    await seedTakeawayVatRate(suite.db, parent, { rate: 1000 });
    await seedTakeawayVatRate(suite.db, own, { rate: 1000 });
    await suite.db.update(products).set({ active: false }).where(eq(products.id, deletedFollowing));
    const recordingId = await correct([parent], "2026-09-15", "21.00", person);
    const rows = await corrections();
    const recorded = {
      recordingId,
      startsOn: "2026-09-15",
      rate: 2100,
      recordedOn: TODAY,
      recordedAt: AT.toISOString(),
      recordedBy: person,
    };
    expect(rows).toHaveLength(3);
    expect(rows).toEqual(
      expect.arrayContaining([
        { ...recorded, productId: parent },
        { ...recorded, productId: following },
        { ...recorded, productId: deletedFollowing },
      ]),
    );
    expect(await rowsOf(own)).toEqual([{ startsOn: null, rate: 1000 }]);
  });

  it("writes one activity entry per recorded row, naming the person by id", async () => {
    await spanishVenue();
    const parent = await product();
    const following = await product(parent);
    const person = await seedPerson(suite.db);
    await seedTakeawayVatRate(suite.db, parent, { rate: 1000 });
    const recordingId = await correct([parent], "2026-09-15", "21.00", person);
    const entries = await suite.db
      .select({
        kind: activityLog.kind,
        subjectKind: activityLog.subjectKind,
        subjectId: activityLog.subjectId,
        personId: activityLog.personId,
        data: activityLog.data,
        at: activityLog.at,
      })
      .from(activityLog)
      .where(eq(activityLog.kind, "product.takeaway_vat_corrected"));
    const entry = {
      kind: "product.takeaway_vat_corrected",
      subjectKind: "product",
      personId: person,
      data: { from: "2026-09-15", rate: "21.00", recordingId },
      at: AT,
    };
    expect(entries).toHaveLength(2);
    expect(entries).toEqual(
      expect.arrayContaining([
        { ...entry, subjectId: parent },
        { ...entry, subjectId: following },
      ]),
    );
  });

  it("does not compare seen with a past day, and still refuses a variant following its product", async () => {
    await spanishVenue();
    const parent = await product();
    const following = await product(parent);
    const person = await seedPerson(suite.db);
    await seedTakeawayVatRate(suite.db, parent, { rate: 1000 });
    await expect(
      correct([parent], "2026-09-15", "21.00", person, { seen: "4.00" }),
    ).resolves.toEqual(expect.any(String));
    await expect(correct([following], "2026-09-15", "4.00", person)).rejects.toMatchObject({
      code: "product.invalid",
      params: { field: "productIds" },
    });
    await expect(
      correct([parent], TODAY, "4.00", person, { seen: null, correction: false }),
    ).rejects.toMatchObject({
      code: "product.invalid",
      params: { field: "takeawayVatFrom" },
    });
  });

  it("refuses a day before today that is not a correction, writing nothing", async () => {
    await spanishVenue();
    const id = await product();
    const person = await seedPerson(suite.db);
    await seedTakeawayVatRate(suite.db, id, { rate: 1000 });
    const left = await app(async (tx) => {
      await expect(
        correct([id], "2026-11-28", "21.00", person, { correction: false }, tx),
      ).rejects.toMatchObject({ code: "product.invalid", params: { field: "takeawayVatFrom" } });
      return writtenIn(tx, id);
    });
    expect(left).toEqual({
      rates: [{ startsOn: null, rate: 1000 }],
      corrections: [],
      activity: [],
    });
  });

  it("refuses a correction from today or a later day, writing nothing", async () => {
    await spanishVenue();
    const id = await product();
    const person = await seedPerson(suite.db);
    await seedTakeawayVatRate(suite.db, id, { rate: 1000 });
    for (const from of [TODAY, "2026-12-05"]) {
      const left = await app(async (tx) => {
        await expect(correct([id], from, "21.00", person, {}, tx)).rejects.toMatchObject({
          code: "product.invalid",
          params: { field: "takeawayVatFrom" },
        });
        return writtenIn(tx, id);
      });
      expect(left).toEqual({
        rates: [{ startsOn: null, rate: 1000 }],
        corrections: [],
        activity: [],
      });
    }
  });

  it("records nothing for today or a later day that is not a correction", async () => {
    await spanishVenue();
    const id = await product();
    const person = await seedPerson(suite.db);
    await seedTakeawayVatRate(suite.db, id, { rate: 1000 });
    expect(await correct([id], TODAY, "21.00", person, { correction: false })).toBeNull();
    expect(await correct([id], "2026-12-05", "4.00", person, { correction: false })).toBeNull();
    expect(await corrections()).toEqual([]);
    expect(
      await suite.db
        .select()
        .from(activityLog)
        .where(eq(activityLog.kind, "product.takeaway_vat_corrected")),
    ).toEqual([]);
  });
});
