import { eq, inArray, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { nodes, readVenueClock, type Transaction } from "@waitron/db";
import {
  businessDayAt,
  businessDayBoundaryAt,
  businessDayBounds,
  zoneDateFormatter,
  zoneNameFormatter,
  zoneOffsetFormatter,
} from "@waitron/shared";
import type { BusinessDayClock, NodeId } from "@waitron/shared";
import type { DailyCloseInput, PeriodVatInput } from "./types.js";

const CUTOVER_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Throws a plain Error (a caller precondition) unless `tz` is a named IANA zone. An unknown name
 * makes `Intl.DateTimeFormat` throw; an offset such as "+02:00" or "+0200" it accepts and resolves
 * to "+02:00", so the resolved name is read back and a leading `+`/`-` refused. A named zone
 * (`Europe/Madrid`, `UTC`, `Etc/GMT+2`) never resolves to one.
 */
export function validateTimeZone(tz: string): void {
  let resolved: string;
  try {
    resolved = zoneNameFormatter(tz).resolvedOptions().timeZone;
  } catch {
    throw new Error(`reporting: invalid IANA time zone: ${JSON.stringify(tz)}`);
  }
  if (/^[+-]/.test(resolved)) {
    throw new Error(
      `reporting: invalid IANA time zone (numeric offset, not a named zone): ${JSON.stringify(tz)}`,
    );
  }
}

export function validateCutover(cutover: string): void {
  if (!CUTOVER_RE.test(cutover)) {
    throw new Error(`reporting: invalid cutover, expected "HH:MM": ${JSON.stringify(cutover)}`);
  }
}

export function validateBusinessDay(day: string): void {
  if (!DATE_RE.test(day)) {
    throw new Error(
      `reporting: invalid business day, expected "YYYY-MM-DD": ${JSON.stringify(day)}`,
    );
  }
  // `Date.UTC` rolls an impossible date over (2026-13-45 → 2027-02-14), so a round-trip mismatch
  // means it is not a real day; unchecked, the day's window would silently cover another day.
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new Error(
      `reporting: invalid business day (not a real calendar date): ${JSON.stringify(day)}`,
    );
  }
}

/**
 * Validates a closed `[from, to]` business-day range: each end is a real calendar date and `from` is
 * on or before `to`. String compare is correct for the fixed "YYYY-MM-DD" shape `validateBusinessDay`
 * enforces.
 */
export function validateBusinessDayRange(input: {
  fromBusinessDay: string;
  toBusinessDay: string;
}): void {
  validateBusinessDay(input.fromBusinessDay);
  validateBusinessDay(input.toBusinessDay);
  if (input.fromBusinessDay > input.toBusinessDay) {
    throw new Error(
      `reporting: fromBusinessDay must be on or before toBusinessDay: ${JSON.stringify(input.fromBusinessDay)} > ${JSON.stringify(input.toBusinessDay)}`,
    );
  }
}

/**
 * The venue's UTC offset, in minutes, at a given instant. `timeZoneName: "longOffset"` renders it as
 * `GMT±HH:MM`.
 */
function zoneOffsetMinutes(utcMs: number, timeZone: string): number {
  const rendered = zoneOffsetFormatter(timeZone)
    .formatToParts(new Date(utcMs))
    .find((part) => part.type === "timeZoneName")!.value;
  const parsed = /^GMT(?:([+-])(\d{2}):(\d{2}))?$/.exec(rendered);
  /* v8 ignore start -- unreachable for a zone `validateTimeZone` accepted: every zone measured
     renders as GMT±HH:MM or GMT. It fails LOUD rather than silently treating an unreadable offset
     as zero, which would file a sale on the wrong business day without saying so. */
  if (parsed === null) {
    throw new Error(`reporting: unreadable UTC offset ${JSON.stringify(rendered)} for ${timeZone}`);
  }
  /* v8 ignore stop */
  /* v8 ignore start -- the bare `GMT` spelling, which this runtime never produces: measured on
     Node 26.7.0, seven zero-offset zones (UTC, Etc/UTC, Etc/GMT, GMT, Europe/London in winter,
     Atlantic/Reykjavik, Africa/Abidjan) ALL render `GMT+00:00`. The optional group stays because
     the spelling comes from the runtime's own ICU data rather than from this repository, so
     another machine's may differ; dropping it would turn a zero offset into a thrown error there,
     which is the one direction that must not happen to a UTC venue. */
  if (parsed[1] === undefined) return 0;
  /* v8 ignore stop */
  const magnitude = Number(parsed[2]) * 60 + Number(parsed[3]);
  return parsed[1] === "-" ? -magnitude : magnitude;
}

