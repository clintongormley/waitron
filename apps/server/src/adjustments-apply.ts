import type { TillSaleResult } from "./till-sale.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import { eq } from "drizzle-orm";
import {
  adjustmentLines,
  approves,
  evaluateCancel,
  exactOnWholeBill,
  findAdjustmentReason,
  handOutRows,
  isPercentBp,
  lineGross,
  percentReduction,
  policySnapshotOf,
  portionExactness,
  readAdjustmentSettings,
  readPendingDiscounts,
  recordAdjustment,
  spreadOverFiledGroups,
  spreadSubjects,
  takesAlone,
  withExactness,
  zeroedRows,
  type AdjustmentAction,
  type AdjustmentReason,
  type AdjustmentSplit,
  type AdjustmentStage,
  type Ending,
  type Approval,
  type SpreadSubject,
} from "@waitron/adjustments";
import { staffPresentationName } from "@waitron/menu";
import { insertInChunks } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import {
  persons,
  readPersonAuthority,
  verifyThrottledCredential,
  type Override,
  type PinAttempts,
} from "@waitron/identity";
import {
  addDecimal,
  AppError,
  type ErrorParams,
  centsToDecimal,
  compareDecimal,
  decimal,
  decimalToCents,
  MONEY_SCALE,
  subtractDecimal,
  sumDecimals,
  thousandthsToDecimal,
  toScale,
  type Decimal,
} from "@waitron/shared";
import {
  familyAt,
  listValue,
  readRows,
  stageOf,
  standInRow,
  wireApproval,
  type Row,
  type StandIn,
  type WireApproval,
} from "./adjustment-rows.js";
import { invalid, money } from "./bill-allocation.js";
import { refuseBelowAdvances } from "./bill-advances.js";
import { readPaymentRows } from "./bill-payment-rows.js";
import { runServiceCommand } from "./parties.js";
import { requireOrderBillEditor, parseBillEditExpected } from "./bill-editing.js";
import type { BillEditExpected } from "./order-drafts.js";
import type { TradingContext } from "./trading-context.js";
import type { Carve, Change, LineReduction } from "./adjustment-reprice.js";
import {
  partyAfterEdit,
  quantityOfLine,
  regroupDropOfRemoval,
  removeFromLine,
  removePortions,
  type VoidTarget,
} from "./working-order-removal.js";
import {
  bumpRevision,
  refusePendingPartPayment,
  refuseRefundInProgress,
} from "./working-order-edit-state.js";
import { billTotalOf } from "./adjustment-bill-total.js";
import {
  discountableRevision,
  giveHeldDiscount,
  heldReplacement,
  heldTargetOf,
  type HeldTarget,
} from "./bill-discounts-give.js";
import {
  refuseExceedingAmount,
  workOutAsked,
  type AskedDiscount,
} from "./bill-discounts-standing.js";
import { askedChanges, judgeComp } from "./adjustment-limits.js";
import { replacementPastLimits, type RemovalPastLimits } from "./bill-discounts-remove-limits.js";
import {
  endReplacedOnSetMenu,
  setMenuDishes,
  setMenuReplacement,
  type Replaced,
} from "./set-menu-adjustment.js";
import { discountsCancelledBy, endDiscountsCancelledBy } from "./set-menu-discount-ending.js";
import { requireNoticedLineTaken, requireOpenNotice } from "./discount-notices.js";
import {
  atReleasedPrices,
  refuseAdjustedTotal,
  writeDishAdjustment,
} from "./set-menu-dish-release.js";
import { withWriteUndone } from "./undone-write.js";
import {
  readLockedLines,
  refuseOrderOverSimplifiedLimit,
  storedOrderTotal,
  totalBeforeEdit,
} from "./stored-order-lines.js";
import {
  captureOrderEdit,
  type OrderAttendance,
  readOrderRevision,
} from "./working-order-context.js";
import { readPortionBindings } from "./order-portions.js";
import { readLineCancellations, serviceQuantities } from "./line-service-state.js";
import "./errors.js";

/** What an adjustment asks, as a preview and an apply share it. */
export interface AdjustmentAsk {
  expectedEdit: BillEditExpected | null;
  orderId: string;
  /** The bill's revision as the caller read it (plan D19). */
  expectedRevision: number;
  /** The dish, or the extra, the action names; null for a discount on the whole bill. */
  lineId: string | null;
  /** Every portion line of one till row, `lineId` among them (plan D31). */
  lineIds?: string[];
  reasonId: string;
  action: AdjustmentAction;
  /** How much of the line; absent for all of it. An extra is taken only whole. */
  quantity?: string;
  percentBp?: number;
  amount?: Decimal;
  note: string | null;
  operatorId: string;
  /** The ended comp or discount, its notice open on this bill, that this one gives again. */
  reapplies?: string;
  /** The held discount this one replaces, deleted as this one is given (plan A1621 D22). */
  replacesDiscountId?: string;
}

