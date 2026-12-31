import {
  evaluateComp,
  findAdjustmentReason,
  readAdjustmentSettings,
  type AdjustmentReason,
  type Approval,
  type PendingDiscount,
} from "@waitron/adjustments";
import type { Transaction } from "@waitron/db";
import { readPersonAuthority } from "@waitron/identity";
import {
  addDecimal,
  AppError,
  centsToDecimal,
  decimalToCents,
  type ErrorParams,
} from "@waitron/shared";
import type { AdjustmentAsk } from "./adjustments-apply.js";
import { readRows } from "./adjustment-rows.js";
import { askedChanges, compRequestOf, overReasonAmount } from "./adjustment-limits.js";
import { money } from "./bill-allocation.js";
import {
  discountInputOf,
  gatherHeldBills,
  targetOf,
  workOutHeldBill,
  type HeldBill,
} from "./bill-discounts-read.js";
import { ASKED, heldAsAsked, withAsked, type AskedTarget } from "./bill-discounts-standing.js";
import { priceStoredOrder } from "./stored-order-lines.js";
import "./errors.js";

type PastLimit = NonNullable<ErrorParams["adjustment.approval_required"]["discounts"]>[number];

/** What a change needs an approver for, and what its refusal names: each reason whose held
 * whole-bill discounts it takes past the reason's limits, and the bill's limit when passed. */
export interface RemovalPastLimits {
  approval: Approval;
  named: { discounts?: PastLimit[]; billLimit?: string };
}

/** `held`'s reason as it stands, or as the discount was given under once the reason is deleted. */
async function reasonOf(tx: Transaction, held: PendingDiscount): Promise<AdjustmentReason> {
  try {
    return await findAdjustmentReason(tx, held.reasonId);
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== "adjustment_reason.not_found") throw error;
    const { kind, actions, maxPercentBp, maxAmount, noteRequired } = held.policySnapshot;
    return {
      id: held.reasonId,
      name: held.reasonName,
      names: {},
      kind,
      actions,
      maxPercentBp,
      maxAmount,
      noteRequired,
      position: 0,
    };
  }
}

/**
 * The whole-bill discounts held on `orderId` that a change takes past a limit when `operatorId`
 * makes it: the bill holding `before` and then `after`, and `changed` the rows the change gives,
 * removes or lowers itself, which are judged elsewhere. Each whole-bill discount `after` holds that
 * takes more than it did before is judged where it stands, by what it takes itself, as the comp
 * window judges one given (`judgeComp`), and so is each of `given`, whatever it is on; one taking no more keeps the verdict it was given with.
 * Only a verdict needing an approver counts: a reason changed since to refuse the discount does not
 * stop the change. Null when none needs one, as for anyone who may approve discounts.
 */
