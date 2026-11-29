import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { vatRatesFor } from "@waitron/country-packs";
import {
  CORE_MIGRATIONS,
  products,
  productTakeawayVatRates,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import {
  seedTakeawayVatRate,
  seedTaxpayer,
  seedVenue,
  seedVenueSettings,
} from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  dineInVatRateAt,
  followParentTakeawayVatRate,
  readTakeawayVatSchedules,
  readVenueVatRates,
  setTakeawayVatRate,
  setTakeawayVatRateFrom,
} from "./takeaway-vat-rates.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const app = <T>(action: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, action);

async function spanishVenue(): Promise<void> {
  await seedTaxpayer(suite.db);
  await seedVenueSettings(suite.db, { fiscalTerritory: "ES-common" });
}

async function product(parentId: string | null = null): Promise<string> {
  const values = parentId === null ? { name: "Soup", unitPrice: 100 } : { name: "Large", parentId };
  return (await suite.db.insert(products).values(values).returning({ id: products.id }))[0]!.id;
}

/** Pass the refusing call's own transaction: a refusal through `app` rolls back, which would hide a
 * delete that ran before the check. */
async function rowsOf(productId: string, db: Database | Transaction = suite.db) {
  return db
    .select({ startsOn: productTakeawayVatRates.startsOn, rate: productTakeawayVatRates.rate })
    .from(productTakeawayVatRates)
    .where(eq(productTakeawayVatRates.productId, productId))
    .orderBy(productTakeawayVatRates.startsOn);
}

describe("readVenueVatRates", () => {
  it("gives a Spanish venue its area's rates from the packs", async () => {
    await spanishVenue();
    expect(await app((tx) => readVenueVatRates(tx))).toEqual(vatRatesFor("ES", "ES-common"));
  });

  it("refuses a venue with no taxpayer", async () => {
    await seedVenueSettings(suite.db, { fiscalTerritory: "ES-common" });
    await expect(app((tx) => readVenueVatRates(tx))).rejects.toMatchObject({
      code: "vat_rate.area_unsupported",
      params: { country: null, territory: "ES-common" },
    });
  });

  it("refuses an area the packs list no rates for", async () => {
    await seedTaxpayer(suite.db);
    await seedVenueSettings(suite.db, { fiscalTerritory: "ES-nowhere" });
    await expect(app((tx) => readVenueVatRates(tx))).rejects.toMatchObject({
      code: "vat_rate.area_unsupported",
      params: { country: "ES", territory: "ES-nowhere" },
    });
  });
});

