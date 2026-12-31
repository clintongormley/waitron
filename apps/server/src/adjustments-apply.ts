import type { TillSaleResult } from "./till-sale.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
import { eq } from "drizzle-orm";
import {
  approves,
  evaluateCancel,
  exactOnWholeBill,
  findAdjustmentReason,
  handOutRows,
  lineGross,
  policySnapshotOf,
  portionExactness,
  readAdjustmentSettings,
  readPendingDiscounts,
  recordAdjustment,
  takesAlone,
  withExactness,
  zeroedRows,
  type AdjustmentAction,
  type AdjustmentReason,
  type AdjustmentSplit,
  type AdjustmentStage,
  type Approval,
} from "@waitron/adjustments";
import { staffPresentationName } from "@waitron/menu";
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
  subtractDecimal,
  sumDecimals,
  thousandthsToDecimal,
  type Decimal,
} from "@waitron/shared";
import {
  dishOf,
  familyAt,
  familyOf,
  listValue,
  oneRowOf,
  readRows,
  stageOf,
  standInRow,
  wireApproval,
  type Row,
  type StandIn,
  type WireApproval,
} from "./adjustment-rows.js";
import { invalid, money } from "./bill-allocation.js";
import { refuseInvalidTerms, requestedDiscount } from "./adjustments-terms.js";
import { refuseBelowAdvances } from "./bill-advances.js";
import { runServiceCommand } from "./parties.js";
import { requireOrderBillEditor, parseBillEditExpected } from "./bill-editing.js";
import type { BillEditExpected } from "./order-drafts.js";
import type { TradingContext } from "./trading-context.js";
import type { Carve, Change } from "./adjustment-reprice.js";
import {
  quantityOfLine,
  regroupDropOfRemoval,
  type MenuRegroup,
  removeFromLine,
  removePortions,
  type VoidTarget,
} from "./working-order-removal.js";
import { refusePendingPartPayment, refuseRefundInProgress } from "./working-order-edit-state.js";
import {
  discountableRevision,
  giveHeldDiscount,
  heldReplacement,
  heldDishFigures,
  type Giving,
  replacingDishTotal,
  heldTargetOf,
  type HeldDishFigures,
  type HeldTarget,
} from "./bill-discounts-give.js";
import {
  refuseExceedingAmount,
  workOutAsked,
  type AskedDiscount,
} from "./bill-discounts-standing.js";
import { askedChanges, judgeComp } from "./adjustment-limits.js";
import { replacementPastLimits, type RemovalPastLimits } from "./bill-discounts-remove-limits.js";
import { readTakingOff, recordTakeOff } from "./reopening-take-offs.js";
import { setMenuDishes, type Replaced } from "./set-menu-adjustment.js";
import { atReleasedPrices } from "./set-menu-dish-release.js";
import { regroupAfterCancels } from "./set-menu-regroup.js";
import { withWriteUndone } from "./undone-write.js";
import {
  refuseOrderOverSimplifiedLimit,
  storedOrderTotal,
  totalBeforeEdit,
} from "./stored-order-lines.js";
import {
  captureOrderEdit,
  type OrderAttendance,
  readOrderRevision,
} from "./working-order-context.js";
import { spread, spreadOverFiledRows, type Subject } from "./adjustment-spread.js";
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
  reasonId: string | null;
  action: AdjustmentAction;
  /** How much of the line; absent for all of it. An extra is taken only whole. */
  quantity?: string;
  percentBp?: number;
  amount?: Decimal;
  note: string | null;
  operatorId: string;
  /** The held discount this one replaces, deleted as this one is given (plan A1621 D22). */
  replacesDiscountId?: string;
}

