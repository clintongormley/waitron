import { and, asc, eq, inArray, or } from "drizzle-orm";
import { vatRatesFor, type AreaVatRates } from "@waitron/country-packs";
import {
  products,
  productTakeawayVatRates,
  readTaxpayer,
  readVenue,
  readVenueSettings,
  type Transaction,
  type VenueSettings,
} from "@waitron/db";
import {
  AppError,
  basisPointsToDecimal,
  classifySavedTimeZone,
  compareDecimal,
  decimal,
  isCalendarDate,
  localCalendarDate,
  rateOn,
  stringToBasisPoints,
  timeZoneOffsetMinutes,
  type DatedRate,
  type TakeawayVatChange,
} from "@waitron/shared";
import { batches, oneBoundList } from "./batches.js";
import { readLiveProductRows } from "./required-product-rows.js";
import { recordTakeawayVatCorrection } from "./takeaway-vat-corrections.js";
import { productWithId } from "./variant-fallback.js";
import "./errors.js";

/**
 * The VAT rates of the venue's area: the taxpayer's country with the venue's fiscal territory. A
 * caller that has already read the venue's settings passes them as `venue`.
 */
export async function readVenueVatRates(
  tx: Transaction,
  venue?: VenueSettings,
): Promise<AreaVatRates> {
  const taxpayer = await readTaxpayer(tx);
  const territory = (venue ?? (await readVenueSettings(tx)).doc).fiscalTerritory;
  return vatRatesOfArea(taxpayer?.country ?? null, territory);
}

/** The VAT rates of `country` (null: no taxpayer saved) with `territory`, for a caller that has
 * already read both. */
export function vatRatesOfArea(country: string | null, territory: string): AreaVatRates {
  const rates = country === null ? undefined : vatRatesFor(country, territory);
  if (rates === undefined) throw new AppError("vat_rate.area_unsupported", { country, territory });
  return rates;
}

/** Refuses, as `product.invalid`, a rate that is not one of the area's pickable rates. */
export function checkPickableTakeawayVatRate(rate: unknown, rates: AreaVatRates): string {
  if (typeof rate !== "string" || !rates.pickable.includes(rate))
    throw new AppError("product.invalid", { field: "takeawayVatRate" });
  return rate;
}

/**
 * Replaces the product's takeaway rates with one row from the beginning of time at `rate`, one of
 * the area's pickable rates. Null clears a variant's rows, so it takes its parent's; null is
 * refused for a top-level product. A caller saving several products passes `rates` from one
 * {@link readVenueVatRates}; without it the area is read here. Kept for test fixtures: it re-rates every
 * earlier day, so no production path changes a rate through it.
 */
export async function setTakeawayVatRate(
  tx: Transaction,
  productId: string,
  rate: string | null,
  rates?: AreaVatRates,
): Promise<void> {
  const [product] = await tx
    .select({ parentId: products.parentId })
    .from(products)
    .where(productWithId(productId, "any"));
  if (product === undefined) throw new AppError("product.not_found", { productId });
  if (rate === null) {
    if (product.parentId === null) {
      throw new AppError("product.invalid", { field: "takeawayVatRate" });
    }
  } else checkPickableTakeawayVatRate(rate, rates ?? (await readVenueVatRates(tx)));
  await tx.delete(productTakeawayVatRates).where(eq(productTakeawayVatRates.productId, productId));
  if (rate !== null) await insertFirstTakeawayVatRate(tx, productId, rate);
}

/** The rate a list oldest first holds on every day before `day`; undefined for an empty list. */
function rateBefore(rows: readonly DatedRate[], day: string): string | undefined {
  return rows.filter((row) => row.from === null || row.from < day).at(-1)?.rate;
}

/** The rate a list oldest first holds on `day`; undefined for an empty list or a day before its
 * first row. Unlike `rateOn` it does not refuse a list whose first row is dated. */
function rateAt(rows: readonly DatedRate[], day: string): string | undefined {
  return rows.filter((row) => row.from === null || row.from <= day).at(-1)?.rate;
}