export interface AdjustmentArgs extends AdjustmentAsk {
  submissionId: string;
  /** The waiter's answer; true marks every void notice of the family started. */
  preparationStarted?: boolean;
  /** What a cancel row records as started; unlike `preparationStarted`, it touches no notice. */
  recordedPreparationStarted?: boolean;
  /** Someone the plan's approval admits ({@link approves}). */
  approver?: CheckedApprover;
}

/** An approver's PIN as a request carries it. */
export type ApproverPin = Pick<Override, "personId" | "pin">;

/**
 * An approver's PIN with the wrong-PIN limit it counts against, so `applyAdjustment` and
 * `cancelItem` never check an approver's PIN without one.
 */
export type CheckedApprover = Override & { attempts: PinAttempts };

/** What an adjustment would do, answered before it is confirmed (plan D4, D15). */
export interface AdjustmentPreview {
  /** What the action takes off, which can differ from what a discount asked for; on the whole
   * bill, what the discount takes itself, where it stands among the held ones. */
  reduction: string;
  nominalValue: string;
  /** Whose PIN it needs, or null when the operator may apply it alone. */
  needsApproval: WireApproval | null;
  /** The bill's total now and once the action is applied, its set menus worked out again. */
  billTotal: { before: string; after: string };
  /** Each line the action changes: what it loses, and the rows the changed part becomes. */
  lines: {
    lineId: string;
    lineNo: number;
    reduction: string;
    rows: { quantity: string; unitGross: string }[];
  }[];
  /** The set menu's comp or discount the action replaces (D52); absent when there is none. */
  replaces?: Replaced;
  /** The other held discounts it takes past their limits, as its refusal would name them. */
  pastLimits?: RemovalPastLimits["named"];
}

export interface Plan {
  reason: AdjustmentReason;
  reasonName: string;
  maxBillComp: Decimal | null;
  /** Every line of the bill as {@link readRows} read it, before any dish was released. */
  rows: readonly Row[];
  /** The dish or the extra the action names; null on a bill-level discount. */
  line: Row | null;
  /** The part of the line covered, in thousandths; null on a bill-level discount. */
  covered: number | null;
  /** A cancel's quantity taken off the dish, null for all of it. */
  removed: number | null;
  /** On a row, the dish portions a cancel takes whole. */
  removedPortions: Row[] | null;
  carve: Carve | null;
  /** The prices the action sets, on the line, or on a row's stand-in lines (plan D32). */
  changes: Change[];
  /** What is written: `changes`, or on a row, each of its portions' share of them. */
  writes: Change[];
  /** On a row, every line of each stand-in line the action prices, taken or not: each gets its list
   * price, as one grouped line does before part of it is carved off (plan D32). */
  stamped: string[];
  /** The dishes among `writes` read at their a la carte price and written out of their set menus
   * (A1515-3 D31); one the action takes nothing off can be grouped straight back in. */
  released: string[];
  /** On a row, the split one grouped line's second price would record (plan D33). */
  rowSplits: AdjustmentSplit[];
  /** What the bill loses; on the whole bill or a set menu, what the discount takes itself where the held
   * discounts' working-out puts it, the one it replaces gone. */
  reduction: Decimal;
  nominal: Decimal;
  /** What the subject cost before it: on the whole bill or a set menu, its shown total without the discount it
   * replaces. */
  before: Decimal;
  /** What a comp or discount held on the bill is given on; null on a dish, an extra or a cancel. */
  held: HeldTarget | null;
  /** A held discount as the held discounts' working-out gives it; null when `held` is. */
  asked: AskedDiscount | null;
  stage: AdjustmentStage | null;
  /** Covers `pastLimits` too: one PIN approves both. */
  approval: Approval | null;
  /** The other held discounts a replacement takes past their limits, as a refusal names them. */
  pastLimits: RemovalPastLimits["named"] | null;
  /** Whether a dish's floor needed the request written and, with no `cfg`, was not judged, so
   * `approval` may be missing one the transaction will require. */
  floorUntried: boolean;
}

const ZERO = decimal("0");

/** The line as `removeFromLine` takes it, from the row the plan read. */
function voidTargetOf(line: Row): VoidTarget {
  return {
    id: line.id,
    parentLineId: line.parentLineId,
    groupId: line.groupId,
    quantity: line.quantity,
    unitPrecision: line.unitPrecision,
    unitPriceGross: line.unit,
    ticketItemId: line.ticketItemId,
    firedAt: line.ticketFiredAt,
    stationId: line.stationId,
    state: line.ticketState,
    firedQuantity: line.firedQuantity,
  };
}

/**
 * The reason's name in the operator's language, else in the venue's display language (what the
 * till screen shows an operator with no language of their own), else the reason's own name.
 */
