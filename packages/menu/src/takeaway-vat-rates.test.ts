import { afterEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { vatRatesFor } from "@waitron/country-packs";
import {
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
  seedVenue,
  seedVenueSettings,
} from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  correctTakeawayVatRate,
  dineInVatRateOn,
  followParentTakeawayVatRate,
  readOwnTakeawayVatSchedules,
  readTakeawayVatSchedules,
  readTakeawayVatSchedulesWithOwn,
  readVenueVatRates,
  removeTakeawayVatChange,
  scheduleTakeawayVatRates,
  setTakeawayVatRate,
  setTakeawayVatRateFrom,
  venueDateAt,
} from "./takeaway-vat-rates.js";
import { batches } from "./batches.js";
import { readTakeawayVatRatesOf } from "./product-editor.js";
import { countingReadsOf } from "../test/fixtures.js";

// The batch size a case sets, so a few hundred rows span several statements.
const batching = vi.hoisted(() => ({ size: undefined as number | undefined }));
vi.mock("./batches.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./batches.js")>();
  return {
    ...actual,
    batches: vi.fn(<T>(items: readonly T[], size?: number) =>
      actual.batches(items, batching.size ?? size),
    ),
  };
});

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

describe("dineInVatRateOn, given the day venueDateAt reads", () => {
  it("gives the dine-in rate in force on the venue's date, at two places", async () => {
    await seedVenue(suite.db);
    const area = vatRatesFor("ES", "ES-common")!;
    expect(await app((tx) => dineInVatRateOn(area, () => venueDateAt(tx, new Date())))).toBe(
      "10.00",
    );
    const dated = {
      ...area,
      dineIn: [
        { from: null, rate: "10.00" },
        { from: "2000-01-01", rate: "7.5" },
        { from: "9999-01-01", rate: "21.00" },
      ],
    };
    expect(await app((tx) => dineInVatRateOn(dated, () => venueDateAt(tx, new Date())))).toBe(
      "7.50",
    );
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
    expect(await app((tx) => dineInVatRateOn(dated, () => venueDateAt(tx, at)))).toBe("4.00");
  });

  it("reads the venue's date only for a dated list, so a broken saved zone refuses only that", async () => {
    await seedVenue(suite.db);
    await suite.db.run(
      sql`update settings set doc = json_set(doc, '$.timeZone', ${"Invalid/Zone"}) where module = 'business_day'`,
    );
    const area = vatRatesFor("ES", "ES-common")!;
    expect(await app((tx) => dineInVatRateOn(area, () => venueDateAt(tx, new Date())))).toBe(
      "10.00",
    );
    const dated = {
      ...area,
      dineIn: [
        { from: null, rate: "10.00" },
        { from: "2000-01-01", rate: "7.5" },
      ],
    };
    await expect(
      app((tx) => dineInVatRateOn(dated, () => venueDateAt(tx, new Date()))),
    ).rejects.toMatchObject({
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

describe("readTakeawayVatSchedulesWithOwn", () => {
  it("names the products holding rows of their own beside the same schedules", async () => {
    const parent = await product();
    const following = await product(parent);
    const own = await product(parent);
    await seedTakeawayVatRate(suite.db, parent);
    await seedTakeawayVatRate(suite.db, own, { rate: 1000 });
    const ids = [parent, following, own];
    const { schedules, withOwnRows } = await app((tx) => readTakeawayVatSchedulesWithOwn(tx, ids));
    expect(schedules).toEqual(await app((tx) => readTakeawayVatSchedules(tx, ids)));
    expect(withOwnRows).toEqual(new Set([parent, own]));
  });
});

describe("readOwnTakeawayVatSchedules", () => {
  it("reads more products than a statement can bind values in one read", async () => {
    const parent = await product();
    const following = await product(parent);
    await seedTakeawayVatRate(suite.db, parent, { rate: 400 });
    await seedTakeawayVatRate(suite.db, parent, { startsOn: FAR_OFF, rate: 2100 });
    // One more id than SQL_VARIABLE_LIMIT in `@waitron/store`; none of these exist.
    const absent = Array.from({ length: 32_767 }, () => crypto.randomUUID());
    const { schedules, reads } = await app(async (tx) => {
      const counted = countingReadsOf(tx, productTakeawayVatRates);
      return {
        schedules: await readOwnTakeawayVatSchedules(counted.tx, [parent, following, ...absent]),
        reads: counted.reads(),
      };
    });
    expect(reads).toBe(1);
    expect(schedules).toEqual(
      new Map([
        [
          parent,
          [
            { from: null, rate: "4.00" },
            { from: FAR_OFF, rate: "21.00" },
          ],
        ],
      ]),
    );
  });
});

describe("scheduleTakeawayVatRates", () => {
  afterEach(() => {
    batching.size = undefined;
    vi.mocked(batches).mockClear();
    vi.restoreAllMocks();
  });

  const today = TUESDAY;
  const schedule = (
    ids: string[],
    from: string,
    rate: string,
    seen?: string | null,
    tx?: Transaction,
  ) => {
    const options = seen === undefined ? { today } : { today, seen };
    return tx === undefined
      ? app((t) => scheduleTakeawayVatRates(t, ids, from, rate, options))
      : scheduleTakeawayVatRates(tx, ids, from, rate, options);
  };

  it("gives each product the row from the day and nothing else", async () => {
    await spanishVenue();
    const ids = [await product(), await product(), await product()];
    await seedTakeawayVatRate(suite.db, ids, { rate: 400 });
    await seedTakeawayVatRate(suite.db, ids[1]!, { startsOn: "3000-01-01", rate: 1000 });
    await schedule(ids, FAR_OFF, "21.00");
    expect(await rowsOf(ids[0]!)).toEqual([
      { startsOn: null, rate: 400 },
      { startsOn: FAR_OFF, rate: 2100 },
    ]);
    expect(await rowsOf(ids[1]!)).toEqual([
      { startsOn: null, rate: 400 },
      { startsOn: FAR_OFF, rate: 2100 },
      { startsOn: "3000-01-01", rate: 1000 },
    ]);
    expect(await rowsOf(ids[2]!)).toEqual(await rowsOf(ids[0]!));
  });

  it("changes 600 products reading and deleting in one statement each, with no query per product", async () => {
    await spanishVenue();
    const ids = (
      await suite.db
        .insert(products)
        .values(Array.from({ length: 600 }, (_, i) => ({ name: `Soup ${i}`, unitPrice: 100 })))
        .returning({ id: products.id })
    ).map((row) => row.id);
    await seedTakeawayVatRate(suite.db, ids, { rate: 400 });
    // Half of them already hold a row on the day, which the change replaces.
    await seedTakeawayVatRate(suite.db, ids.slice(0, 300), { startsOn: FAR_OFF, rate: 1000 });
    batching.size = 250;
    const counts = await app(async (tx) => {
      const insert = vi.spyOn(tx, "insert");
      const remove = vi.spyOn(tx, "delete");
      const rateReads = countingReadsOf(tx, productTakeawayVatRates);
      const productReads = countingReadsOf(rateReads.tx, products);
      await scheduleTakeawayVatRates(productReads.tx, ids, FAR_OFF, "21.00", { today });
      return {
        productReads: productReads.reads(),
        rateReads: rateReads.reads(),
        inserts: insert.mock.calls.length,
        deletes: remove.mock.calls.length,
      };
    });
    // The reads and the delete bind their ids as one value; the 600 inserted rows go in batches of
    // 250, the only statements `batches` splits.
    expect(counts).toEqual({ productReads: 1, rateReads: 1, inserts: 3, deletes: 1 });
    expect(vi.mocked(batches)).toHaveBeenCalledTimes(1);
    const stored = await suite.db
      .select({ productId: productTakeawayVatRates.productId, rate: productTakeawayVatRates.rate })
      .from(productTakeawayVatRates)
      .where(eq(productTakeawayVatRates.startsOn, FAR_OFF));
    expect(stored).toHaveLength(600);
    expect(new Set(stored.map((row) => row.productId))).toEqual(new Set(ids));
    expect(stored.every((row) => row.rate === 2100)).toBe(true);
  });

  it("corrects 600 products from a past day with no statement per product", async () => {
    await spanishVenue();
    const person = await seedPerson(suite.db);
    const ids = (
      await suite.db
        .insert(products)
        .values(Array.from({ length: 600 }, (_, i) => ({ name: `Soup ${i}`, unitPrice: 100 })))
        .returning({ id: products.id })
    ).map((row) => row.id);
    await seedTakeawayVatRate(suite.db, ids, { rate: 400 });
    await seedTakeawayVatRate(suite.db, ids.slice(0, 300), { startsOn: today, rate: 1000 });
    batching.size = 250;
    const counts = await app(async (tx) => {
      const insert = vi.spyOn(tx, "insert");
      const remove = vi.spyOn(tx, "delete");
      const rateReads = countingReadsOf(tx, productTakeawayVatRates);
      const productReads = countingReadsOf(rateReads.tx, products);
      await correctTakeawayVatRate(productReads.tx, ids, MONDAY, "21.00", {
        today,
        personId: person,
        at: new Date(),
      });
      return {
        productReads: productReads.reads(),
        rateReads: rateReads.reads(),
        inserts: insert.mock.calls.length,
        deletes: remove.mock.calls.length,
      };
    });
    // Three batches of rate rows from today, one statement of correction rows, one of activities.
    expect(counts).toEqual({ productReads: 2, rateReads: 1, inserts: 5, deletes: 1 });
    const recorded = await suite.db
      .select({ productId: takeawayVatCorrections.productId })
      .from(takeawayVatCorrections);
    expect(new Set(recorded.map((row) => row.productId))).toEqual(new Set(ids));
    expect(recorded).toHaveLength(600);
  });

  it("refuses the whole request when one product is deleted, writing nothing", async () => {
    await spanishVenue();
    const ids = [await product(), await product(), await product()];
    await seedTakeawayVatRate(suite.db, ids, { rate: 400 });
    await suite.db.update(products).set({ active: false }).where(eq(products.id, ids[1]!));
    const left = await app(async (tx) => {
      await expect(schedule(ids, FAR_OFF, "21.00", undefined, tx)).rejects.toMatchObject({
        code: "product.deleted",
        params: { productId: ids[1] },
      });
      const rows = [];
      for (const id of ids) rows.push(await rowsOf(id, tx));
      return rows;
    });
    expect(left).toEqual(ids.map(() => [{ startsOn: null, rate: 400 }]));
  });

  it("refuses a custom item's hidden product as one that does not exist", async () => {
    await spanishVenue();
    const id = await product();
    await seedTakeawayVatRate(suite.db, id, { rate: 400 });
    await suite.db.update(products).set({ customItemKey: "400" }).where(eq(products.id, id));
    await expect(schedule([id], FAR_OFF, "21.00")).rejects.toMatchObject({
      code: "product.not_found",
      params: { productId: id },
    });
    expect(await rowsOf(id)).toEqual([{ startsOn: null, rate: 400 }]);
  });

  it("refuses a variant following its product, and takes one with its own rate", async () => {
    await spanishVenue();
    const parent = await product();
    const following = await product(parent);
    const own = await product(parent);
    await seedTakeawayVatRate(suite.db, parent, { rate: 400 });
    await seedTakeawayVatRate(suite.db, own, { rate: 1000 });
    await expect(schedule([parent, following], FAR_OFF, "21.00")).rejects.toMatchObject({
      code: "product.invalid",
      params: { field: "productIds" },
    });
    expect(await rowsOf(following)).toEqual([]);
    await schedule([own], FAR_OFF, "21.00");
    expect(await rowsOf(own)).toEqual([
      { startsOn: null, rate: 1000 },
      { startsOn: FAR_OFF, rate: 2100 },
    ]);
  });

  it("refuses a day before today, or off the calendar, and a rate outside the pick list", async () => {
    await spanishVenue();
    const id = await product();
    await seedTakeawayVatRate(suite.db, id, { rate: 400 });
    for (const from of [MONDAY, ...IMPOSSIBLE_DAYS])
      await expect(schedule([id], from, "21.00")).rejects.toMatchObject({
        code: "product.invalid",
        params: { field: "takeawayVatFrom" },
      });
    await expect(schedule([id], FAR_OFF, "7.50")).rejects.toMatchObject({
      code: "product.invalid",
      params: { field: "takeawayVatRate" },
    });
    expect(await rowsOf(id)).toEqual([{ startsOn: null, rate: 400 }]);
  });

  it("writes from today the same rows as an edit made today", async () => {
    await spanishVenue();
    const scheduled = await product();
    const edited = await product();
    await seedTakeawayVatRate(suite.db, [scheduled, edited], { rate: 400 });
    await schedule([scheduled], today, "21.00");
    await app((tx) => setTakeawayVatRateFrom(tx, edited, today, "21.00"));
    expect(await rowsOf(scheduled)).toEqual([
      { startsOn: null, rate: 400 },
      { startsOn: today, rate: 2100 },
    ]);
    expect(await rowsOf(scheduled)).toEqual(await rowsOf(edited));
  });

  it("refuses today for the editor's one-product request, writing nothing, and takes today without seen", async () => {
    await spanishVenue();
    const id = await product();
    await seedTakeawayVatRate(suite.db, id, { rate: 400 });
    for (const seen of [null, "4.00"]) {
      const left = await app(async (tx) => {
        await expect(schedule([id], today, "21.00", seen, tx)).rejects.toMatchObject({
          code: "product.invalid",
          params: { field: "takeawayVatFrom" },
        });
        return rowsOf(id, tx);
      });
      expect(left).toEqual([{ startsOn: null, rate: 400 }]);
    }
    await schedule([id], today, "21.00");
    expect(await rowsOf(id)).toEqual([
      { startsOn: null, rate: 400 },
      { startsOn: today, rate: 2100 },
    ]);
  });

  it("removes the day's row when the rate is the day before's", async () => {
    await spanishVenue();
    const id = await product();
    await seedTakeawayVatRate(suite.db, id, { rate: 400 });
    await seedTakeawayVatRate(suite.db, id, { startsOn: FAR_OFF, rate: 2100 });
    await schedule([id], FAR_OFF, "4.00");
    expect(await rowsOf(id)).toEqual([{ startsOn: null, rate: 400 }]);
  });

  describe("on a day that now holds another manager's 10% change", () => {
    async function scheduledAt10(): Promise<string> {
      await spanishVenue();
      const id = await product();
      await seedTakeawayVatRate(suite.db, id, { rate: 400 });
      await seedTakeawayVatRate(suite.db, id, { startsOn: FAR_OFF, rate: 1000 });
      return id;
    }

    it("refuses an editor that showed no change there, keeping the row", async () => {
      const id = await scheduledAt10();
      const left = await app(async (tx) => {
        await expect(schedule([id], FAR_OFF, "21.00", null, tx)).rejects.toMatchObject({
          code: "product.takeaway_vat_change_gone",
          params: { productId: id, from: FAR_OFF, reason: "changed" },
        });
        return rowsOf(id, tx);
      });
      expect(left).toEqual([
        { startsOn: null, rate: 400 },
        { startsOn: FAR_OFF, rate: 1000 },
      ]);
    });

    it("refuses an editor that showed another rate there", async () => {
      const id = await scheduledAt10();
      await expect(schedule([id], FAR_OFF, "21.00", "4.00")).rejects.toMatchObject({
        code: "product.takeaway_vat_change_gone",
        params: { productId: id, from: FAR_OFF, reason: "changed" },
      });
    });

    it("compares the rate the editor showed exactly: 4.004 is not a stored 4.00, 4 is", async () => {
      await spanishVenue();
      const id = await product();
      await seedTakeawayVatRate(suite.db, id, { rate: 400 });
      await seedTakeawayVatRate(suite.db, id, { startsOn: FAR_OFF, rate: 400 });
      await expect(schedule([id], FAR_OFF, "21.00", "4.004")).rejects.toMatchObject({
        code: "product.takeaway_vat_change_gone",
        params: { productId: id, from: FAR_OFF, reason: "changed" },
      });
      expect(await rowsOf(id)).toEqual([
        { startsOn: null, rate: 400 },
        { startsOn: FAR_OFF, rate: 400 },
      ]);
      await schedule([id], FAR_OFF, "21.00", "4");
      expect((await rowsOf(id)).at(-1)).toEqual({ startsOn: FAR_OFF, rate: 2100 });
    });

    it("replaces it for an editor that showed it, and in bulk", async () => {
      const shown = await scheduledAt10();
      await schedule([shown], FAR_OFF, "21.00", "10.00");
      const bulk = await product();
      await seedTakeawayVatRate(suite.db, bulk, { rate: 400 });
      await seedTakeawayVatRate(suite.db, bulk, { startsOn: FAR_OFF, rate: 1000 });
      await schedule([bulk], FAR_OFF, "21.00");
      for (const id of [shown, bulk])
        expect(await rowsOf(id)).toEqual([
          { startsOn: null, rate: 400 },
          { startsOn: FAR_OFF, rate: 2100 },
        ]);
    });
  });

  it("refuses an editor that showed a change that has since gone", async () => {
    await spanishVenue();
    const id = await product();
    await seedTakeawayVatRate(suite.db, id, { rate: 400 });
    await expect(schedule([id], FAR_OFF, "21.00", "10.00")).rejects.toMatchObject({
      code: "product.takeaway_vat_change_gone",
      params: { productId: id, from: FAR_OFF, reason: "changed" },
    });
  });

  it("takes what the editor showed only for one product", async () => {
    await spanishVenue();
    const ids = [await product(), await product()];
    await seedTakeawayVatRate(suite.db, ids, { rate: 400 });
    await expect(schedule(ids, FAR_OFF, "21.00", null)).rejects.toMatchObject({
      code: "product.invalid",
      params: { field: "seen" },
    });
    expect(await rowsOf(ids[0]!)).toEqual([{ startsOn: null, rate: 400 }]);
  });
});

describe("removeTakeawayVatChange", () => {
  const today = TUESDAY;

  async function scheduled(startsOn: string): Promise<string> {
    await spanishVenue();
    const id = await product();
    await seedTakeawayVatRate(suite.db, id, { rate: 400 });
    await seedTakeawayVatRate(suite.db, id, { startsOn, rate: 2100 });
    return id;
  }

  it("deletes the change it names", async () => {
    const id = await scheduled(FAR_OFF);
    await app((tx) => removeTakeawayVatChange(tx, id, FAR_OFF, "21.00", today));
    expect(await rowsOf(id)).toEqual([{ startsOn: null, rate: 400 }]);
  });

  it("refuses a change whose rate is not the one named, or that is not there, keeping the rows", async () => {
    const id = await scheduled(FAR_OFF);
    for (const [from, rate] of [
      [FAR_OFF, "10.00"],
      ["3000-01-01", "21.00"],
    ] as const)
      await expect(
        app((tx) => removeTakeawayVatChange(tx, id, from, rate, today)),
      ).rejects.toMatchObject({
        code: "product.takeaway_vat_change_gone",
        params: { productId: id, from, reason: "changed" },
      });
    expect(await rowsOf(id)).toEqual([
      { startsOn: null, rate: 400 },
      { startsOn: FAR_OFF, rate: 2100 },
    ]);
  });

  it("compares the rate named exactly: 4.004 is not a stored 4.00, 4 is", async () => {
    await spanishVenue();
    const id = await product();
    await seedTakeawayVatRate(suite.db, id, { rate: 2100 });
    await seedTakeawayVatRate(suite.db, id, { startsOn: FAR_OFF, rate: 400 });
    await expect(
      app((tx) => removeTakeawayVatChange(tx, id, FAR_OFF, "4.004", today)),
    ).rejects.toMatchObject({
      code: "product.takeaway_vat_change_gone",
      params: { productId: id, from: FAR_OFF, reason: "changed" },
    });
    expect(await rowsOf(id)).toEqual([
      { startsOn: null, rate: 2100 },
      { startsOn: FAR_OFF, rate: 400 },
    ]);
    await app((tx) => removeTakeawayVatChange(tx, id, FAR_OFF, "4", today));
    expect(await rowsOf(id)).toEqual([{ startsOn: null, rate: 2100 }]);
  });

  it("refuses a change that starts today or has started, keeping the row", async () => {
    const id = await scheduled(today);
    for (const at of [today, WEDNESDAY])
      await expect(
        app((tx) => removeTakeawayVatChange(tx, id, today, "21.00", at)),
      ).rejects.toMatchObject({
        code: "product.takeaway_vat_change_gone",
        params: { productId: id, from: today, reason: "started" },
      });
    expect(await rowsOf(id)).toEqual([
      { startsOn: null, rate: 400 },
      { startsOn: today, rate: 2100 },
    ]);
  });

  it("refuses a product that does not exist, a hidden one and a deleted one", async () => {
    const id = await scheduled(FAR_OFF);
    await expect(
      app((tx) => removeTakeawayVatChange(tx, "no-such-product", FAR_OFF, "21.00", today)),
    ).rejects.toMatchObject({ code: "product.not_found" });
    await suite.db.update(products).set({ active: false }).where(eq(products.id, id));
    await expect(
      app((tx) => removeTakeawayVatChange(tx, id, FAR_OFF, "21.00", today)),
    ).rejects.toMatchObject({ code: "product.deleted", params: { productId: id } });
    await suite.db
      .update(products)
      .set({ active: true, customItemKey: "2100" })
      .where(eq(products.id, id));
    await expect(
      app((tx) => removeTakeawayVatChange(tx, id, FAR_OFF, "21.00", today)),
    ).rejects.toMatchObject({ code: "product.not_found", params: { productId: id } });
    expect(await rowsOf(id)).toHaveLength(2);
  });
});

describe("readTakeawayVatRatesOf's changes", () => {
  it("lists a product's own rows that start after today, oldest first, and none for a variant following it", async () => {
    const parent = await product();
    const following = await product(parent);
    await seedTakeawayVatRate(suite.db, parent, { rate: 400 });
    for (const [startsOn, rate] of [
      [MONDAY, 1000],
      [TUESDAY, 2100],
      [FAR_OFF, 1000],
      [WEDNESDAY, 500],
    ] as const)
      await seedTakeawayVatRate(suite.db, parent, { startsOn, rate });
    const [ofParent, ofFollowing] = await app(async (tx) => [
      await readTakeawayVatRatesOf(tx, parent, TUESDAY),
      await readTakeawayVatRatesOf(tx, following, TUESDAY),
    ]);
    expect(ofParent).toEqual({
      takeawayVatRate: "21.00",
      takeawayVatRateWas: "21.00",
      takeawayVatChanges: [
        { from: WEDNESDAY, rate: "5.00" },
        { from: FAR_OFF, rate: "10.00" },
      ],
    });
    expect(ofFollowing).toEqual({
      takeawayVatRate: null,
      takeawayVatRateWas: null,
      takeawayVatChanges: [],
    });
  });
});