/** The table's CHECK takes any `####-##-##`, and a stored impossible day makes every later read of
 * the product's rates throw. */
function checkStartDay(day: string): void {
  if (!isCalendarDate(day)) throw new AppError("product.invalid", { field: "takeawayVatFrom" });
}

async function parentOf(tx: Transaction, productId: string): Promise<string | null> {
  const [product] = await tx
    .select({ parentId: products.parentId })
    .from(products)
    .where(productWithId(productId, "any"));
  if (product === undefined) throw new AppError("product.not_found", { productId });
  return product.parentId;
}

/** A product's own takeaway rows and, for a variant, its parent's, each oldest first. */
export type TakeawayVatRows = {
  productId: string;
  parentId: string | null;
  own: readonly DatedRate[];
  /** Empty for a top-level product. */
  parent: readonly DatedRate[];
};

/** Reads {@link TakeawayVatRows} in one query, for a caller that knows the product's parent. */
export async function readTakeawayVatRows(
  tx: Transaction,
  productId: string,
  parentId: string | null,
): Promise<TakeawayVatRows> {
  const schedules = await readOwnTakeawayVatSchedules(
    tx,
    parentId === null ? [productId] : [productId, parentId],
  );
  return {
    productId,
    parentId,
    own: schedules.get(productId) ?? [],
    parent: parentId === null ? [] : (schedules.get(parentId) ?? []),
  };
}

/**
 * From `day` on, `productId` is at `rate`, one of the area's pickable rates; rows on other days are
 * left alone. When `rate` is already the rate in force on the day before, any row on `day` is
 * removed instead, so changing a rate and back on one day leaves the list as it was. A variant with
 * no rows of its own first copies its parent's rows that start before `day`, so its earlier days
 * keep the rate they had. A product with no rows at all has no earlier rate to keep, so its row
 * starts from the beginning of time. A `day` that is not on the calendar is refused as
 * `product.invalid { field: "takeawayVatFrom" }`.
 */
export async function setTakeawayVatRateFrom(
  tx: Transaction,
  productId: string,
  day: string,
  rate: string,
  rates?: AreaVatRates,
): Promise<void> {
  checkStartDay(day);
  const parentId = await parentOf(tx, productId);
  checkPickableTakeawayVatRate(rate, rates ?? (await readVenueVatRates(tx)));
  await writeRateFrom(tx, await readTakeawayVatRows(tx, productId, parentId), day, rate);
}

/** {@link setTakeawayVatRateFrom} for a caller that has read `rows` in this transaction and checked
 * `rate` with {@link checkPickableTakeawayVatRate}. */
export async function setTakeawayVatRateFromRows(
  tx: Transaction,
  rows: TakeawayVatRows,
  day: string,
  rate: string,
): Promise<void> {
  checkStartDay(day);
  await writeRateFrom(tx, rows, day, rate);
}

type TakeawayVatRow = typeof productTakeawayVatRates.$inferInsert;

/** What writing "from `day`, `rate`" does to one product's rows: whether its row on `day` goes,
 * and the rows to insert after. */
interface RateFromWrite {
  deletesDay: boolean;
  inserts: TakeawayVatRow[];
}

function rateFromWrite(
  { productId, parentId, own, parent }: TakeawayVatRows,
  day: string,
  rate: string,
): RateFromWrite {
  const basisPoints = stringToBasisPoints(rate);
  const inserts: TakeawayVatRow[] = [];
  if (own.length === 0 && parentId !== null) {
    own = parent.filter((row) => row.from === null || row.from < day);
    inserts.push(
      ...own.map((row) => ({
        productId,
        startsOn: row.from,
        rate: stringToBasisPoints(row.rate),
      })),
    );
  }
  const before = rateBefore(own, day);
  if (before === undefined) {
    inserts.push({ productId, startsOn: null, rate: basisPoints });
    return { deletesDay: false, inserts };
  }
  if (stringToBasisPoints(before) !== basisPoints)
    inserts.push({ productId, startsOn: day, rate: basisPoints });
  return { deletesDay: own.some((row) => row.from === day), inserts };
}