/**
 * The venue-local wall clock at `utcMs`, expressed as the epoch milliseconds those same calendar
 * components would carry if they were UTC.
 */
function wallClockMs(utcMs: number, timeZone: string): number {
  return utcMs + zoneOffsetMinutes(utcMs, timeZone) * 60_000;
}

/** A timestamp column's business-day window predicate. */
export type WindowClause = (column: SQL) => SQL;

/** Stored timestamps must use the same canonical UTC spelling as these bounds: SQLite compares text. */
function windowBetween(from: string, to: string, clock: BusinessDayClock): WindowClause {
  const start = businessDayBoundaryAt(clock, from);
  const end = businessDayBounds(clock, to).endAt;
  return (column) => sql`${column} >= ${start} and ${column} < ${end}`;
}

export function businessDayOf(instant: Date, input: BusinessDayClock): string {
  return businessDayAt(input, instant);
}

/**
 * The venue-local calendar date of an instant, as `"YYYY-MM-DD"`: it turns at local midnight, where
 * a business day turns at the cutover. The caller validates `timeZone` first.
 */
export function civilDateOf(instant: Date, timeZone: string): string {
  const parts = zoneDateFormatter(timeZone).formatToParts(instant);
  return ["year", "month", "day"].map((key) => parts.find((p) => p.type === key)!.value).join("-");
}

export interface VenueMoment {
  readonly businessDay: string;
  readonly weekday: number;
  readonly timeOfDay: string;
}

/** The venue's civil weekday/time and chronological business day; null for an unreadable clock. */
export function venueMomentAt(instant: Date, clock: BusinessDayClock): VenueMoment | null {
  try {
    const businessDay = businessDayAt(clock, instant);
    const wall = new Date(wallClockMs(instant.getTime(), clock.timeZone));
    return { businessDay, weekday: wall.getUTCDay(), timeOfDay: wall.toISOString().slice(11, 16) };
  } catch {
    return null;
  }
}

export async function resolveVenueClock(
  tx: Transaction,
  nodeId: string,
): Promise<BusinessDayClock> {
  const [node] = await tx.select({ id: nodes.id }).from(nodes).where(eq(nodes.id, nodeId));
  if (node === undefined) throw new Error(`reporting: no node ${nodeId}`);
  return readVenueClock(tx);
}

export function currentBusinessDay(input: BusinessDayClock): string {
  validateTimeZone(input.timeZone);
  validateCutover(input.dayCutover);
  return businessDayOf(new Date(), input);
}

/**
 * The start of the daily close's window ({@link businessDayWindow}) that holds `instant`, as the
 * canonical ISO-8601 string this engine's timestamp columns hold.
 */
export function businessDayStart(instant: Date, input: BusinessDayClock): string {
  validateTimeZone(input.timeZone);
  validateCutover(input.dayCutover);
  return businessDayBoundaryAt(input, businessDayAt(input, instant));
}

/**
 * The window of ONE business day ({@link windowBetween}), for a report that applies it to several
 * columns: its boundaries are computed once, here, not once per column.
 */
export function businessDayWindow(input: DailyCloseInput): WindowClause {
  return windowBetween(input.businessDay, input.businessDay, input);
}