export function reasonNameIn(
  reason: AdjustmentReason,
  operatorLocale: string | null,
  venueLocale: string,
): string {
  const language = (operatorLocale ?? venueLocale).split("-")[0]!.toLowerCase();
  const name = reason.names[language];
  return name === undefined ? reason.name : name;
}

/**
 * The part of the line covered, in thousandths, else `adjustment.quantity_invalid`: an extra is
 * covered only whole, because its quantity follows its dish.
 */
function coveredQuantity(orderId: string, line: Row, quantity: string | undefined): number {
  if (quantity === undefined) return line.quantity;
  const refused = () =>
    new AppError("adjustment.quantity_invalid", {
      workingOrderId: orderId,
      lineNo: line.lineNo,
      quantity,
    });
  const covered = quantityOfLine(quantity, line, refused);
  if (line.parentLineId !== null && covered < line.quantity) throw refused();
  return covered;
}

/** Refuses a percentage or an amount that does not fit the action. */
function refuseInvalidTerms(ask: AdjustmentAsk): void {
  if (ask.action === "discount_percent") {
    if (ask.amount !== undefined) throw invalid("amount");
    const bp = ask.percentBp;
    if (!isPercentBp(bp) || bp === 0) throw invalid("percentBp");
    return;
  }
  if (ask.percentBp !== undefined) throw invalid("percentBp");
  if (ask.action === "discount_amount") {
    const amount = ask.amount;
    if (
      amount === undefined ||
      compareDecimal(amount, ZERO) <= 0 ||
      compareDecimal(toScale(amount, MONEY_SCALE), amount) !== 0
    ) {
      throw invalid("amount");
    }
    return;
  }
  if (ask.amount !== undefined) throw invalid("amount");
}

/** The discount a percentage or an amount asks for off `base`, checked against the action. */
function requestedDiscount(ask: AdjustmentAsk, base: Decimal): Decimal {
  refuseInvalidTerms(ask);
  if (ask.action === "discount_percent") return percentReduction(base, ask.percentBp!);
  if (ask.action === "discount_amount") return ask.amount!;
  return base;
}

/** A row an adjustment prices, `quantity` of it, split off with the part of its dish covered when
 * `carved`. */
interface Subject extends SpreadSubject<Row> {
  carved: boolean;
}

/** Spread `discount` over `subjects` (plan D4, D15) and keep the rows whose price moves. */
function spread(subjects: readonly Subject[], discount: Decimal): Change[] {
  return spreadSubjects(subjects, discount).filter(
    ({ reduction }) => compareDecimal(reduction, ZERO) !== 0,
  );
}

/**
 * A whole-bill discount over the rows the bill files (plan D29): bound portions grouped as
 * {@link readLockedLines} groups them for filing, each group spread as one line at its first member's
 * line number, then the group's rows handed to its portions in ordinal order, the higher price first.
 * A group of bound portions left at two prices pushes onto `splits` the split one grouped line would
 * record (plan D33): from its first portion to its first portion at the lower price. A bill holding
 * no bound portion is spread line by line.
 */
async function spreadOverFiledRows(
  tx: Transaction,
  orderId: string,
  subjects: readonly Subject[],
  discount: Decimal,
  splits: AdjustmentSplit[],
): Promise<Change[]> {
  const bindings = await readPortionBindings(
    tx,
    subjects.map(({ row }) => row.id),
  );
  if (bindings.size === 0) return spread(subjects, discount);
  const subjectOf = new Map(subjects.map((subject) => [subject.row.id, subject]));
  const groups = (await readLockedLines(tx, orderId)).map(({ identity }) =>
    (identity.lineIds ?? [identity.id]).map((id) => subjectOf.get(id)!),
  );
  const ordinal = (subject: Subject) => bindings.get(subject.row.id)?.ordinal ?? 0;
  return spreadOverFiledGroups(groups, discount, ordinal).flatMap(
    ({ rows: priced, shares: handed }) => {
      const lower = priced[1]?.unitGross;
      const second =
        lower === undefined
          ? undefined
          : handed.find(({ rows }) => compareDecimal(rows[0]!.unitGross, lower) === 0);
      if (second !== undefined) splits.push({ from: handed[0]!.row.id, to: second.row.id });
      return handed.filter(({ reduction }) => compareDecimal(reduction, ZERO) !== 0);
    },
  );
}

/**
 * The dish lines a part of a row takes (plan D32): the last `covered` portions by line number not
 * already cancelled, so the row's first portion, which the record names, stays while any of the row
 * does. Else `adjustment.quantity_invalid`, as more than one grouped line holds is.
 */
async function takenPortions(
  tx: Transaction,
  orderId: string,
  dish: Row,
  members: readonly Row[],
  covered: number,
): Promise<Set<string>> {
  const cancelled = await readLineCancellations(
    tx,
    members.map(({ id }) => id),
  );
  const active = members.filter(({ id }) => (cancelled.get(id) ?? 0) === 0);
  const count = covered / 1000;
  if (count > active.length) {
    throw new AppError("adjustment.quantity_invalid", {
      workingOrderId: orderId,
      lineNo: dish.lineNo,
      quantity: thousandthsToDecimal(covered),
    });
  }
  return new Set(active.slice(active.length - count).map(({ id }) => id));
}