async function writeRateFrom(
  tx: Transaction,
  rows: TakeawayVatRows,
  day: string,
  rate: string,
): Promise<void> {
  const { deletesDay, inserts } = rateFromWrite(rows, day, rate);
  if (deletesDay)
    await tx
      .delete(productTakeawayVatRates)
      .where(
        and(
          eq(productTakeawayVatRates.productId, rows.productId),
          eq(productTakeawayVatRates.startsOn, day),
        ),
      );
  if (inserts.length > 0) await tx.insert(productTakeawayVatRates).values(inserts);
}

/**
 * From `from` on, each of `productIds` is at `rate`, one of the area's pickable rates, as
 * {@link setTakeawayVatRateFrom} writes it, all or none in one transaction; rows on other days stay.
 * Refused as `product.not_found` (a hidden product included), `product.deleted`, `product.invalid`
 * on `productIds` for a variant following its product, on `takeawayVatFrom` for a day before
 * `today` or off the calendar, and on `seen` unless it comes with exactly one product. `seen` is
 * the rate of the change the editor showed on `from`, or null for none: a different row there is
 * refused as `product.takeaway_vat_change_gone` (`changed`). Without it a row on `from` is replaced.
 * With `seen`, `today` is refused on `takeawayVatFrom` too: the editor offers days from tomorrow,
 * worked out from a day it read earlier, which may be today once the venue's midnight has passed.
 */
export async function scheduleTakeawayVatRates(
  tx: Transaction,
  productIds: readonly string[],
  from: string,
  rate: string,
  { today, seen }: { today: string; seen?: string | null },
): Promise<void> {
  const ids = [...new Set(productIds)];
  if (seen !== undefined && ids.length !== 1)
    throw new AppError("product.invalid", { field: "seen" });
  const schedules = await ownRatesToWrite(
    tx,
    ids,
    from,
    rate,
    from < today || (seen !== undefined && from === today),
  );
  if (seen !== undefined)
    for (const { id, rows } of schedules)
      if (!sameRate(rows.find((row) => row.from === from)?.rate, seen))
        throw new AppError("product.takeaway_vat_change_gone", {
          productId: id,
          from,
          reason: "changed",
        });
  await writeRatesFrom(tx, schedules, from, rate);
}

/**
 * Records that each of `productIds` should have been at `rate` from `from`, a day before `today`
 * (D11: a later day is refused on `takeawayVatFrom`), and puts it at `rate` from `today` as
 * {@link scheduleTakeawayVatRates} would: never from `from`, which would re-rate earlier meals not
 * yet issued. Returns the recording's id, from {@link recordTakeawayVatCorrection}. Refused as
 * {@link scheduleTakeawayVatRates} refuses, but for the day's side of `today`.
 */
export async function correctTakeawayVatRate(
  tx: Transaction,
  productIds: readonly string[],
  from: string,
  rate: string,
  { today, personId, at }: { today: string; personId: string; at: Date },
): Promise<string> {
  const ids = [...new Set(productIds)];
  await writeRatesFrom(tx, await ownRatesToWrite(tx, ids, from, rate, from >= today), today, rate);
  return recordTakeawayVatCorrection(tx, ids, { from, rate, today, personId, at });
}

type OwnRates = { id: string; parentId: string | null; rows: readonly DatedRate[] };

/** The live products' own rows, refusing as {@link scheduleTakeawayVatRates} does; `wrongDay` refuses
 * `from` on `takeawayVatFrom`. */
async function ownRatesToWrite(
  tx: Transaction,
  ids: readonly string[],
  from: string,
  rate: string,
  wrongDay: boolean,
): Promise<OwnRates[]> {
  const found = await readLiveProductRows(tx, ids);
  checkStartDay(from);
  if (wrongDay) throw new AppError("product.invalid", { field: "takeawayVatFrom" });
  checkPickableTakeawayVatRate(rate, await readVenueVatRates(tx));
  const own = await readOwnTakeawayVatSchedules(tx, ids);
  return found.map(({ id, parentId }) => {
    const rows = own.get(id) ?? [];
    if (parentId !== null && rows.length === 0)
      throw new AppError("product.invalid", { field: "productIds" });
    return { id, parentId, rows };
  });
}