export interface AdjustmentArgs extends AdjustmentAsk {
  submissionId: string;
  /** The waiter's answer; true marks every void notice of the family started. */
  preparationStarted?: boolean;
  /** What a cancel row records as started; unlike `preparationStarted`, it touches no notice. */
  recordedPreparationStarted?: boolean;
  /** Finish table queues the kitchen's slips and notices for its cancels together, and checks the
   * bill's payments on account once all its dishes are off. */
  atFinish?: true;
  reopeningApprover?: string | null;
  menuRegroup?: MenuRegroup;
  paymentMode?: "fixed-online-allowed";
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
  reason: AdjustmentReason | null;
  reasonName: string | null;
  maxBillComp: Decimal | null;
  /** Every line of the bill as {@link readRows} read it, before any dish was released. */
  rows: readonly Row[];
  /** The dish or the extra the action names; null on a bill-level discount. */
  line: Row | null;
  /** The part of the line covered, in thousandths; null on a bill-level discount. */
  covered: number | null;
  /** A cancel's quantity taken off the dish, null for all of it. */
  removed: number | null;
  /** On a row, the dish portions a cancel takes whole, or a discount held on them takes. */
  portions: Row[] | null;
  carve: Carve | null;
  /** The prices the action sets, on the line, or on a row's stand-in lines (plan D32). */
  changes: Change[];
  /** What is written: `changes`, or on a row, each of its portions' share of them. */
  writes: Change[];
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
  /** What a comp or discount held on the bill is given on; null on a cancel. */
  held: HeldTarget | null;
  /** A held discount as the held discounts' working-out gives it; null when `held` is, and on a
   * dish or an extra. */
  asked: AskedDiscount | null;
  /** A dish's held discount as holding it works out, which `reduction` and `approval` count, with
   * what the save held for it (`given`). Null for anything but a discount held on a dish or an
   * extra; where the dish is no till row and only part of its line is taken, on a bill that holds
   * no discount and no set menu, so its own lines show what it takes; and where it had to be given
   * to be worked out and there was no `cfg` to write with (`floorUntried`). */
  dish: HeldDishFigures | null;
  stage: AdjustmentStage | null;
  /** Covers `pastLimits` too: one PIN approves both. */
  approval: Approval | null;
  /** The other held discounts a replacement takes past their limits, as a refusal names them. */
  pastLimits: RemovalPastLimits["named"] | null;
  /** Whether a dish's floor, or what a dish's held discount takes, needed the request written
   * and, with no `cfg`, was not judged, so `approval` may be missing one the transaction will
   * require. */
  floorUntried: boolean;
}

const ZERO = decimal("0");