/** The dish lines, in line order, of the till row a cancel's `lineIds` names, `lineId` among them;
 * refused as {@link standInRow} refuses a row the till could not have drawn. */
export async function cancelRowMembers(
  tx: Transaction,
  orderId: string,
  lineId: string,
  lineIds: readonly string[],
): Promise<string[]> {
  const row = await standInRow(
    tx,
    orderId,
    { lineId, lineIds: [...lineIds], action: "cancel" },
    await readRows(tx, orderId),
  );
  return row.membersOf.get(row.dish.id)!.map(({ id }) => id);
}

/**
 * Everything an adjustment decides before it writes: the refusals of the bill, the
 * line, the amount and the reason's policy, and the rows it would change. A dish is
 * taken with its extras; part of one splits its extras in proportion, the part covered taking the
 * part of each. An extra is taken on its own, and only whole. `ending`'s adjustments are read as
 * ended (D59). It writes only to undo it: with `cfg`, a comp or discount on a dish or an extra,
 * under a percentage limit below 100% on a bill holding a discount, is written in a
 * savepoint rolled back, for its reason's floor to count what the held discounts take off the
 * lines it leaves (spec 7.2); with none, as outside a transaction, that floor is not judged and
 * the plan says so (`floorUntried`).
 */
export async function planAdjustment(
  tx: Transaction,
  cfg: TradingContext | null,
  ask: AdjustmentAsk,
  venueLocale: string,
  ending?: Ending,
): Promise<Plan> {
  const { orderId } = ask;
  const held = await heldTargetOf(tx, ask);
  // An open bill, a table's or a counter order.
  const revision = await discountableRevision(tx, ask, held);
  if (revision !== ask.expectedRevision) {
    throw new AppError("working_order.out_of_date", { workingOrderId: orderId, revision });
  }
  await refuseRefundInProgress(tx, [orderId]);
  await refusePendingPartPayment(tx, [orderId], "any");
  await requireOrderBillEditor(tx, orderId, ask);
  const reason = await findAdjustmentReason(tx, ask.reasonId);
  const read = await readRows(tx, orderId, ending);
  const { rows, released } = await atReleasedPrices(tx, ask, read);

  let line: Row | null = null;
  let covered: number | null = null;
  let removed: number | null = null;
  let removedPortions: Row[] | null = null;
  let carve: Carve | null = null;
  let changes: Change[] = [];
  let writes: Change[] | null = null;
  let stamped: string[] = [];
  const rowSplits: AdjustmentSplit[] = [];
  let row: StandIn | null = null;
  let view: readonly Row[] = rows;
  let reduction: Decimal;
  let nominal: Decimal;
  let before: Decimal;
  let asked: AskedDiscount | null = null;
  if (held !== null) {
    // The till names a whole bill or a set menu by `lineId` alone: neither is a row of portions.
    if (ask.lineIds !== undefined) throw invalid("lineIds");
    if (held.kind === "bill") {
      if (ask.action === "cancel" || ask.action === "comp") throw invalid("lineId");
      if (ask.quantity !== undefined) throw invalid("quantity");
      // Spread over the stored prices only for its refusals: what it takes is the working-out's.
      await spreadOverFiledRows(
        tx,
        orderId,
        withExactness(
          rows.map((row) => ({ row, quantity: row.quantity, carved: false })),
          exactOnWholeBill(rows),
        ),
        requestedDiscount(ask, sumDecimals(rows.map((row) => lineGross(row, row.quantity)))),
        rowSplits,
      );
      nominal = sumDecimals(rows.map((row) => listValue(row, row.quantity)));
    } else {
      line = rows.find((row) => row.id === held.lineId)!;
      if (coveredQuantity(orderId, line, ask.quantity) < line.quantity) {
        throw new AppError("adjustment.quantity_invalid", {
          workingOrderId: orderId,
          lineNo: line.lineNo,
          quantity: ask.quantity!,
        });
      }
      const family = [line, ...setMenuDishes(line, rows)];
      refuseInvalidTerms(ask);
      nominal = sumDecimals(family.map((row) => listValue(row, row.quantity)));
    }
    asked = await workOutAsked(tx, ask, held);
    changes = askedChanges(asked, rows);
    before = asked.standing;
    reduction = asked.takes;
  } else {
    line = rows.find((row) => row.id === ask.lineId) ?? null;
    if (line === null)
      throw new AppError("tab.line_not_found", { tabId: orderId, lineId: ask.lineId! });
    if (ask.action === "cancel" && line.setMenuRole === "set_menu")
      throw new AppError("set_menu.worked_out_by_bill", {});
    if (ask.lineIds !== undefined) {
      row = await standInRow(tx, orderId, ask, rows);
      ({ line, view } = row);
    }
    const target = line;
    // An extra has no extras of its own, so it is a family of one.
    const family = [
      target,
      ...view.filter((other) => other.parentLineId === target.id),
      ...setMenuDishes(target, view),
    ];
    covered = coveredQuantity(orderId, target, ask.quantity);
    const partial = covered < target.quantity;
    const weighed = (target.unitPrecision ?? 0) > 0;
    if (ask.action === "cancel") {
      if (ask.percentBp !== undefined) throw invalid("percentBp");
      if (ask.amount !== undefined) throw invalid("amount");
      if (row === null) {
        const cancelled = await readLineCancellations(tx, [target.id]);
        if (covered > serviceQuantities(target.quantity, 0, cancelled.get(target.id) ?? 0).active)
          throw new AppError("adjustment.quantity_invalid", {
            workingOrderId: orderId,
            lineNo: target.lineNo,
            quantity: ask.quantity ?? thousandthsToDecimal(covered),
          });
        removed = partial ? covered : null;
      } else {
        const members = row.membersOf.get(target.id)!;
        const taken = await takenPortions(tx, orderId, target, members, covered);
        removedPortions = members.filter((one) => taken.has(one.id));
      }
      const left = familyAt(family, target.quantity - covered);
      reduction = sumDecimals(
        family.map((row) =>
          subtractDecimal(lineGross(row, row.quantity), lineGross(row, left.get(row.id)!)),
        ),
      );
      nominal = sumDecimals(family.map((row) => listValue(row, row.quantity - left.get(row.id)!)));
      before = reduction;
    } else {
      // Part of a weighed line, carved off, can round to totals whose sum is not the line's: 0.005 kg
      // at €1.00/kg is €0.01, while 0.002 kg and 0.003 kg are €0.00 each.
      // Refused even when exactly representable: the owner's decision of 2026-09-30,
      // docs/backlog/till.md, Decisions and deliberate limits, "Part of a weighed line stays refused".
      if (partial && weighed) {
        throw new AppError("adjustment.weighed_partial", {
          workingOrderId: orderId,
          lineNo: target.lineNo,
        });
      }
      const standingFor = (one: Row) => (row === null ? [one] : row.membersOf.get(one.id)!);
      const exactness = ({ row: standIn, quantity }: { row: Row; quantity: number }) =>
        portionExactness(
          row === null
            ? [{ row: standIn, quantity }]
            : standingFor(standIn).map((member) => ({ row: member, quantity: member.quantity })),
        );
      let subjects: Subject[];
      if (partial) {
        carve = { lineNo: target.lineNo, quantity: covered };
        const carved = familyAt(family, covered);
        const kept = familyAt(family, target.quantity - covered);
        // An extra that is not a whole count a dish would split into parts that do not add up to it,
        // whatever part is asked: no part of such a dish can be taken, only the whole.
        if (family.some((row) => carved.get(row.id)! + kept.get(row.id)! !== row.quantity)) {
          throw new AppError("adjustment.quantity_invalid", {
            workingOrderId: orderId,
            lineNo: target.lineNo,
            quantity: ask.quantity!,
          });
        }
        subjects = withExactness(
          family.map((row) => ({ row, quantity: carved.get(row.id)!, carved: true })),
          () => family.length === 1,
          exactness,
        );
      } else {
        subjects = withExactness(
          family.map((row) => ({ row, quantity: row.quantity, carved: false })),
          () => takesAlone(family, target),
          exactness,
        );
      }
      before = sumDecimals(subjects.map(({ row, quantity }) => lineGross(row, quantity)));
      const discount = requestedDiscount(ask, before);
      changes = ask.action === "comp" ? zeroedRows(subjects) : spread(subjects, discount);
      if (row !== null) {
        const { membersOf } = row;
        const taken = partial
          ? await takenPortions(tx, orderId, target, membersOf.get(target.id)!, covered)
          : null;
        const takenOf = (standIn: Row) =>
          membersOf
            .get(standIn.id)!
            .filter((member) => taken === null || taken.has(member.parentLineId ?? member.id));
        // The part is carved off the line and each of its extras, as on one grouped line (plan D33).
        if (taken !== null) {
          for (const standIn of family) {
            rowSplits.push({ from: standingFor(standIn)[0]!.id, to: takenOf(standIn)[0]!.id });
          }
        }
        stamped = changes.flatMap((change) => standingFor(change.row).map((one) => one.id));
        writes = changes.flatMap((change) => {
          const portions = handOutRows(
            takenOf(change.row).map((member) => ({
              row: member,
              quantity: member.quantity,
              carved: false,
            })),
            change.rows,
          );
          // The line's second price is split off it, as on one grouped line (plan D33).
          const lower = change.rows[1];
          if (lower !== undefined) {
            rowSplits.push({
              from: portions[0]!.row.id,
              to: portions.find(
                (portion) => compareDecimal(portion.rows[0]!.unitGross, lower.unitGross) === 0,
              )!.row.id,
            });
          }
          return portions;
        });
      }
      reduction = sumDecimals(changes.map((change) => change.reduction));
      nominal = sumDecimals(subjects.map(({ row, quantity }) => listValue(row, quantity)));
    }
  }

  if (ask.action !== "cancel" && compareDecimal(reduction, ZERO) === 0) {
    throw new AppError("adjustment.no_reduction", { workingOrderId: orderId });
  }
  const [actor] = await tx
    .select({ locale: persons.locale })
    .from(persons)
    .where(eq(persons.id, ask.operatorId));
  if (actor === undefined) throw new AppError("person.not_found", { personId: ask.operatorId });
  const actorPermissions = (await readPersonAuthority(tx, ask.operatorId)).permissions;
  const stage = line === null ? null : stageOf(dishOf(line, view));
  const maxBillComp =
    ask.action === "cancel" ? null : (await readAdjustmentSettings(tx)).maxBillComp;
  const written = writes ?? changes;
  const releasedIds = written.flatMap(({ row }) => (released.has(row.id) ? [row.id] : []));
  const { verdict, floorUntried } =
    ask.action === "cancel"
      ? {
          verdict: evaluateCancel(reason, { actorPermissions, note: ask.note, stage: stage! }),
          floorUntried: false,
        }
      : await judgeComp(tx, reason, {
          orderId,
          ended: ending?.adjustmentIds,
          action: ask.action,
          rows,
          writes: written,
          carve,
          reduction,
          before,
          actorPermissions,
          maxBillComp,
          note: ask.note,
          replaces: ask.replacesDiscountId,
          asked,
          afterWrite:
            cfg === null || asked !== null
              ? null
              : (read) =>
                  withWriteUndone(tx, async () => {
                    // As `applyAdjustment` does before it plans; nothing is left to end when it has.
                    await endReplacedOnSetMenu(tx, ask);
                    const { partOf } = await writeDishAdjustment(tx, cfg, orderId, {
                      released: releasedIds,
                      carve,
                      writes: written,
                      stamped,
                    });
                    return read(partOf);
                  }),
        });
  if (verdict.kind === "refused") throw new AppError(verdict.code, {});
  if (asked !== null) refuseExceedingAmount(asked, ask);
  const past = await replacementPastLimits(tx, ask, held);
  return {
    reason,
    reasonName: reasonNameIn(reason, actor.locale, venueLocale),
    maxBillComp,
    rows: read,
    line,
    covered,
    removed,
    removedPortions,
    carve,
    changes,
    writes: written,
    stamped,
    released: releasedIds,
    rowSplits,
    reduction,
    nominal,
    before,
    asked,
    stage,
    held,
    approval: verdict.kind === "needs_approval" ? verdict.approval : (past?.approval ?? null),
    pastLimits: past?.named ?? null,
    floorUntried,
  };
}

