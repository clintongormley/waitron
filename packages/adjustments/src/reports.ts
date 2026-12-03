import { and, desc, eq, gt, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import {
  adjustmentEndingLines,
  adjustmentEndings,
  adjustmentLines,
  adjustments,
  workingOrderLines,
  workingOrders,
  type AdjustmentStage,
  type Transaction,
} from "@waitron/db";
import { persons } from "@waitron/identity";
import { validatedRangeWindow } from "@waitron/reporting";
import {
  addDecimal,
  centsToDecimal,
  compareDecimal,
  decimal,
  divideDecimal,
  multiplyDecimal,
  rawCentsToDecimal,
  subtractDecimal,
  thousandthsToDecimal,
  type BusinessDayClock,
  type Decimal,
  ADJUSTMENT_ACTIONS,
  type AdjustmentAction,
} from "@waitron/shared";
import { givenBackBy } from "./endings.js";
import { DEFAULT_ENTRY_PAGE_SIZE, MAX_ENTRY_PAGE_SIZE } from "./entry-pages.js";

/** An inclusive range of the venue's business days, and the clock that places them. */
export interface AdjustmentReportInput extends BusinessDayClock {
  fromBusinessDay: string;
  toBusinessDay: string;
}

/** How far the adjusted item had got; a discount on the whole bill has no stage of its own. */
export const ADJUSTMENT_STAGE_GROUPS = [
  "beforeFiring",
  "afterFiring",
  "afterServing",
  "billDiscount",
] as const;

export type AdjustmentStageGroup = (typeof ADJUSTMENT_STAGE_GROUPS)[number];

export interface AdjustmentTally {
  count: number;
  /** What the bills actually lost. */
  reduction: Decimal;
  /** The list value of the items cancellations took off; comps and discounts add nothing. */
  cancelledNominalValue: Decimal;
}

export interface ReasonTally extends AdjustmentTally {
  reasonId: string;
  /** The name the reason's most recent row in the range recorded. */
  reasonName: string;
  /** Who asked for this reason, and how often; a guest's request is in `guestRequests`. */
  requesters: (PersonRef & { count: number })[];
  guestRequests: number;
  /** Who approved it, and how often, a requester approving their own included. */
  approvers: (PersonRef & { count: number })[];
}

export interface AdjustmentTotals extends AdjustmentTally {
  byAction: Record<AdjustmentAction, AdjustmentTally>;
  byStage: Record<AdjustmentStageGroup, AdjustmentTally>;
  /** Largest reduction first. */
  byReason: ReasonTally[];
}

export interface PersonRef {
  personId: string;
  /** Null when the directory holds no such person. */
  name: string | null;
}

/**
 * One person's row: the adjustments they requested (never a guest's), measured against the sales
 * credited to them at their prices before any adjustment (plan D21).
 */
export interface PersonAdjustments extends AdjustmentTotals, PersonRef {
  sales: Decimal;
  /** The reduction as a percentage of `sales`, to one place; null when there are no sales. */
  ratePercent: Decimal | null;
  /** Who approved this person's requests, and how many each. */
  approvers: (PersonRef & { count: number })[];
  /** Requests by someone else, or by a guest, that this person approved. */
  approvalsGiven: number;
}

export interface AdjustmentReport {
  fromBusinessDay: string;
  toBusinessDay: string;
  /** Everyone's, the guests' included; `sales` includes lines credited to nobody. */
  overall: AdjustmentTotals & { sales: Decimal; ratePercent: Decimal | null };
  /** By name. */
  people: PersonAdjustments[];
  guests: AdjustmentTotals;
}

/** One adjustment as the drill-down lists it, with the reason and the line as they were. */
export interface AdjustmentEntry {
  id: string;
  createdAt: string;
  action: AdjustmentAction;
  stage: AdjustmentStage | null;
  /** The stage group the report's totals count this row under. */
  stageGroup: AdjustmentStageGroup;
  reasonId: string;
  reasonName: string;
  note: string | null;
  lineName: string | null;
  /** The bill line this adjusted; null on a discount on the whole bill. The rows a comp or
   * discount took money off are in `adjustment_lines`. */
  lineId: string | null;
  /** How much of the line was adjusted; null on a discount on the whole bill. */
  quantity: Decimal | null;
  percentBp: number | null;
  beforeAmount: Decimal;
  afterAmount: Decimal;
  reduction: Decimal;
  nominalValue: Decimal;
  requestedBy: PersonRef;
  approvedBy: PersonRef | null;
  creditedTo: PersonRef | null;
  byGuest: boolean;
  /** A cancel that left the dish on the bill, still charged. */
  chargeKept: boolean;
  /**
   * Whether the kitchen had started the dish when it was cancelled; null where the cancel did not
   * record it.
   */
  preparationStarted: boolean | null;
  /** The refunds linked to this cancel, oldest first; a failed refund is left out. */
  refunded: { amount: Decimal; state: "pending" | "completed" }[];
  workingOrderId: string;
  orderNumber: number;
}

/** Everyone's requests, or one person's (never a guest's), or the guests' alone. */
export type AdjustmentRequester = { personId: string } | "guests";

/** The last row of a drill-down page; the next page starts after it. */
export interface EntryCursor {
  createdAt: string;
  id: string;
}

export interface AdjustmentEntryPage {
  entries: AdjustmentEntry[];
  /** Null on the last page. */
  next: EntryCursor | null;
}

export { DEFAULT_ENTRY_PAGE_SIZE, MAX_ENTRY_PAGE_SIZE };

const ZERO = decimal("0.00");
const HUNDRED = decimal("100");

const STAGE_GROUP: Record<AdjustmentStage, AdjustmentStageGroup> = {
  unsent: "beforeFiring",
  held: "beforeFiring",
  fired: "afterFiring",
  served: "afterServing",
};

function stageGroupOf(stage: AdjustmentStage | null): AdjustmentStageGroup {
  return stage === null ? "billDiscount" : STAGE_GROUP[stage];
}

function validated(input: AdjustmentReportInput): SQL {
  return validatedRangeWindow(input)(sql`${workingOrders.openedAt}`);
}

/**
 * Leaves out a record a reopened bill's record gives again (plan D17), so a chain counts once, as
 * its last record. A record the comp window's `reapplies` gives again stays, under the came-off
 * rule (D55): that path names only a record that came off, and Reopen gives none of those again.
 */
const LAST_OF_CHAIN = sql`(not exists (select 1 from ${adjustments} as given_again_by
    where given_again_by.reapplies_adjustment_id = ${adjustments.id})
  or exists (select 1 from ${adjustmentEndings}
    where ${adjustmentEndings.adjustmentId} = ${adjustments.id}))`;

function emptyTally(): AdjustmentTally {
  return { count: 0, reduction: ZERO, cancelledNominalValue: ZERO };
}

/** What the totals read of one adjustment. */
interface Tallied {
  action: AdjustmentAction;
  stage: AdjustmentStage | null;
  reasonId: string;
  reduction: Decimal;
  nominalValue: Decimal;
  requestedBy: string;
  approvedBy: string | null;
  byGuest: boolean;
}

function add(tally: AdjustmentTally, row: Tallied): void {
  tally.count += 1;
  tally.reduction = addDecimal(tally.reduction, row.reduction);
  if (row.action === "cancel") {
    tally.cancelledNominalValue = addDecimal(tally.cancelledNominalValue, row.nominalValue);
  }
}

/** Totals while they are being summed: reasons keyed by id, named at the end. */
interface Accumulator extends AdjustmentTally {
  byAction: Record<AdjustmentAction, AdjustmentTally>;
  byStage: Record<AdjustmentStageGroup, AdjustmentTally>;
  byReason: Map<string, ReasonAccumulator>;
}

interface ReasonAccumulator extends AdjustmentTally {
  requesters: Map<string, number>;
  guestRequests: number;
  approvers: Map<string, number>;
}

function countIn(counts: Map<string, number>, personId: string): void {
  counts.set(personId, (counts.get(personId) ?? 0) + 1);
}

function accumulator(): Accumulator {
  return {
    ...emptyTally(),
    byAction: Object.fromEntries(
      ADJUSTMENT_ACTIONS.map((action) => [action, emptyTally()]),
    ) as Record<AdjustmentAction, AdjustmentTally>,
    byStage: Object.fromEntries(
      ADJUSTMENT_STAGE_GROUPS.map((group) => [group, emptyTally()]),
    ) as Record<AdjustmentStageGroup, AdjustmentTally>,
    byReason: new Map(),
  };
}

function tallyRow(into: Accumulator, row: Tallied): void {
  add(into, row);
  add(into.byAction[row.action], row);
  add(into.byStage[stageGroupOf(row.stage)], row);
  let reason = into.byReason.get(row.reasonId);
  if (reason === undefined) {
    reason = { ...emptyTally(), requesters: new Map(), guestRequests: 0, approvers: new Map() };
    into.byReason.set(row.reasonId, reason);
  }
  add(reason, row);
  if (row.byGuest) reason.guestRequests += 1;
  else countIn(reason.requesters, row.requestedBy);
  if (row.approvedBy !== null) countIn(reason.approvers, row.approvedBy);
}

/** Largest count first; a stable sort, so people with the same count stay in name order. */
function countedPeople(
  counts: Map<string, number>,
  ref: (personId: string) => PersonRef,
): (PersonRef & { count: number })[] {
  return byName([...counts].map(([personId, count]) => ({ ...ref(personId), count }))).sort(
    (a, b) => b.count - a.count,
  );
}

function totalsOf(
  acc: Accumulator,
  reasonNames: Map<string, string>,
  ref: (personId: string) => PersonRef,
): AdjustmentTotals {
  const byReason = [...acc.byReason].map(
    ([reasonId, { requesters, guestRequests, approvers, ...tally }]) => ({
      reasonId,
      reasonName: reasonNames.get(reasonId)!,
      ...tally,
      requesters: countedPeople(requesters, ref),
      guestRequests,
      approvers: countedPeople(approvers, ref),
    }),
  );
  byReason.sort(
    (a, b) =>
      compareDecimal(b.reduction, a.reduction) ||
      a.reasonName.localeCompare(b.reasonName) ||
      a.reasonId.localeCompare(b.reasonId),
  );
  return {
    count: acc.count,
    reduction: acc.reduction,
    cancelledNominalValue: acc.cancelledNominalValue,
    byAction: acc.byAction,
    byStage: acc.byStage,
    byReason,
  };
}

function rateOf(reduction: Decimal, sales: Decimal): Decimal | null {
  if (compareDecimal(sales, ZERO) <= 0) return null;
  return divideDecimal(multiplyDecimal(reduction, HUNDRED), sales, 1);
}

/**
 * For each adjustment on the bills opened in the range with an ending, what its endings gave back
 * ({@link givenBackBy}), or null once no row it took something off is left to give back.
 */
async function givenBackOf(tx: Transaction, window: SQL): Promise<Map<string, Decimal | null>> {
  const endings = await tx
    .select({ id: adjustmentEndings.id, adjustmentId: adjustmentEndings.adjustmentId })
    .from(adjustmentEndings)
    .innerJoin(adjustments, eq(adjustments.id, adjustmentEndings.adjustmentId))
    .innerJoin(workingOrders, eq(workingOrders.id, adjustments.workingOrderId))
    .where(window);
  if (endings.length === 0) return new Map();
  const ended = [...new Set(endings.map(({ adjustmentId }) => adjustmentId))];
  const standing = new Set(
    (
      await tx
        .select({ adjustmentId: adjustmentLines.adjustmentId })
        .from(adjustmentLines)
        .leftJoin(
          adjustmentEndingLines,
          eq(adjustmentEndingLines.adjustmentLineId, adjustmentLines.id),
        )
        .where(
          and(
            inArray(
              adjustmentLines.adjustmentId,
              sql`(select value from json_each(${JSON.stringify(ended)}))`,
            ),
            gt(adjustmentLines.reduction, 0),
            isNull(adjustmentEndingLines.id),
          ),
        )
    ).map(({ adjustmentId }) => adjustmentId),
  );
  const byEnding = await givenBackBy(
    tx,
    endings.map(({ id }) => id),
  );
  const back = new Map<string, Decimal | null>(
    ended.map((adjustmentId) => [adjustmentId, standing.has(adjustmentId) ? ZERO : null]),
  );
  for (const { id, adjustmentId } of endings) {
    const sum = back.get(adjustmentId);
    if (sum != null) back.set(adjustmentId, addDecimal(sum, byEnding.get(id)!));
  }
  return back;
}

/**
 * What the report reads of each adjustment on the bills opened in the range, less what came off it
 * (plan D55): one wholly given back is left out. In no order, with the name its reason's most
 * recent row in the range recorded, ended or not. `nominalValue` is left whole: the totals read it
 * only for a cancel, which never ends.
 */
async function readReportRows(tx: Transaction, window: SQL) {
  const rows = await tx
    .select({
      id: adjustments.id,
      action: adjustments.action,
      stage: adjustments.stage,
      reasonId: adjustments.reasonId,
      newestReasonName: sql<string>`first_value(${adjustments.reasonName}) over (
        partition by ${adjustments.reasonId}
        order by ${adjustments.createdAt} desc, ${adjustments.id} desc)`,
      reduction: adjustments.reduction,
      nominalValue: adjustments.nominalValue,
      requestedBy: adjustments.requestedBy,
      approvedBy: adjustments.approvedBy,
      creditedTo: adjustments.creditedTo,
      byGuest: adjustments.byGuest,
      chargeKept: adjustments.chargeKept,
    })
    .from(adjustments)
    .innerJoin(workingOrders, eq(workingOrders.id, adjustments.workingOrderId))
    .where(and(window, LAST_OF_CHAIN));
  const givenBack = await givenBackOf(tx, window);
  return rows.flatMap(({ id, ...row }) => {
    const back = givenBack.get(id);
    if (back === null) return [];
    const reduction = centsToDecimal(row.reduction);
    return [
      {
        ...row,
        reduction: back === undefined ? reduction : subtractDecimal(reduction, back),
        nominalValue: centsToDecimal(row.nominalValue),
      },
    ];
  });
}

/**
 * Up to `limit` adjustments on bills opened in the range, newest first, the id breaking a tie in
 * time, converted at the row.
 */
async function readEntryRows(tx: Transaction, where: SQL, limit: number) {
  const rows = await tx
    .select({
      id: adjustments.id,
      createdAt: adjustments.createdAt,
      action: adjustments.action,
      stage: adjustments.stage,
      reasonId: adjustments.reasonId,
      reasonName: adjustments.reasonName,
      note: adjustments.note,
      lineName: adjustments.lineName,
      lineId: adjustments.lineId,
      quantity: adjustments.quantity,
      percentBp: adjustments.percentBp,
      beforeAmount: adjustments.beforeAmount,
      afterAmount: adjustments.afterAmount,
      reduction: adjustments.reduction,
      nominalValue: adjustments.nominalValue,
      requestedBy: adjustments.requestedBy,
      approvedBy: adjustments.approvedBy,
      creditedTo: adjustments.creditedTo,
      byGuest: adjustments.byGuest,
      chargeKept: adjustments.chargeKept,
      preparationStarted: adjustments.preparationStarted,
      workingOrderId: adjustments.workingOrderId,
      orderNumber: workingOrders.orderNumber,
    })
    .from(adjustments)
    .innerJoin(workingOrders, eq(workingOrders.id, adjustments.workingOrderId))
    .where(where)
    .orderBy(desc(adjustments.createdAt), desc(adjustments.id))
    .limit(limit);
  return rows.map((row) => ({
    ...row,
    stageGroup: stageGroupOf(row.stage),
    quantity: row.quantity === null ? null : thousandthsToDecimal(row.quantity),
    beforeAmount: centsToDecimal(row.beforeAmount),
    afterAmount: centsToDecimal(row.afterAmount),
    reduction: centsToDecimal(row.reduction),
    nominalValue: centsToDecimal(row.nominalValue),
  }));
}

/** The pending and completed refunds linked to each of `ids`, oldest first, in one read. */
async function refundsOf(
  tx: Transaction,
  ids: readonly string[],
): Promise<Map<string, AdjustmentEntry["refunded"]>> {
  const byEntry = new Map<string, AdjustmentEntry["refunded"]>();
  if (ids.length === 0) return byEntry;
  const found = await tx.execute<{
    adjustmentId: string;
    amount: string;
    state: "pending" | "completed";
  }>(sql`
    select l.adjustment_id as adjustmentId, cast(l.amount as text) as amount, r.state
    from adjustment_refunds l
    join refunds r on r.id = l.refund_id
    where l.adjustment_id in (select value from json_each(${JSON.stringify(ids)}))
      and r.state in ('pending', 'completed')
    order by l.created_at, l.id`);
  for (const row of found.rows) {
    const list = byEntry.get(row.adjustmentId) ?? [];
    list.push({ amount: rawCentsToDecimal(row.amount), state: row.state });
    byEntry.set(row.adjustmentId, list);
  }
  return byEntry;
}

async function namesOf(tx: Transaction, ids: Set<string>): Promise<Map<string, string>> {
  if (ids.size === 0) return new Map();
  const rows = await tx
    .select({ id: persons.id, name: persons.displayName })
    .from(persons)
    .where(inArray(persons.id, [...ids]));
  return new Map(rows.map((row) => [row.id, row.name]));
}

/**
 * The sales credited to each person (null: to nobody) on the bills opened in the range, abandoned
 * bills aside (their lines were never sold): each line at its first price times its number of
 * priced portions, rounded to the cent half away from zero, then summed. Physical quantity and
 * price quantity use the same thousandths scale; integer division truncates toward zero.
 */
async function readCreditedSales(
  tx: Transaction,
  window: SQL,
): Promise<{ creditedTo: string | null; sales: Decimal }[]> {
  const value = sql`coalesce(${workingOrderLines.listUnitPriceGross}, ${workingOrderLines.unitPriceGross}) * ${workingOrderLines.quantity}`;
  const basis = workingOrderLines.priceQuantity;
  const rows = await tx
    .select({
      creditedTo: workingOrderLines.creditedTo,
      cents: sql<string>`cast(sum(case when ${value} >= 0 then (${value} + ${basis} / 2) / ${basis}
        else -((${basis} / 2 - ${value}) / ${basis}) end) as text)`,
    })
    .from(workingOrderLines)
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(and(window, ne(workingOrders.status, "abandoned")))
    .groupBy(workingOrderLines.creditedTo);
  return rows.map((row) => ({ creditedTo: row.creditedTo, sales: rawCentsToDecimal(row.cents) }));
}

interface PersonAccumulator extends Accumulator {
  sales: Decimal;
  approvers: Map<string, number>;
  approvalsGiven: number;
}

/**
 * The adjustments on the bills opened in the range, overall, per requesting person and for guests,
 * with each person's rate against the sales credited to them (plan D21): the lines credited to
 * them at their prices before any adjustment, and the list value of each cancellation whose line
 * was credited to them, since a cancelled line has left the bill; a cancel that kept the charge
 * left its line on the bill, so it adds nothing. Who issued the invoice plays no
 * part, and neither do invoices or their voids.
 */
export async function computeAdjustmentReport(
  tx: Transaction,
  input: AdjustmentReportInput,
): Promise<AdjustmentReport> {
  const window = validated(input);
  const rows = await readReportRows(tx, window);
  const credited = await readCreditedSales(tx, window);

  const people = new Map<string, PersonAccumulator>();
  const personAcc = (personId: string): PersonAccumulator => {
    let acc = people.get(personId);
    if (acc === undefined) {
      acc = { ...accumulator(), sales: ZERO, approvers: new Map(), approvalsGiven: 0 };
      people.set(personId, acc);
    }
    return acc;
  };
  const overall = accumulator();
  const guests = accumulator();
  let overallSales = ZERO;
  const credit = (personId: string | null, value: Decimal) => {
    overallSales = addDecimal(overallSales, value);
    if (personId === null) return;
    const acc = personAcc(personId);
    acc.sales = addDecimal(acc.sales, value);
  };

  for (const { creditedTo, sales } of credited) credit(creditedTo, sales);
  const reasonNames = new Map<string, string>();
  for (const row of rows) {
    reasonNames.set(row.reasonId, row.newestReasonName);
    tallyRow(overall, row);
    if (row.action === "cancel" && !row.chargeKept) credit(row.creditedTo, row.nominalValue);
    if (row.byGuest) {
      tallyRow(guests, row);
    } else {
      const requester = personAcc(row.requestedBy);
      tallyRow(requester, row);
      if (row.approvedBy !== null) countIn(requester.approvers, row.approvedBy);
    }
    if (row.approvedBy !== null && (row.byGuest || row.approvedBy !== row.requestedBy)) {
      personAcc(row.approvedBy).approvalsGiven += 1;
    }
  }

  const names = await namesOf(tx, new Set(people.keys()));
  const ref = (personId: string): PersonRef => ({ personId, name: names.get(personId) ?? null });
  const personRows = [...people].map(([personId, acc]) => ({
    ...ref(personId),
    ...totalsOf(acc, reasonNames, ref),
    sales: acc.sales,
    ratePercent: rateOf(acc.reduction, acc.sales),
    approvers: countedPeople(acc.approvers, ref),
    approvalsGiven: acc.approvalsGiven,
  }));

  return {
    fromBusinessDay: input.fromBusinessDay,
    toBusinessDay: input.toBusinessDay,
    overall: {
      ...totalsOf(overall, reasonNames, ref),
      sales: overallSales,
      ratePercent: rateOf(overall.reduction, overallSales),
    },
    people: byName(personRows),
    guests: totalsOf(guests, reasonNames, ref),
  };
}

/** By name, then by id, with the people the directory no longer holds last. */
function byName<T extends PersonRef>(rows: T[]): T[] {
  const byId = (a: T, b: T) => a.personId.localeCompare(b.personId);
  const known = rows.filter((row) => row.name !== null);
  known.sort((a, b) => a.name!.localeCompare(b.name!) || byId(a, b));
  return [...known, ...rows.filter((row) => row.name === null).sort(byId)];
}

/**
 * One page of the individual adjustments on the bills opened in the range, newest first:
 * everyone's, one person's own requests, or the guests'. `after` is the previous page's `next`.
 * The page size is a caller precondition: a plain `Error` refuses one that is not a whole number
 * from 1 to {@link MAX_ENTRY_PAGE_SIZE}.
 */
export async function listAdjustmentEntries(
  tx: Transaction,
  input: AdjustmentReportInput & {
    requester?: AdjustmentRequester;
    reasonId?: string;
    limit?: number;
    after?: EntryCursor;
  },
): Promise<AdjustmentEntryPage> {
  const window = validated(input);
  const { requester, reasonId, after, limit = DEFAULT_ENTRY_PAGE_SIZE } = input;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ENTRY_PAGE_SIZE) {
    throw new Error(`adjustments: invalid drill-down page size ${limit}`);
  }
  const conditions = [window, LAST_OF_CHAIN];
  if (requester === "guests") conditions.push(eq(adjustments.byGuest, true));
  else if (requester !== undefined) {
    conditions.push(
      eq(adjustments.requestedBy, requester.personId),
      eq(adjustments.byGuest, false),
    );
  }
  if (reasonId !== undefined) conditions.push(eq(adjustments.reasonId, reasonId));
  if (after !== undefined) {
    conditions.push(
      or(
        lt(adjustments.createdAt, after.createdAt),
        and(eq(adjustments.createdAt, after.createdAt), lt(adjustments.id, after.id)),
      )!,
    );
  }
  // One row past the page says whether another page follows.
  const read = await readEntryRows(tx, and(...conditions)!, limit + 1);
  const rows = read.slice(0, limit);
  const next =
    read.length > limit ? { createdAt: rows[limit - 1]!.createdAt, id: rows[limit - 1]!.id } : null;
  const ids = new Set<string>();
  for (const row of rows) {
    ids.add(row.requestedBy);
    if (row.approvedBy !== null) ids.add(row.approvedBy);
    if (row.creditedTo !== null) ids.add(row.creditedTo);
  }
  const names = await namesOf(tx, ids);
  const refunds = await refundsOf(
    tx,
    rows.map((row) => row.id),
  );
  const ref = (personId: string): PersonRef => ({ personId, name: names.get(personId) ?? null });
  const entries = rows.map((row) => ({
    ...row,
    refunded: refunds.get(row.id) ?? [],
    requestedBy: ref(row.requestedBy),
    approvedBy: row.approvedBy === null ? null : ref(row.approvedBy),
    creditedTo: row.creditedTo === null ? null : ref(row.creditedTo),
  }));
  return { entries, next };
}