/** The line as `removeFromLine` takes it, from the row the plan read. */
export function voidTargetOf(line: Row): VoidTarget {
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
 * The reason's name in the operator's language, else in `fallbackLocale` (the request's language,
 * else the venue's), else the reason's own name.
 */
export function reasonNameIn(
  reason: AdjustmentReason,
  operatorLocale: string | null,
  fallbackLocale: string,
): string {
  const language = (operatorLocale ?? fallbackLocale).split("-")[0]!.toLowerCase();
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
 * null where {@link oneRowOf} finds no row the till could have drawn. */
export async function cancelRowMembers(
  tx: Transaction,
  orderId: string,
  lineId: string,
  lineIds: readonly string[],
): Promise<string[] | null> {
  const row = await oneRowOf(
    tx,
    orderId,
    { lineId, lineIds: [...lineIds], action: "cancel" },
    await readRows(tx, orderId),
  );
  return row && row.membersOf.get(row.dish.id)!.map(({ id }) => id);
}

/** The bill's total now, from its rows, and once `drop` comes off it. */
function rowsTotalLess(rows: readonly Row[], drop: Decimal): { before: Decimal; after: Decimal } {
  const before = centsToDecimal(rows.reduce((sum, { lineTotal }) => sum + lineTotal, 0));
  return { before, after: subtractDecimal(before, drop) };
}

/**
 * Everything an adjustment decides before it writes: the refusals of the bill, the
 * line, the amount and the reason's policy, and the rows it would change. A dish is
 * taken with its extras; part of one splits its extras in proportion, the part covered taking the
 * part of each. An extra is taken on its own, and only whole. A comp or discount naming no line of
 * the bill is refused (`tab.line_not_found`); every other is held ({@link heldTargetOf}). It writes
 * only to undo it, except with `giving`: a dish's held discount on a till row, or one that releases
 * or splits its dish on a bill holding a discount or set menus, is given and undone
 * ({@link heldDishFigures}), for its limits to judge what holding it takes; with `giving`, as the
 * save plans, it is given and kept, and the plan's `dish.given` says what it holds.
 * With no `cfg`, as outside a transaction, a dish's discount that would have to be given is not
 * judged, and the plan says so (`floorUntried`).
 */
export async function planAdjustment(
  tx: Transaction,
  cfg: TradingContext | null,
  ask: AdjustmentAsk & Pick<AdjustmentArgs, "recordedPreparationStarted" | "paymentMode">,
  fallbackLocale: string,
  giving?: Giving,
): Promise<Plan> {
  const { orderId } = ask;
  const held = await heldTargetOf(tx, ask);
  // An open bill, a table's or a counter order.
  const revision = await discountableRevision(tx, ask, held);
  if (revision !== ask.expectedRevision) {
    throw new AppError("working_order.out_of_date", { workingOrderId: orderId, revision });
  }
  await refuseRefundInProgress(tx, [orderId]);
  await refusePendingPartPayment(
    tx,
    [orderId],
    "any",
    ask.action === "cancel" ? ask.paymentMode : undefined,
  );
  await requireOrderBillEditor(tx, orderId, ask);
  if (
    ask.reasonId === null &&
    (ask.action !== "cancel" || ask.recordedPreparationStarted !== false)
  )
    throw invalid("reasonId");
  const reason = ask.reasonId === null ? null : await findAdjustmentReason(tx, ask.reasonId);
  const read = await readRows(tx, orderId);
  const { rows, released } = await atReleasedPrices(tx, ask, read);

  let line: Row | null = null;
  let covered: number | null = null;
  let removed: number | null = null;
  let portions: Row[] | null = null;
  let carve: Carve | null = null;
  let changes: Change[] = [];
  let writes: Change[] | null = null;
  const rowSplits: AdjustmentSplit[] = [];
  let row: StandIn | null = null;
  let view: readonly Row[] = rows;
  let reduction: Decimal;
  let nominal: Decimal;
  let before: Decimal;
  let asked: AskedDiscount | null = null;
  if (held !== null && held.kind !== "line") {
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
    const family = [...familyOf(target, view), ...setMenuDishes(target, view)];
    covered = coveredQuantity(orderId, target, ask.quantity);
    const partial = covered < target.quantity;
    if (ask.action === "cancel") {
      if (ask.percentBp !== undefined) throw invalid("percentBp");
      if (ask.amount !== undefined) throw invalid("amount");
      const dish = dishOf(target, view);
      const alreadyServed = () =>
        new AppError("ticket.already_served", { workingOrderId: orderId, lineId: dish.id });
      if (target.parentLineId !== null && dish.servedQuantity > 0) throw alreadyServed();
      if (row === null) {
        const cancelled = await readLineCancellations(tx, [target.id]);
        const { remaining, served } = serviceQuantities(
          target.quantity,
          target.servedQuantity,
          cancelled.get(target.id) ?? 0,
        );
        if (remaining === 0 && served > 0) throw alreadyServed();
        if (covered > remaining)
          throw new AppError("adjustment.quantity_invalid", {
            workingOrderId: orderId,
            lineNo: target.lineNo,
            quantity: ask.quantity ?? thousandthsToDecimal(covered),
          });
        removed = partial ? covered : null;
      } else {
        const members = row.membersOf.get(target.id)!;
        const eligible = members.filter((one) => one.servedQuantity === 0);
        if (eligible.length === 0) throw alreadyServed();
        const taken = await takenPortions(tx, orderId, target, eligible, covered);
        portions = members.filter((one) => taken.has(one.id));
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
      // Splitting a measured line can change its rounded total. Exact splits are refused too
      // (docs/backlog/till.md, Decisions and deliberate limits).
      const measured = (target.unitPrecision ?? 0) > 0 || !target.countAsPortions;
      if (partial && measured) {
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
        if (held !== null)
          portions = membersOf.get(target.id)!.filter((one) => taken?.has(one.id) ?? true);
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

  const [actor] = await tx
    .select({ locale: persons.locale })
    .from(persons)
    .where(eq(persons.id, ask.operatorId));
  if (actor === undefined) throw new AppError("person.not_found", { personId: ask.operatorId });
  const reasonName = reason === null ? null : reasonNameIn(reason, actor.locale, fallbackLocale);
  const maxBillComp =
    ask.action === "cancel" ? null : (await readAdjustmentSettings(tx)).maxBillComp;
  const written = writes ?? changes;
  const releasedIds = written.flatMap(({ row }) => (released.has(row.id) ? [row.id] : []));
  const stage = line === null ? null : stageOf(dishOf(line, view));
  // A dish's held discount is judged on what holding it takes, worked out per portion.
  const figures =
    held?.kind === "line"
      ? await heldDishFigures(
          tx,
          cfg,
          ask,
          {
            reason,
            reasonName,
            maxBillComp,
            asked,
            released: releasedIds,
            portions,
            line,
            carve,
            rowSplits,
            stage,
            changes,
            rows: read,
          },
          held,
          giving,
        )
      : null;
  // Holding it for real waits until the limits have read the bill as it stands without it.
  const hold = typeof figures === "function" ? figures : undefined;
  let dish = figures === "untried" || typeof figures === "function" ? null : figures;
  if (dish !== null) reduction = dish.takes;
  // A discount held for real that takes nothing is refused as it is held.
  if (hold === undefined && ask.action !== "cancel" && compareDecimal(reduction, ZERO) === 0) {
    throw new AppError("adjustment.no_reduction", { workingOrderId: orderId });
  }
  const past = await replacementPastLimits(tx, ask, held);
  const actorPermissions = (await readPersonAuthority(tx, ask.operatorId)).permissions;
  const { verdict, floorUntried } =
    ask.action === "cancel"
      ? {
          verdict:
            reason === null
              ? { kind: "allowed" as const }
              : evaluateCancel(reason, {
                  actorPermissions,
                  note: ask.note,
                  // At Finish, sending a dish to the kitchen does not mean preparation started.
                  stage: ask.recordedPreparationStarted === false ? "unsent" : stage!,
                }),
          floorUntried: false,
        }
      : await judgeComp(tx, reason!, {
          orderId,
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
          heldDish: dish,
          ...(hold === undefined
            ? {}
            : {
                hold: async () => {
                  dish = await hold();
                  reduction = dish.takes;
                  return { reduction, heldDish: dish };
                },
              }),
        });
  if (verdict.kind === "refused") throw new AppError(verdict.code, {});
  if (asked !== null) refuseExceedingAmount(asked, ask);
  return {
    reason,
    reasonName,
    maxBillComp,
    rows: read,
    line,
    covered,
    removed,
    portions,
    carve,
    changes,
    writes: written,
    released: releasedIds,
    rowSplits,
    reduction,
    nominal,
    before,
    asked,
    dish,
    stage,
    held,
    approval: verdict.kind === "needs_approval" ? verdict.approval : (past?.approval ?? null),
    pastLimits: past?.named ?? null,
    floorUntried: floorUntried || figures === "untried",
  };
}

/** What the adjustment would do, leaving the bill as it was: the same plan {@link applyAdjustment}
 * writes, and its refusals of a bill left below its advances or raised past the simplified-invoice
 * limit. Where {@link planAdjustment} writes and undoes, so does it. */
export async function previewAdjustment(
  tx: Transaction,
  cfg: TradingContext,
  ask: AdjustmentAsk,
  fallbackLocale: string,
): Promise<AdjustmentPreview> {
  const plan = await planAdjustment(tx, cfg, ask, fallbackLocale);
  const regrouped =
    ask.action === "cancel"
      ? await regroupDropOfRemoval(
          tx,
          ask.orderId,
          (plan.portions ?? [plan.line!]).map(voidTargetOf),
          plan.removed,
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
  const swapped = await replacingDishTotal(tx, cfg, ask, plan);
  const { dish } = plan;
  const reduction = swapped?.takes ?? addDecimal(plan.reduction, centsToDecimal(regrouped));
  const replaces = await heldReplacement(tx, ask, plan.held);
  // `previewDiscountedTotal` writes the cancel and undoes it, so it runs only for a cancel on a bill
  // holding discounts, whose lines alone show the wrong figures.
  const shown =
    dish ??
    (ask.action === "cancel" && (await readPendingDiscounts(tx, [ask.orderId])).length > 0
      ? await previewDiscountedTotal(tx, cfg, ask, plan)
      : null);
  const billTotal =
    swapped ??
    (plan.asked !== null
      ? { before: plan.asked.now, after: plan.asked.after }
      : (shown ?? rowsTotalLess(plan.rows, reduction)));
  await refuseBelowAdvances(tx, ask.orderId, async () => billTotal.after, "adjustment");
  if (ask.action !== "cancel") {
    await refuseOrderOverSimplifiedLimit(tx, cfg, ask.orderId, billTotal.before, billTotal.after);
  }
  return {
    reduction: money(reduction),
    nominalValue: money(plan.nominal),
    billTotal: { before: money(billTotal.before), after: money(billTotal.after) },
    needsApproval: plan.approval === null ? null : wireApproval(plan.approval),
    lines: dish?.lines ?? lines,
    ...(replaces === null ? {} : { replaces }),
    ...(plan.pastLimits === null ? {} : { pastLimits: plan.pastLimits }),
  };
}

/** The bill's stored total before and after the cancel `plan`, the cancel then undone. */
async function previewDiscountedTotal(
  tx: Transaction,
  cfg: TradingContext,
  ask: AdjustmentAsk,
  plan: Plan,
): Promise<{ before: Decimal; after: Decimal }> {
  const before = await storedOrderTotal(tx, ask.orderId);
  const after = await withWriteUndone(tx, async () => {
    await cancelPlanned(tx, cfg, ask, plan);
    return storedOrderTotal(tx, ask.orderId);
  });
  return { before, after };
}

/** Removes what the cancel `plan` takes, answering what working the bill's set menus out again
 * took off, in cents. */
function cancelPlanned(
  tx: Transaction,
  cfg: TradingContext,
  args: AdjustmentAsk &
    Pick<AdjustmentArgs, "preparationStarted" | "atFinish" | "paymentMode" | "menuRegroup">,
  plan: Plan,
  activity?: Parameters<typeof removeFromLine>[6],
): Promise<number> {
  const { orderId, operatorId, preparationStarted } = args;
  const atFinish = args.atFinish === true;
  const options = {
    kitchenTold: atFinish,
    menuRegroup: args.menuRegroup,
    allowBelowAdvances: atFinish,
    paymentMode: args.paymentMode,
  };
  return plan.portions === null
    ? removeFromLine(
        tx,
        cfg,
        orderId,
        voidTargetOf(plan.line!),
        plan.removed,
        operatorId,
        activity,
        preparationStarted,
        "VOID",
        options,
      )
    : removePortions(
        tx,
        cfg,
        orderId,
        plan.portions.map(voidTargetOf),
        operatorId,
        activity,
        preparationStarted,
        "VOID",
        options,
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
 * telling the kitchen about a dish it had, or about the dish a cancelled extra came off, unless
 * Finish table already did (`atFinish`); a comp or
 * discount is held on the bill ({@link giveHeldDiscount}) and does not tell the kitchen. It moves
 * the bill's revision on, and its party's when it has one; a cancel records one adjustment. The PIN
 * never enters the recorded command. `fallbackLocale` names the reason for an operator with no
 * language of their own: the request's language, else the venue's.
 */
export async function applyAdjustment(
  tx: Transaction,
  cfg: TradingContext,
  args: AdjustmentArgs & { admission: TradingAdmission },
  fallbackLocale: string,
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
    {
      ...command,
      menuRegroup: command.menuRegroup && { ...command.menuRegroup, run: undefined },
      expectedEdit,
      approverId: approver?.personId,
    },
    async () => {
      const before = args.action === "cancel" ? null : await totalBeforeEdit(tx, cfg, args.orderId);
      const at = attendance?.clock.now().instant;
      const plan = await planAdjustment(tx, cfg, args, fallbackLocale, { before, at });
      const approved = await approvedBy(tx, plan.approval, approver, plan.pastLimits ?? {});
      // A comp or discount is always held: the plan refuses one naming no line of the bill.
      if (args.action !== "cancel") {
        return giveHeldDiscount(tx, cfg, args, plan, plan.held!, {
          before,
          approvedBy: approved,
          attendance,
          complete,
          given: plan.dish?.given,
          at,
        });
      }
      const activity =
        attendance === undefined
          ? undefined
          : { recorder: attendance.recorder, at: at!.toISOString() };
      // Earlier cancellations can release this dish at its own list price.
      const { line } = plan;
      let listPrice = line?.list ?? line?.unit;
      let nominalValue = plan.nominal;
      if (args.menuRegroup?.first === false) {
        const rows = await withWriteUndone(tx, async () => {
          await regroupAfterCancels(tx, args.orderId, args.menuRegroup?.run);
          return readRows(tx, args.orderId);
        });
        const released = (plan.portions ?? [line!]).map((d) => rows.find((r) => r.id === d.id)!);
        listPrice = released[0]!.list ?? released[0]!.unit;
        nominalValue = sumDecimals(
          released.flatMap((row) => {
            const family = familyOf(row, rows);
            const left = familyAt(family, plan.removed === null ? 0 : row.quantity - plan.removed);
            return family.map((r) => listValue(r, r.quantity - left.get(r.id)!));
          }),
        );
      }
      // A cancel records the bill's whole drop, its set menus worked out again included (D24).
      const takingOff = await readTakingOff(tx, args.orderId, plan);
      const regrouped = await cancelPlanned(tx, cfg, args, plan, activity);
      const afterAmount = subtractDecimal(plan.before, plan.reduction);
      const share = args.menuRegroup?.share;
      const reduction =
        share === undefined
          ? addDecimal(plan.reduction, centsToDecimal(regrouped))
          : centsToDecimal(share);
      const id = await recordAdjustment(tx, {
        workingOrderId: args.orderId,
        line:
          line === null
            ? null
            : {
                id: line.id,
                name: staffPresentationName(line),
                quantity: thousandthsToDecimal(line.quantity),
                listUnitPriceGross: centsToDecimal(listPrice!),
                creditedTo: line.creditedTo,
                stage: plan.stage!,
              },
        splits: [],
        quantity: plan.covered === null ? null : thousandthsToDecimal(plan.covered),
        reason:
          plan.reason === null
            ? null
            : {
                id: plan.reason.id,
                name: plan.reasonName!,
                policy: policySnapshotOf(plan.reason, { maxBillComp: plan.maxBillComp }),
              },
        action: args.action,
        percentBp: null,
        beforeAmount: addDecimal(afterAmount, reduction),
        afterAmount,
        reduction,
        nominalValue,
        requestedBy: args.operatorId,
        approvedBy: approved ?? args.reopeningApprover ?? null,
        note: args.note,
        preparationStarted: args.recordedPreparationStarted ?? null,
      });
      await recordTakeOff(tx, id, takingOff);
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
      // Issuing writes the bill's held discounts onto its lines, moving the revision on again.
      return invoice == null
        ? { adjustmentIds: [id], revision }
        : { adjustmentIds: [id], revision: await readOrderRevision(tx, args.orderId), invoice };
    },
    cfg.madeHereSink,
  );
}