describe("dineInVatRateAt", () => {
  it("gives the dine-in rate in force on the venue's date, at two places", async () => {
    await seedVenue(suite.db);
    const area = vatRatesFor("ES", "ES-common")!;
    expect(await app((tx) => dineInVatRateAt(tx, area, new Date()))).toBe("10.00");
    const dated = {
      ...area,
      dineIn: [
        { from: null, rate: "10.00" },
        { from: "2000-01-01", rate: "7.5" },
        { from: "9999-01-01", rate: "21.00" },
      ],
    };
    expect(await app((tx) => dineInVatRateAt(tx, dated, new Date()))).toBe("7.50");
  });

  it("reads the venue's date at the instant given, in the venue's zone, not at the process's Date", async () => {
    await seedVenue(suite.db, { timeZone: "Europe/Madrid" });
    const dated = {
      ...vatRatesFor("ES", "ES-common")!,
      dineIn: [
        { from: null, rate: "10.00" },
        { from: "2031-01-01", rate: "4.00" },
        { from: "2032-01-01", rate: "21.00" },
      ],
    };
    // Still 2030 in UTC, already 2031 in Madrid.
    const at = new Date("2030-12-31T23:30:00.000Z");
    expect(await app((tx) => dineInVatRateAt(tx, dated, at))).toBe("4.00");
  });

  it("reads the venue's date only for a dated list, so a broken saved zone refuses only that", async () => {
    await seedVenue(suite.db);
    await suite.db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"Invalid/Zone"}) where module = 'business_day'`,
    );
    const area = vatRatesFor("ES", "ES-common")!;
    expect(await app((tx) => dineInVatRateAt(tx, area, new Date()))).toBe("10.00");
    const dated = {
      ...area,
      dineIn: [
        { from: null, rate: "10.00" },
        { from: "2000-01-01", rate: "7.5" },
      ],
    };
    await expect(app((tx) => dineInVatRateAt(tx, dated, new Date()))).rejects.toMatchObject({
      code: "venue.time_zone_invalid",
    });
  });
});

describe("setTakeawayVatRate", () => {
  it("stores a pickable rate in basis points", async () => {
    await spanishVenue();
    const id = await product();
    await app((tx) => setTakeawayVatRate(tx, id, "21.00"));
    expect(await rowsOf(id)).toEqual([{ startsOn: null, rate: 2100 }]);
  });

  it("refuses a rate outside the pick list, accepted or not, before deleting the rows", async () => {
    await spanishVenue();
    const id = await product();
    await seedTakeawayVatRate(suite.db, id);
    const left = await app(async (tx) => {
      for (const rate of ["5.00", "7.50", "3.00", "21"]) {
        await expect(setTakeawayVatRate(tx, id, rate)).rejects.toMatchObject({
          code: "product.invalid",
          params: { field: "takeawayVatRate" },
        });
      }
      return rowsOf(id, tx);
    });
    expect(left).toEqual([{ startsOn: null, rate: 1000 }]);
  });

  it("replaces a list holding a dated row with exactly one first row", async () => {
    await spanishVenue();
    const id = await product();
    await seedTakeawayVatRate(suite.db, id);
    await seedTakeawayVatRate(suite.db, id, { startsOn: "2027-01-01", rate: 2100 });
    await app((tx) => setTakeawayVatRate(tx, id, "4.00"));
    expect(await rowsOf(id)).toEqual([{ startsOn: null, rate: 400 }]);
  });

  it("clears a variant's rows with null and refuses null on a top-level product", async () => {
    await spanishVenue();
    const parent = await product();
    const variant = await product(parent);
    await seedTakeawayVatRate(suite.db, parent);
    await seedTakeawayVatRate(suite.db, variant, { rate: 2100 });
    await app((tx) => setTakeawayVatRate(tx, variant, null));
    expect(await rowsOf(variant)).toEqual([]);
    const parentLeft = await app(async (tx) => {
      await expect(setTakeawayVatRate(tx, parent, null)).rejects.toMatchObject({
        code: "product.invalid",
        params: { field: "takeawayVatRate" },
      });
      return rowsOf(parent, tx);
    });
    expect(parentLeft).toEqual([{ startsOn: null, rate: 1000 }]);
  });

  it("checks against the area's rates a caller hands in, without reading the area", async () => {
    await seedVenueSettings(suite.db, { fiscalTerritory: "ES-common" });
    const id = await product();
    const rates = {
      dineIn: [{ from: null, rate: "10.00" }],
      pickable: ["5.00"],
      defaultTakeaway: "5.00",
    };
    await app((tx) => setTakeawayVatRate(tx, id, "5.00", rates));
    expect(await rowsOf(id)).toEqual([{ startsOn: null, rate: 500 }]);
    await expect(app((tx) => setTakeawayVatRate(tx, id, "10.00", rates))).rejects.toMatchObject({
      code: "product.invalid",
      params: { field: "takeawayVatRate" },
    });
  });

  it("refuses a product that does not exist", async () => {
    await spanishVenue();
    await expect(
      app((tx) => setTakeawayVatRate(tx, "no-such-product", "10.00")),
    ).rejects.toMatchObject({
      code: "product.not_found",
      params: { productId: "no-such-product" },
    });
  });
});

const MONDAY = "2026-03-16";
const TUESDAY = "2026-03-17";
const WEDNESDAY = "2026-03-18";
const FAR_OFF = "2999-01-01";
const IMPOSSIBLE_DAYS = ["2026-02-30", "2026-13-01"];

describe("setTakeawayVatRateFrom", () => {
  it("writes one row from the day, replaces it the same day, and removes it when back to the day before's rate", async () => {
    await spanishVenue();
    const id = await product();
    await seedTakeawayVatRate(suite.db, id);
    await app((tx) => setTakeawayVatRateFrom(tx, id, TUESDAY, "4.00"));
    expect(await rowsOf(id)).toEqual([
      { startsOn: null, rate: 1000 },
      { startsOn: TUESDAY, rate: 400 },
    ]);
    await app((tx) => setTakeawayVatRateFrom(tx, id, TUESDAY, "21.00"));
    expect(await rowsOf(id)).toEqual([
      { startsOn: null, rate: 1000 },
      { startsOn: TUESDAY, rate: 2100 },
    ]);
    await app((tx) => setTakeawayVatRateFrom(tx, id, TUESDAY, "10.00"));
    expect(await rowsOf(id)).toEqual([{ startsOn: null, rate: 1000 }]);
  });

  it("leaves a row scheduled after the day alone", async () => {
    await spanishVenue();
    const id = await product();
    await seedTakeawayVatRate(suite.db, id);
    await seedTakeawayVatRate(suite.db, id, { startsOn: FAR_OFF, rate: 2100 });
    await app((tx) => setTakeawayVatRateFrom(tx, id, TUESDAY, "4.00"));
    expect(await rowsOf(id)).toEqual([
      { startsOn: null, rate: 1000 },
      { startsOn: TUESDAY, rate: 400 },
      { startsOn: FAR_OFF, rate: 2100 },
    ]);
  });

  it("refuses a rate outside the pick list and writes nothing", async () => {
    await spanishVenue();
    const parent = await product();
    const variant = await product(parent);
    await seedTakeawayVatRate(suite.db, parent);
    const left = await app(async (tx) => {
      for (const id of [parent, variant]) {
        await expect(setTakeawayVatRateFrom(tx, id, TUESDAY, "7.50")).rejects.toMatchObject({
          code: "product.invalid",
          params: { field: "takeawayVatRate" },
        });
      }
      return [await rowsOf(parent, tx), await rowsOf(variant, tx)];
    });
    expect(left).toEqual([[{ startsOn: null, rate: 1000 }], []]);
  });

  it("checks against the area's rates a caller hands in", async () => {
    await seedVenueSettings(suite.db, { fiscalTerritory: "ES-common" });
    const id = await product();
    await seedTakeawayVatRate(suite.db, id, { rate: 500 });
    const rates = {
      dineIn: [{ from: null, rate: "10.00" }],
      pickable: ["5.00", "6.00"],
      defaultTakeaway: "5.00",
    };
    await app((tx) => setTakeawayVatRateFrom(tx, id, TUESDAY, "6.00", rates));
    expect(await rowsOf(id)).toEqual([
      { startsOn: null, rate: 500 },
      { startsOn: TUESDAY, rate: 600 },
    ]);
  });

  it("gives a variant following its parent the parent's earlier rows and its own from the day", async () => {
    await spanishVenue();
    const parent = await product();
    const variant = await product(parent);
    await seedTakeawayVatRate(suite.db, parent);
    await seedTakeawayVatRate(suite.db, parent, { startsOn: MONDAY, rate: 400 });
    await seedTakeawayVatRate(suite.db, parent, { startsOn: FAR_OFF, rate: 2100 });
    await app((tx) => setTakeawayVatRateFrom(tx, variant, TUESDAY, "21.00"));
    expect(await rowsOf(variant)).toEqual([
      { startsOn: null, rate: 1000 },
      { startsOn: MONDAY, rate: 400 },
      { startsOn: TUESDAY, rate: 2100 },
    ]);
  });

  it("starts a product, or a variant of one, with no rows at all from the beginning of time", async () => {
    await spanishVenue();
    const id = await product();
    const variant = await product(id);
    await app((tx) => setTakeawayVatRateFrom(tx, variant, TUESDAY, "4.00"));
    expect(await rowsOf(variant)).toEqual([{ startsOn: null, rate: 400 }]);
    await app((tx) => setTakeawayVatRateFrom(tx, id, TUESDAY, "21.00"));
    expect(await rowsOf(id)).toEqual([{ startsOn: null, rate: 2100 }]);
  });

  it("refuses a day that is not on the calendar and writes nothing", async () => {
    await spanishVenue();
    const parent = await product();
    const variant = await product(parent);
    await seedTakeawayVatRate(suite.db, parent);
    const left = await app(async (tx) => {
      for (const id of [parent, variant]) {
        for (const day of IMPOSSIBLE_DAYS) {
          await expect(setTakeawayVatRateFrom(tx, id, day, "4.00")).rejects.toMatchObject({
            code: "product.invalid",
            params: { field: "takeawayVatFrom" },
          });
        }
      }
      return [await rowsOf(parent, tx), await rowsOf(variant, tx)];
    });
    expect(left).toEqual([[{ startsOn: null, rate: 1000 }], []]);
  });

  it("refuses a product that does not exist", async () => {
    await spanishVenue();
    await expect(
      app((tx) => setTakeawayVatRateFrom(tx, "no-such-product", TUESDAY, "10.00")),
    ).rejects.toMatchObject({
      code: "product.not_found",
      params: { productId: "no-such-product" },
    });
  });
});

describe("followParentTakeawayVatRate", () => {
  async function variantAtOwnRate(): Promise<{ parent: string; variant: string }> {
    await spanishVenue();
    const parent = await product();
    const variant = await product(parent);
    await seedTakeawayVatRate(suite.db, parent);
    await seedTakeawayVatRate(suite.db, parent, { startsOn: MONDAY, rate: 400 });
    await app((tx) => setTakeawayVatRateFrom(tx, variant, TUESDAY, "21.00"));
    return { parent, variant };
  }

  it("deletes the variant's rows on the day its own rate was set", async () => {
    const { variant } = await variantAtOwnRate();
    await app((tx) => followParentTakeawayVatRate(tx, variant, TUESDAY));
    expect(await rowsOf(variant)).toEqual([]);
  });

  it("refuses once the variant's own rate differed from its parent's on an earlier day, rows unchanged", async () => {
    const { variant } = await variantAtOwnRate();
    const left = await app(async (tx) => {
      await expect(followParentTakeawayVatRate(tx, variant, WEDNESDAY)).rejects.toMatchObject({
        code: "product.takeaway_vat_history",
        params: {
          productId: variant,
          field: "takeawayVatRate",
          reason: "own_rate_before_today",
          productRate: "4.00",
        },
      });
      return rowsOf(variant, tx);
    });
    expect(left).toEqual([
      { startsOn: null, rate: 1000 },
      { startsOn: MONDAY, rate: 400 },
      { startsOn: TUESDAY, rate: 2100 },
    ]);
  });

  it("refuses a variant whose first row differs from its parent's", async () => {
    await spanishVenue();
    const parent = await product();
    const variant = await product(parent);
    await seedTakeawayVatRate(suite.db, parent);
    await seedTakeawayVatRate(suite.db, variant, { rate: 2100 });
    await seedTakeawayVatRate(suite.db, variant, { startsOn: MONDAY, rate: 1000 });
    await expect(
      app((tx) => followParentTakeawayVatRate(tx, variant, WEDNESDAY)),
    ).rejects.toMatchObject({
      code: "product.takeaway_vat_history",
      params: { reason: "own_rate_before_today", productRate: "10.00" },
    });
  });

  it("refuses a variant holding a scheduled change even when its earlier days match, and keeps the row", async () => {
    await spanishVenue();
    const parent = await product();
    const variant = await product(parent);
    await seedTakeawayVatRate(suite.db, parent);
    await seedTakeawayVatRate(suite.db, parent, { startsOn: MONDAY, rate: 400 });
    await seedTakeawayVatRate(suite.db, variant);
    await seedTakeawayVatRate(suite.db, variant, { startsOn: MONDAY, rate: 400 });
    await seedTakeawayVatRate(suite.db, variant, { startsOn: FAR_OFF, rate: 2100 });
    const left = await app(async (tx) => {
      await expect(followParentTakeawayVatRate(tx, variant, WEDNESDAY)).rejects.toMatchObject({
        code: "product.takeaway_vat_history",
        params: {
          productId: variant,
          field: "takeawayVatRate",
          reason: "scheduled_changes",
          productRate: "4.00",
        },
      });
      return rowsOf(variant, tx);
    });
    expect(left).toContainEqual({ startsOn: FAR_OFF, rate: 2100 });
    expect(left).toHaveLength(3);
  });

  it("follows again when the variant's rows match its parent's on every earlier day and none come later", async () => {
    await spanishVenue();
    const parent = await product();
    const variant = await product(parent);
    await seedTakeawayVatRate(suite.db, parent);
    await seedTakeawayVatRate(suite.db, parent, { startsOn: MONDAY, rate: 400 });
    await seedTakeawayVatRate(suite.db, variant);
    await seedTakeawayVatRate(suite.db, variant, { startsOn: MONDAY, rate: 400 });
    await app((tx) => followParentTakeawayVatRate(tx, variant, WEDNESDAY));
    expect(await rowsOf(variant)).toEqual([]);
  });

  it("leaves a variant already following its parent as it is", async () => {
    await spanishVenue();
    const parent = await product();
    const variant = await product(parent);
    await seedTakeawayVatRate(suite.db, parent);
    await app((tx) => followParentTakeawayVatRate(tx, variant, WEDNESDAY));
    expect(await rowsOf(variant)).toEqual([]);
  });

  it("refuses a day that is not on the calendar and keeps the variant's rows", async () => {
    await spanishVenue();
    const parent = await product();
    const variant = await product(parent);
    await seedTakeawayVatRate(suite.db, parent);
    await seedTakeawayVatRate(suite.db, variant);
    const left = await app(async (tx) => {
      for (const day of IMPOSSIBLE_DAYS) {
        await expect(followParentTakeawayVatRate(tx, variant, day)).rejects.toMatchObject({
          code: "product.invalid",
          params: { field: "takeawayVatFrom" },
        });
      }
      return rowsOf(variant, tx);
    });
    expect(left).toEqual([{ startsOn: null, rate: 1000 }]);
  });

  it("refuses to follow a product with no rate and keeps the variant's rows", async () => {
    await spanishVenue();
    const parent = await product();
    const variant = await product(parent);
    await seedTakeawayVatRate(suite.db, variant);
    const left = await app(async (tx) => {
      await expect(followParentTakeawayVatRate(tx, variant, WEDNESDAY)).rejects.toMatchObject({
        code: "product.invalid",
        params: { field: "takeawayVatRate" },
      });
      return rowsOf(variant, tx);
    });
    expect(left).toEqual([{ startsOn: null, rate: 1000 }]);
  });

  it("refuses a top-level product and one that does not exist", async () => {
    await spanishVenue();
    const parent = await product();
    await seedTakeawayVatRate(suite.db, parent);
    await expect(
      app((tx) => followParentTakeawayVatRate(tx, parent, WEDNESDAY)),
    ).rejects.toMatchObject({ code: "product.invalid", params: { field: "takeawayVatRate" } });
    await expect(
      app((tx) => followParentTakeawayVatRate(tx, "no-such-product", WEDNESDAY)),
    ).rejects.toMatchObject({
      code: "product.not_found",
      params: { productId: "no-such-product" },
    });
  });
});

describe("readTakeawayVatSchedules", () => {
  it("reads a stored rate back at two places, oldest first", async () => {
    const id = await product();
    await seedTakeawayVatRate(suite.db, id, { startsOn: "2027-01-01", rate: 2100 });
    await seedTakeawayVatRate(suite.db, id, { rate: 750 });
    const schedules = await app((tx) => readTakeawayVatSchedules(tx, [id]));
    expect(schedules.get(id)).toEqual([
      { from: null, rate: "7.50" },
      { from: "2027-01-01", rate: "21.00" },
    ]);
  });

  it("gives a variant without rows its parent's, and one with rows its own", async () => {
    const parent = await product();
    const plain = await product(parent);
    const own = await product(parent);
    await seedTakeawayVatRate(suite.db, parent);
    await seedTakeawayVatRate(suite.db, own, { rate: 2100 });
    const schedules = await app((tx) => readTakeawayVatSchedules(tx, [plain, own, parent]));
    expect(schedules.get(plain)).toEqual([{ from: null, rate: "10.00" }]);
    expect(schedules.get(own)).toEqual([{ from: null, rate: "21.00" }]);
    expect(schedules.get(parent)).toEqual([{ from: null, rate: "10.00" }]);
  });

  it("leaves out a top-level product without rows, and reads nothing for no ids", async () => {
    const bare = await product();
    const rated = await product();
    await seedTakeawayVatRate(suite.db, rated, { rate: 400 });
    const schedules = await app((tx) => readTakeawayVatSchedules(tx, [bare, rated]));
    expect([...schedules.keys()]).toEqual([rated]);
    expect((await app((tx) => readTakeawayVatSchedules(tx, []))).size).toBe(0);
  });
});