/** The line's dish: the line itself, or the dish an extra belongs to, whose stage it shares. */
function dishOf(line: Row, rows: readonly Row[]): Row {
  return line.parentLineId === null ? line : rows.find((row) => row.id === line.parentLineId)!;
}

/** What the adjustment would do, leaving the bill as it was: the same plan {@link applyAdjustment}
 * writes, and its refusals of a bill left below its advances or raised past the simplified-invoice
 * limit. To judge a dish's floor on a bill holding discounts it writes the adjustment and undoes it
 * ({@link planAdjustment}). */
export async function previewAdjustment(
  tx: Transaction,
  cfg: TradingContext,
  ask: AdjustmentAsk,
  venueLocale: string,
): Promise<AdjustmentPreview> {
  const noticed = await requireOpenNotice(tx, ask);
  const replacing = await setMenuReplacement(tx, ask);
  const ending =
    replacing?.ending ??
    (await discountsCancelledBy(tx, ask, () => planAdjustment(tx, cfg, ask, venueLocale)));
  // A held discount replacing a written one is worked out on the prices ending it restores.
  const shownNow = replacing === null ? null : await storedOrderTotal(tx, ask.orderId);
  const plan =
    replacing === null
      ? await planAdjustment(tx, cfg, ask, venueLocale, ending)
      : await withWriteUndone(tx, async () => {
          await endReplacedOnSetMenu(tx, ask);
          return planAdjustment(tx, cfg, ask, venueLocale);
        });
  requireNoticedLineTaken(noticed, plan.writes);
  const regrouped =
    ask.action === "cancel"
      ? await regroupDropOfRemoval(
          tx,
          ask.orderId,
          (plan.removedPortions ?? [plan.line!]).map(voidTargetOf),
          plan.removed,
          ending,
        )
      : 0;
  const lines =
    ask.action === "cancel"
      ? [
          {
            lineId: plan.line!.id,
            lineNo: plan.line!.lineNo,
            reduction: money(plan.reduction),
            rows: [],
          },
        ]
      : plan.changes.map((change) => ({
          lineId: change.row.id,
          lineNo: change.row.lineNo,
          reduction: money(change.reduction),
          rows: change.rows.map((row) => ({
            quantity: row.quantity,
            unitGross: money(row.unitGross),
          })),
        }));
  const reduction = addDecimal(plan.reduction, centsToDecimal(regrouped));
  const replaces = replacing?.replaces ?? (await heldReplacement(tx, ask, plan.held));
  // The trial write wakes commit observers even when its savepoint rolls back, so it runs only where
  // the lines alone would show the wrong figures: a cancel or a dish change can break up a set menu
  // whose discount the bill holds, and money received must be judged against the held discounts.
  const pending = plan.asked === null ? await readPendingDiscounts(tx, [ask.orderId]) : [];
  const shown =
    pending.length > 0 &&
    (ask.action === "cancel" ||
      pending.some(({ setMenuId }) => setMenuId !== null) ||
      (await readPaymentRows(tx, [ask.orderId])).rows.some(({ state }) => state === "received"))
      ? await previewDiscountedTotal(tx, cfg, ask, plan)
      : null;
  const billTotal =
    plan.asked !== null
      ? { before: shownNow ?? plan.asked.now, after: plan.asked.after }
      : (shown ??
        (await billTotalOf(
          tx,
          ask.orderId,
          plan,
          ask.action === "cancel" ? reduction : null,
          ending,
        )));
  await refuseBelowAdvances(tx, ask.orderId, async () => billTotal.after);
  if (ask.action !== "cancel") {
    await refuseOrderOverSimplifiedLimit(tx, cfg, ask.orderId, billTotal.before, billTotal.after);
  }
  return {
    reduction: money(reduction),
    nominalValue: money(plan.nominal),
    billTotal: { before: money(billTotal.before), after: money(billTotal.after) },
    needsApproval: plan.approval === null ? null : wireApproval(plan.approval),
    lines,
    ...(replaces === null ? {} : { replaces }),
    ...(plan.pastLimits === null ? {} : { pastLimits: plan.pastLimits }),
  };
}