/**
 * The closed-range generalisation of `businessDayWindow`: the same window, opened at `from` and
 * closed after `to`, both inclusive. A single-day range is the window `businessDayWindow` builds.
 */
export function businessDayRangeWindow(input: PeriodVatInput): WindowClause {
  return windowBetween(input.fromBusinessDay, input.toBusinessDay, input);
}

/**
 * {@link businessDayRangeWindow} over a range whose zone, cutover and days are checked first.
 */
export function validatedRangeWindow(input: PeriodVatInput): WindowClause {
  validateTimeZone(input.timeZone);
  validateCutover(input.dayCutover);
  validateBusinessDayRange(input);
  return businessDayRangeWindow(input);
}

/**
 * A corrective by replacement is never counted: it repeats its original's full amounts, and the
 * original carries the sale. A later refund of the replacement is an ordinary corrective and is
 * counted.
 */
function notReplacementClause(): SQL {
  return sql`s.replaces_original = 0`;
}

/**
 * A receipt made a full invoice, or a full invoice reissued by Change customer, keeps carrying the
 * sale, so the new full invoice is never counted, nor the credit (a receipt's is left out by
 * {@link saleInTradingWindow}'s `leaveOutCredits` too). A later refund of the new full invoice is
 * an ordinary corrective and is counted.
 */
function notReissuedClause(): SQL {
  return sql`not exists (select 1 from sale_reissues ri
    indexed by sale_reissues_invoice_key where ri.invoice_sale_id = s.id)
    and not exists (select 1 from sale_reissues rc
    indexed by sale_reissues_credit_key where rc.credit_sale_id = s.id)`;
}

/** Whether the box closed a bill at `closedAt` after it wrote the report of the day `at` falls in, or
 * a later one that covers a day the box was off: the bill then counts when it was closed, not at `at`. */
export function closedAfterReport(at: SQL, closedAt: SQL): SQL {
  return sql`coalesce((select r.written_at from day_reports r where r.end_at > ${at}
    order by r.end_at limit 1) < ${closedAt}, 0)`;
}

/** The time whose day the day close's correction of the reopening `re` counts on, unless that day's
 * report was written ({@link closedAfterReport}): its receipt's, when the day close reopened the bill
 * itself, else when staff reopened it. */
export const closeCorrectionAt = (re: SQL): SQL => sql`iif(${re}.reopened_by_close,
  (select issued_at from sales where working_order_id = ${re}.working_order_id), ${re}.reopened_at)`;

/** When the row `id` counts: when it arrived, if the old box handed it back, else `at`. */
export const arrivedOr = (id: SQL, at: SQL): SQL =>
  sql`coalesce((select back.returned_at from returned_rows back where back.row_id = ${id}), ${at})`;

const arrivedIn = (window: WindowClause): SQL =>
  sql`select row_id from returned_rows where ${window(sql`returned_at`)}`;

/** False for a row the old box handed back outside `window`. */
const ownUnlessArrivedIn = (window: WindowClause, id: SQL): SQL =>
  sql`coalesce((select ${window(sql`back.returned_at`)} from returned_rows back
    where back.row_id = ${id}), 1)`;

/** Whether the row `id`, dated `at` where it was made, counts in `window`: one the old box handed back
 * only when it arrived. */
export const countsIn = (window: WindowClause, id: SQL, at: SQL): SQL =>
  sql`((${window(at)}) or ${id} in (${arrivedIn(window)})) and ${ownUnlessArrivedIn(window, id)}`;

/** When the sale `alias`, not handed back by the old box, counts: one the day close filed, when its
 * bill was opened, or at {@link closeCorrectionAt}, unless it is late ({@link closedAfterReport}); any
 * other, when issued. */
function ownSaleCountsAt(alias: string): SQL {
  const sale = (column: string) => sql.raw(`${alias}.${column}`);
  const inTime = sql`case ${sale("source")} when 'business_day_close' then coalesce(
    (select ${closeCorrectionAt(sql`re`)} from bill_reopenings re
      where re.corrective_sale_id = ${sale("id")}),
    (select o.trusted_opened_at from working_orders o where o.id = ${sale("working_order_id")})
  ) end`;
  return sql`(case when ${closedAfterReport(inTime, sale("issued_at"))} then ${sale("issued_at")}
    else coalesce(${inTime}, ${sale("issued_at")}) end)`;
}