async function writeRatesFrom(
  tx: Transaction,
  schedules: readonly OwnRates[],
  day: string,
  rate: string,
): Promise<void> {
  const writes = schedules.map(({ id, parentId, rows }) => ({
    productId: id,
    ...rateFromWrite({ productId: id, parentId, own: rows, parent: [] }, day, rate),
  }));
  const deleting = writes.filter((write) => write.deletesDay).map((write) => write.productId);
  if (deleting.length > 0)
    await tx
      .delete(productTakeawayVatRates)
      .where(
        and(
          inArray(productTakeawayVatRates.productId, oneBoundList(deleting)),
          eq(productTakeawayVatRates.startsOn, day),
        ),
      );
  for (const batch of batches(writes.flatMap((write) => write.inserts)))
    await tx.insert(productTakeawayVatRates).values(batch);
}

/** Exact, never through basis points, which would round a `seen` of "4.004" to a stored "4.00". */
function sameRate(stored: string | undefined, seen: string | null): boolean {
  if (stored === undefined || seen === null) return stored === undefined && seen === null;
  return compareDecimal(decimal(stored), decimal(seen)) === 0;
}

/**
 * Deletes `productId`'s scheduled change from `from` at `rate`. Refused as
 * `product.takeaway_vat_change_gone` when `from` is not after `today` (`started`) or the product
 * holds no row of its own from `from` at `rate` (`changed`); as `product.not_found` and
 * `product.deleted` as {@link scheduleTakeawayVatRates} refuses them.
 */
export async function removeTakeawayVatChange(
  tx: Transaction,
  productId: string,
  from: string,
  rate: string,
  today: string,
): Promise<void> {
  await readLiveProductRows(tx, [productId]);
  checkStartDay(from);
  if (from <= today)
    throw new AppError("product.takeaway_vat_change_gone", { productId, from, reason: "started" });
  const own = (await readOwnTakeawayVatSchedules(tx, [productId])).get(productId) ?? [];
  if (!sameRate(own.find((row) => row.from === from)?.rate, rate))
    throw new AppError("product.takeaway_vat_change_gone", { productId, from, reason: "changed" });
  await tx
    .delete(productTakeawayVatRates)
    .where(
      and(
        eq(productTakeawayVatRates.productId, productId),
        eq(productTakeawayVatRates.startsOn, from),
      ),
    );
}

/** A product's own rows that start after `today`, oldest first. */
export function takeawayVatChangesAfter(
  own: readonly DatedRate[],
  today: string,
): TakeawayVatChange[] {
  return own.flatMap((row) =>
    row.from !== null && row.from > today ? [{ from: row.from, rate: row.rate }] : [],
  );
}

/**
 * The variant follows its parent's rate again: its rows go. Refused as
 * `product.takeaway_vat_history` when that would change the rate of a day before `day`
 * (`own_rate_before_today`) or drop a row starting after it (`scheduled_changes`). Refused as
 * `product.invalid` when `day` is not on the calendar (`takeawayVatFrom`) or the parent has no rate
 * to follow (`takeawayVatRate`).
 */
export async function followParentTakeawayVatRate(
  tx: Transaction,
  variantId: string,
  day: string,
): Promise<void> {
  checkStartDay(day);
  const parentId = await parentOf(tx, variantId);
  if (parentId === null) throw new AppError("product.invalid", { field: "takeawayVatRate" });
  await followParent(tx, await readTakeawayVatRows(tx, variantId, parentId), day);
}

/** {@link followParentTakeawayVatRate} for a caller that has read `rows` in this transaction. A
 * top-level product has no parent's rows, so one with rows of its own is refused as one whose parent
 * has no rate. */
export async function followParentTakeawayVatRateFromRows(
  tx: Transaction,
  rows: TakeawayVatRows,
  day: string,
): Promise<void> {
  checkStartDay(day);
  await followParent(tx, rows, day);
}