async function previewDiscountedTotal(
  tx: Transaction,
  cfg: TradingContext,
  ask: AdjustmentAsk,
  plan: Plan,
): Promise<{ before: Decimal; after: Decimal }> {
  const before = await storedOrderTotal(tx, ask.orderId);
  const after = await withWriteUndone(tx, async () => {
    await endReplacedOnSetMenu(tx, ask);
    await endDiscountsCancelledBy(tx, ask, async () => plan);
    if (ask.action === "cancel") await cancelPlanned(tx, cfg, ask, plan);
    else await writeDishAdjustment(tx, cfg, ask.orderId, plan);
    return storedOrderTotal(tx, ask.orderId);
  });
  return { before, after };
}

/** Removes what the cancel `plan` takes, answering what working the bill's set menus out again
 * took off, in cents. */
function cancelPlanned(
  tx: Transaction,
  cfg: TradingContext,
  args: AdjustmentAsk & Pick<AdjustmentArgs, "preparationStarted">,
  plan: Plan,
  activity?: Parameters<typeof removeFromLine>[6],
): Promise<number> {
  const { orderId, operatorId, preparationStarted } = args;
  return plan.removedPortions === null
    ? removeFromLine(
        tx,
        cfg,
        orderId,
        voidTargetOf(plan.line!),
        plan.removed,
        operatorId,
        activity,
        preparationStarted,
      )
    : removePortions(
        tx,
        cfg,
        orderId,
        plan.removedPortions.map(voidTargetOf),
        operatorId,
        activity,
        preparationStarted,
      );
}