export async function removalPastLimits(
  tx: Transaction,
  orderId: string,
  change: {
    before: HeldBill;
    after: HeldBill;
    changed: ReadonlySet<string>;
    given?: ReadonlySet<string>;
    operatorId: string;
  },
): Promise<RemovalPastLimits | null> {
  const { before, after, changed, given, operatorId } = change;
  const actorPermissions = (await readPersonAuthority(tx, operatorId)).permissions;
  if (actorPermissions.has("adjustment.approve")) return null;
  const took = new Map(workOutHeldBill(before).discounts.map(({ id, takes }) => [id, takes]));
  const worked = workOutHeldBill(after);
  const grown = worked.discounts.filter(
    ({ id, takes }) =>
      !changed.has(id) &&
      (given?.has(id) || targetOf(after.held.get(id)!).kind === "bill") &&
      takes > (took.get(id) ?? 0),
  );
  if (grown.length === 0) return null;
  const lines = decimalToCents((await priceStoredOrder(tx, orderId)).total);
  const now = centsToDecimal(lines - worked.takes);
  const rows = await readRows(tx, orderId);
  const { maxBillComp } = await readAdjustmentSettings(tx);
  let approval: Approval | null = null;
  const discounts: PastLimit[] = [];
  let billLimit: string | undefined;
  for (const { id } of grown) {
    const held = after.held.get(id)!;
    const reason = await reasonOf(tx, held);
    const asked = heldAsAsked(after, id, lines, now);
    const req = await compRequestOf(tx, reason, {
      orderId,
      action: held.action,
      rows,
      writes: askedChanges(asked, rows),
      carve: null,
      reduction: asked.takes,
      before: asked.standing,
      actorPermissions,
      maxBillComp,
      note: held.note,
      replaces: undefined,
      asked,
      heldDish: null,
    });
    const verdict = evaluateComp(reason, req);
    if (verdict.kind !== "needs_approval" || verdict.approval.by !== "limit") continue;
    approval ??= verdict.approval;
    if (verdict.approval.limit.kind === "bill") billLimit = money(maxBillComp!);
    const own = evaluateComp(reason, { ...req, billLimit: { maxAmount: null } });
    if (own.kind !== "needs_approval" || discounts.some((one) => one.reasonId === held.reasonId))
      continue;
    const over = overReasonAmount(reason, req);
    discounts.push({
      discountId: id,
      reasonId: held.reasonId,
      takes: money(addDecimal(req.standingOnBill, req.reduction)),
      over: over === null ? null : money(over),
    });
  }
  if (approval === null) return null;
  return {
    approval,
    named: {
      ...(discounts.length === 0 ? {} : { discounts }),
      ...(billLimit === undefined ? {} : { billLimit }),
    },
  };
}

/** {@link removalPastLimits} for `ask`, a discount held on `target` that replaces one held on its
 * bill, judged elsewhere itself, taking the others past their limits. A whole-bill or dish discount
 * replaces only the one it names; a set menu's, also the one given on that set menu. */
export async function replacementPastLimits(
  tx: Transaction,
  ask: AdjustmentAsk,
  target: AskedTarget | null,
): Promise<RemovalPastLimits | null> {
  if (target === null) return null;
  if (target.kind !== "set_menu" && ask.replacesDiscountId === undefined) return null;
  const before = (await gatherHeldBills(tx, [ask.orderId])).get(ask.orderId);
  if (before === undefined) return null;
  return removalPastLimits(tx, ask.orderId, {
    before,
    after: withAsked(before, ask, target),
    changed: new Set([ASKED]),
    operatorId: ask.operatorId,
  });
}

/**
 * Refuses, `adjustment.approval_required`, a save whose answers to changed dishes' questions remove
 * or lower discounts so that another held discount passes its limit, as Remove would (plan A1621
 * D22): `kept` is each such discount's rows as a keep would have left them, and `orderId` holds
 * the save as written. Passes when `approvedBy`, the save's approver, is someone who may approve.
 */
export async function refuseChangedDishRemovalsPastLimits(
  tx: Transaction,
  orderId: string,
  kept: readonly PendingDiscount[],
  operatorId: string | undefined,
  approvedBy: string | null,
): Promise<void> {
  if (kept.length === 0 || approvedBy !== null) return;
  const after = (await gatherHeldBills(tx, [orderId])).get(orderId);
  if (after === undefined) return;
  const changed = new Set(kept.map(({ id }) => id));
  const before: HeldBill = {
    ...after,
    held: new Map([...after.held, ...kept.map((row) => [row.id, row] as const)]),
    input: {
      ...after.input,
      discounts: [
        ...after.input.discounts.filter(({ id }) => !changed.has(id)),
        ...kept.map(discountInputOf),
      ],
    },
  };
  const past = await removalPastLimits(tx, orderId, {
    before,
    after,
    changed,
    operatorId: operatorId!,
  });
  if (past !== null) {
    throw new AppError("adjustment.approval_required", {
      approval: past.approval.by,
      ...past.named,
    });
  }
}