async function followParent(
  tx: Transaction,
  { productId: variantId, own, parent }: TakeawayVatRows,
  day: string,
): Promise<void> {
  if (own.length === 0) return;
  if (parent.length === 0) throw new AppError("product.invalid", { field: "takeawayVatRate" });
  const productRate = rateOn(parent, day);
  const refuse = (reason: "own_rate_before_today" | "scheduled_changes") =>
    new AppError("product.takeaway_vat_history", {
      productId: variantId,
      field: "takeawayVatRate",
      reason,
      productRate,
    });
  const earlierStarts = [...own, ...parent].flatMap((row) =>
    row.from !== null && row.from < day ? [row.from] : [],
  );
  // Rates read back through `basisPointsToDecimal` are spelled one way, so equal rates are equal
  // strings.
  const differs =
    own[0]!.rate !== parent[0]!.rate ||
    earlierStarts.some((start) => rateAt(own, start) !== rateAt(parent, start));
  if (differs) throw refuse("own_rate_before_today");
  if (own.some((row) => row.from !== null && row.from > day)) {
    throw refuse("scheduled_changes");
  }
  await tx.delete(productTakeawayVatRates).where(eq(productTakeawayVatRates.productId, variantId));
}

/** Writes the one row from the beginning of time of a product created in this transaction, which
 * has no rows yet. The caller has checked `rate` with {@link checkPickableTakeawayVatRate}. */
export async function insertFirstTakeawayVatRate(
  tx: Transaction,
  productId: string,
  rate: string,
): Promise<void> {
  await tx
    .insert(productTakeawayVatRates)
    .values({ productId, startsOn: null, rate: stringToBasisPoints(rate) });
}

/** Leaves a top-level product with no takeaway rate; {@link setTakeawayVatRate} refuses null for
 * one. */
export async function clearTakeawayVatRates(tx: Transaction, productId: string): Promise<void> {
  await tx.delete(productTakeawayVatRates).where(eq(productTakeawayVatRates.productId, productId));
}

/**
 * Each named product's takeaway rates, oldest first, in one query. A variant without rows has its
 * parent's; a product left with none is absent from the map.
 */
export async function readTakeawayVatSchedules(
  tx: Transaction,
  productIds: readonly string[],
): Promise<Map<string, readonly DatedRate[]>> {
  return (await readTakeawayVatSchedulesWithOwn(tx, productIds)).schedules;
}

/** {@link readTakeawayVatSchedules}, with the named products that hold rows of their own. */
export async function readTakeawayVatSchedulesWithOwn(
  tx: Transaction,
  productIds: readonly string[],
): Promise<{
  schedules: Map<string, readonly DatedRate[]>;
  withOwnRows: Set<string>;
}> {
  const schedules = new Map<string, readonly DatedRate[]>();
  if (productIds.length === 0) return { schedules, withOwnRows: new Set() };
  const rows = await tx
    .select({
      productId: products.id,
      ownerId: productTakeawayVatRates.productId,
      startsOn: productTakeawayVatRates.startsOn,
      rate: productTakeawayVatRates.rate,
    })
    .from(products)
    .innerJoin(
      productTakeawayVatRates,
      or(
        eq(productTakeawayVatRates.productId, products.id),
        eq(productTakeawayVatRates.productId, products.parentId),
      ),
    )
    .where(inArray(products.id, oneBoundList(productIds)))
    // Nulls sort first, so each list starts with its row from the beginning of time.
    .orderBy(asc(productTakeawayVatRates.startsOn));
  const own = new Map<string, DatedRate[]>();
  const inherited = new Map<string, DatedRate[]>();
  for (const row of rows) {
    const lists = row.ownerId === row.productId ? own : inherited;
    const list = lists.get(row.productId) ?? [];
    list.push({ from: row.startsOn, rate: basisPointsToDecimal(row.rate) });
    lists.set(row.productId, list);
  }
  for (const productId of new Set(rows.map((row) => row.productId))) {
    schedules.set(productId, own.get(productId) ?? inherited.get(productId)!);
  }
  return { schedules, withOwnRows: new Set(own.keys()) };
}