/** The approver, verified by PIN, when the plan needs one (plan D6); a refusal carries `named`. */
export async function approvedBy(
  tx: Transaction,
  approval: Approval | null,
  approver: AdjustmentArgs["approver"],
  named: Omit<ErrorParams["adjustment.approval_required"], "approval"> = {},
): Promise<string | null> {
  if (approval === null) return null;
  const refused = () =>
    new AppError("adjustment.approval_required", { approval: approval.by, ...named });
  if (approver === undefined) throw refused();
  const { personId, pin, checked, attempts } = approver;
  const { authority } = await verifyThrottledCredential(tx, personId, pin, attempts, checked);
  if (!approves(approval, authority.permissions)) throw refused();
  return approver.personId;
}

/**
 * Apply a cancellation, comp or discount to an open bill, a table's or a counter order, at most once
 * per submission id on the bill (plan D8): a cancel removes the part ({@link removeFromLine}),
 * telling the kitchen about a dish it had, or about the dish a cancelled extra came off; a comp or a
 * discount on a dish or an extra lowers the prices by plan D4 and D15, one on the whole bill or a
 * set menu is held on the bill ({@link giveHeldDiscount}), and neither tells the kitchen. It moves the bill's revision on, and its party's when it has one, and records one
 * adjustment. The PIN never enters the recorded command. `venueLocale` is the venue's display
 * language, which names the reason for an operator with no language of their own.
 */
