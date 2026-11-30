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
import { AppError, centsToDecimal, decimalToCents, type ErrorParams } from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { askedChanges, compRequestOf, overLimit } from "./adjustment-limits.js";
import { money } from "./bill-allocation.js";
import {
  discountInputOf,
  gatherHeldBills,
  targetOf,
  workOutHeldBill,
  type HeldBill,
} from "./bill-discounts-read.js";
import { heldAsAsked } from "./bill-discounts-standing.js";
import { priceStoredOrder } from "./stored-order-lines.js";

type PastLimit = NonNullable<ErrorParams["adjustment.approval_required"]["discounts"]>[number];

/** What a removal needs an approver for, and the held discounts it takes past their limits. */
export interface RemovalPastLimits {
  approval: Approval;
  discounts: PastLimit[];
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
 * The whole-bill discounts held on `orderId` that taking discounts off it, or lowering them, takes
 * past a limit when `operatorId` makes the change: the bill holding `before` and then `after`, and
 * `changed` the rows the change removes or lowers itself. Each whole-bill discount `after` holds
 * that takes more than it did before is judged where it stands, by what it takes itself, as the
 * comp window judges one given (`judgeComp`); one taking no more keeps the verdict it was given
 * with. Only a verdict needing an approver counts: a reason changed since to refuse the discount
 * does not stop its removal. Null when none needs one, as for anyone who may approve discounts.
 */
export async function removalPastLimits(
  tx: Transaction,
  orderId: string,
  change: {
    before: HeldBill;
    after: HeldBill;
    changed: ReadonlySet<string>;
    operatorId: string;
  },
): Promise<RemovalPastLimits | null> {
  const { before, after, changed, operatorId } = change;
  const took = new Map(workOutHeldBill(before).discounts.map(({ id, takes }) => [id, takes]));
  const worked = workOutHeldBill(after);
  const grown = worked.discounts.filter(
    ({ id, takes }) =>
      !changed.has(id) &&
      targetOf(after.held.get(id)!).kind === "bill" &&
      takes > (took.get(id) ?? 0),
  );
  if (grown.length === 0) return null;
  const lines = decimalToCents((await priceStoredOrder(tx, orderId)).total);
  const now = centsToDecimal(lines - worked.takes);
  const rows = await readRows(tx, orderId);
  const { maxBillComp } = await readAdjustmentSettings(tx);
  const actorPermissions = (await readPersonAuthority(tx, operatorId)).permissions;
  let approval: Approval | null = null;
  const discounts: PastLimit[] = [];
  for (const { id } of grown) {
    const held = after.held.get(id)!;
    const reason = await reasonOf(tx, held);
    const asked = heldAsAsked(after, id, lines, now);
    const req = await compRequestOf(tx, reason, {
      orderId,
      ended: undefined,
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
    });
    const verdict = evaluateComp(reason, req);
    if (verdict.kind !== "needs_approval" || verdict.approval.by !== "limit") continue;
    approval ??= verdict.approval;
    const over = overLimit(reason, req, verdict.approval);
    discounts.push({
      discountId: id,
      reasonId: held.reasonId,
      takes: money(asked.takes),
      over: over === null ? null : money(over),
    });
  }
  return approval === null ? null : { approval, discounts };
}

/**
 * Refuses, `adjustment.approval_required`, a save whose answers to changed dishes' questions remove
 * or lower discounts so that another held discount passes its limit, as Remove would (plan A1621
 * D22): `kept` is each such discount's rows as a keep would have left them, and `orderId` holds
 * the save as written. The save takes no approver's PIN, so only someone who may approve passes.
 */
export async function refuseChangedDishRemovalsPastLimits(
  tx: Transaction,
  orderId: string,
  kept: readonly PendingDiscount[],
  operatorId: string | undefined,
): Promise<void> {
  if (kept.length === 0) return;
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
      discounts: past.discounts,
    });
  }
}