/** When the sale `alias` counts. */
export const saleCountsAt = (alias: string): SQL =>
  arrivedOr(sql.raw(`${alias}.id`), ownSaleCountsAt(alias));

/**
 * `leaveOutCredits` tests `credits_sale_id` here, under the named `sales_issued_idx`: on `s`, with
 * no planner statistics, SQLite drives the read from `sales_one_credit_uq`, whose null entries are
 * nearly every sale ever made.
 */
function saleInTradingWindow(window: WindowClause, leaveOutCredits = false): SQL {
  return sql`s.id in (
    select ordinary.id from sales ordinary indexed by sales_issued_idx
    where ${window(sql`ordinary.issued_at`)} and ordinary.source <> 'business_day_close'
      ${leaveOutCredits ? sql`and ordinary.credits_sale_id is null` : sql``}
    union all
    select automatic.id from working_orders wo indexed by working_orders_trusted_opened_at_idx
    cross join sales automatic on automatic.working_order_id = wo.id
    where ${window(sql`wo.trusted_opened_at`)} and automatic.source = 'business_day_close'
      and not ${closedAfterReport(sql`wo.trusted_opened_at`, sql`automatic.issued_at`)}
    union all
    select correction.id from bill_reopenings re
    cross join sales correction on correction.id = re.corrective_sale_id
    where ${window(closeCorrectionAt(sql`re`))} and correction.source = 'business_day_close'
      and not ${closedAfterReport(closeCorrectionAt(sql`re`), sql`correction.issued_at`)}
    union all
    select late.id from sales late indexed by sales_issued_idx
    where ${window(sql`late.issued_at`)} and late.source = 'business_day_close'
      and ${ownSaleCountsAt("late")} = late.issued_at
    union all
    ${arrivedIn(window)}
  ) and ${ownUnlessArrivedIn(window, sql`s.id`)}`;
}

/** A condition on `sales s`. Sales and their voids in the same trading window cancel. */
export function issuedSalesClause(window: WindowClause): SQL {
  return sql`${saleInTradingWindow(window, true)}
      and ${notReplacementClause()}
      and ${notReissuedClause()}
      and not exists (select 1 from sale_voids vd where vd.sale_id = s.id
        and ${countsIn(window, sql`vd.id`, sql`vd.voided_at`)})`;
}

/**
 * A condition on `sale_voids sv` joined to `sales s`. The void reverses a sale from another trading
 * window. A receipt's credit and full invoice get no clause here: `recordVoid`'s one caller
 * (`apps/server/src/working-order-counter.ts`) voids an order's own sale, and they have no order.
 * `recordVoid` itself does not refuse them; nothing guards it.
 */
export function reversedSalesClause(window: WindowClause, andSale = sql``): SQL {
  return sql`${countsIn(window, sql`sv.id`, sql`sv.voided_at`)}
      and not (${saleInTradingWindow(window)} ${andSale})
      and ${notReplacementClause()}`;
}

/**
 * The optional box predicate: `and <column> in (…)` for a list of boxes, an empty fragment when the
 * list is omitted (a venue-wide aggregate). An empty list is refused rather than read as "every
 * box" or "no box". `column` defaults to `s.node_id`, a `sales` row aliased `s`. It carries its own
 * leading `and`, so the caller writes it inline as `${nodeScopeClause(input.nodeIds)}`.
 */
export function nodeScopeClause(nodeIds?: readonly NodeId[], column: SQL = sql`s.node_id`): SQL {
  if (nodeIds === undefined) return sql``;
  if (nodeIds.length === 0) throw new Error("reporting: empty box list");
  return sql`and ${inArray(column, nodeIds)}`;
}