export async function applyAdjustment(
  tx: Transaction,
  cfg: TradingContext,
  args: AdjustmentArgs & { admission: TradingAdmission },
  venueLocale: string,
  attendance?: OrderAttendance,
  complete?: () => Promise<TillSaleResult | null>,
): Promise<{ adjustmentIds: string[]; revision: number; invoice?: TillSaleResult }> {
  const { submissionId, approver, admission, ...command } = args;
  await requireEconomicWrite(tx, cfg, admission);
  const expectedEdit =
    args.expectedEdit == null ? args.expectedEdit : parseBillEditExpected(args.expectedEdit);
  return runServiceCommand(
    tx,
    { kind: "bill", workingOrderId: args.orderId },
    submissionId,
    "adjustment.apply",
    { ...command, expectedEdit, approverId: approver?.personId },
    async () => {
      const noticed = await requireOpenNotice(tx, args);
      const before = args.action === "cancel" ? null : await totalBeforeEdit(tx, cfg, args.orderId);
      await endReplacedOnSetMenu(tx, args);
      await endDiscountsCancelledBy(tx, args, () => planAdjustment(tx, cfg, args, venueLocale));
      const plan = await planAdjustment(tx, cfg, args, venueLocale);
      requireNoticedLineTaken(noticed, plan.writes);
      const approved = await approvedBy(tx, plan.approval, approver, plan.pastLimits ?? {});
      if (plan.held !== null) {
        return giveHeldDiscount(tx, args, plan, plan.held, approved, attendance, complete);
      }
      const activity =
        attendance === undefined
          ? undefined
          : { recorder: attendance.recorder, at: attendance.clock.now().instant.toISOString() };
      let splits: AdjustmentSplit[] = [];
      let taken: LineReduction[] = [];
      // A cancel records the bill's whole drop, its set menus worked out again included (D24).
      let regrouped = 0;
      if (args.action === "cancel") {
        regrouped = await cancelPlanned(tx, cfg, args, plan, activity);
      } else {
        const repriced = await writeDishAdjustment(tx, cfg, args.orderId, plan);
        splits = [...repriced.splits, ...plan.rowSplits];
        taken = repriced.taken;
        await bumpRevision(tx, [args.orderId]);
        await refuseAdjustedTotal(tx, cfg, args.orderId, before);
        await partyAfterEdit(tx, args.orderId, [], args.operatorId, activity);
      }
      const { line } = plan;
      const id = await recordAdjustment(tx, {
        workingOrderId: args.orderId,
        line:
          line === null
            ? null
            : {
                id: line.id,
                name: staffPresentationName(line),
                quantity: thousandthsToDecimal(line.quantity),
                listUnitPriceGross: centsToDecimal(line.list ?? line.unit),
                creditedTo: line.creditedTo,
                stage: plan.stage!,
              },
        splits,
        quantity: plan.covered === null ? null : thousandthsToDecimal(plan.covered),
        reason: {
          id: plan.reason.id,
          name: plan.reasonName,
          policy: policySnapshotOf(plan.reason, { maxBillComp: plan.maxBillComp }),
        },
        action: args.action,
        percentBp: args.action === "discount_percent" ? args.percentBp! : null,
        beforeAmount: addDecimal(plan.before, centsToDecimal(regrouped)),
        afterAmount: subtractDecimal(plan.before, plan.reduction),
        reduction: addDecimal(plan.reduction, centsToDecimal(regrouped)),
        nominalValue: plan.nominal,
        requestedBy: args.operatorId,
        approvedBy: approved,
        note: args.note,
        preparationStarted: args.recordedPreparationStarted ?? null,
        reappliesAdjustmentId: args.reapplies ?? null,
      });
      if (taken.length > 0) {
        await insertInChunks(
          tx,
          adjustmentLines,
          taken.map(({ lineId, reduction, quantity }) => ({
            adjustmentId: id,
            lineId,
            reduction: decimalToCents(reduction),
            quantity,
          })),
        );
      }
      const revision = await readOrderRevision(tx, args.orderId);
      if (attendance !== undefined) {
        await captureOrderEdit(
          tx,
          attendance,
          args.orderId,
          args.operatorId,
          revision,
          "adjustment",
          activity?.at,
        );
      }
      const invoice = await complete?.();
      return { adjustmentIds: [id], revision, ...(invoice == null ? {} : { invoice }) };
    },
    cfg.madeHereSink,
  );
}