/** Each named product's OWN takeaway rates, oldest first; a product with no rows of its own (a
 * variant taking its parent's) is absent from the map. */
export async function readOwnTakeawayVatSchedules(
  tx: Transaction,
  productIds: readonly string[],
): Promise<Map<string, readonly DatedRate[]>> {
  const schedules = new Map<string, DatedRate[]>();
  if (productIds.length === 0) return schedules;
  const rows = await tx
    .select({
      productId: productTakeawayVatRates.productId,
      startsOn: productTakeawayVatRates.startsOn,
      rate: productTakeawayVatRates.rate,
    })
    .from(productTakeawayVatRates)
    .where(inArray(productTakeawayVatRates.productId, oneBoundList(productIds)))
    .orderBy(asc(productTakeawayVatRates.startsOn));
  for (const row of rows) {
    const list = schedules.get(row.productId) ?? [];
    list.push({ from: row.startsOn, rate: basisPointsToDecimal(row.rate) });
    schedules.set(row.productId, list);
  }
  return schedules;
}

/**
 * The rate each schedule holds on `today`, the venue's local date, keyed as given. `today` is called
 * only when some schedule has a dated row: without one, each schedule is its one row from the
 * beginning of time.
 */
export async function takeawayVatRatesToday(
  schedules: ReadonlyMap<string, readonly DatedRate[]>,
  today: () => Promise<string>,
): Promise<Map<string, string>> {
  const dated = [...schedules.values()].some((schedule) =>
    schedule.some((entry) => entry.from !== null),
  );
  const day = dated ? await today() : null;
  const rates = new Map<string, string>();
  for (const [productId, schedule] of schedules) {
    // A product with no rows at all is refused as `rateOn` refuses an empty list.
    if (schedule.length === 0)
      throw new AppError("vat_rate.schedule_invalid", {
        caller: "rateOn",
        reason: "first_entry_missing_or_dated",
      });
    rates.set(productId, day === null ? schedule[0]!.rate : rateOn(schedule, day));
  }
  return rates;
}

/**
 * The area's dine-in rate in force on the venue's local date at `at`. The venue's date is read only
 * when the list has a dated entry: without one, every date gives the list's one rate, so a broken
 * saved time zone does not refuse it.
 */
export async function dineInVatRateAt(
  tx: Transaction,
  rates: AreaVatRates,
  at: Date,
): Promise<string> {
  return dineInVatRateOn(rates, () => venueDateAt(tx, at));
}

/** {@link dineInVatRateAt} for a caller that works the venue's date out itself: `today` is called
 * only when the list has a dated entry. */
export async function dineInVatRateOn(
  rates: AreaVatRates,
  today: () => Promise<string>,
): Promise<string> {
  const dated = rates.dineIn.some((entry) => entry.from !== null);
  return rateOn(rates.dineIn, dated ? await today() : "1970-01-01");
}

/** The venue's local calendar date at `instant`, in its saved time zone, read as issue reads it
 * (`readIssueZone`, `@waitron/fiscal`); refused as `venue.time_zone_invalid` while that zone is
 * broken. */
export async function venueDateAt(tx: Transaction, instant: Date): Promise<string> {
  const zone = await savedVenueZone(tx);
  if (zone.kind !== "valid") throw new AppError("venue.time_zone_invalid", { reason: zone.kind });
  return dateIn(zone.timeZone, instant);
}

/** {@link venueDateAt}, or null while the saved zone is broken, for display. */
export async function venueDateOrNullAt(tx: Transaction, instant: Date): Promise<string | null> {
  const zone = await savedVenueZone(tx);
  return zone.kind === "valid" ? dateIn(zone.timeZone, instant) : null;
}

async function savedVenueZone(tx: Transaction) {
  return classifySavedTimeZone((await readVenue(tx)).timeZone);
}

function dateIn(zone: string, instant: Date): string {
  return localCalendarDate(instant, timeZoneOffsetMinutes(zone, instant));
}
