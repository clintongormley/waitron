import { and, eq, inArray } from "drizzle-orm";
import { workingOrderLines, type Transaction } from "@waitron/db";
import { AppError, stringToThousandths, thousandthsToDecimal } from "@waitron/shared";
import type { CheckedApprover } from "./adjustments-apply.js";
import {
  orderedCancellationContext,
  readCancellationContext,
  readRowContext,
  requireRowCancellationContext,
  type CancellationContext,
} from "./line-cancel-context.js";
import { regroupTogether } from "./working-order-removal.js";
import { cancelItem, type CancelItemAsk } from "./line-cancel.js";
import { checkPartyRevision, partyRevision, runServiceCommand } from "./parties.js";
import type { BillEditExpected } from "./order-drafts.js";
import type { TillSaleResult } from "./till-sale.js";
import { refuseOtherPartysBill, requireReopenedBillParty } from "./reopened-party-guard.js";
import {
  dishSubmissionId,
  fingerprintDishes,
  type DishLines,
  type SeveralDishesAnswer,
} from "./several-dishes.js";
import { assertTabOpen } from "./stored-order-lines.js";
import type { TradingAdmission } from "./trading-admission.js";
import type { TradingContext } from "./trading-context.js";
import { readOrderRevision, type OrderAttendance } from "./working-order-context.js";
import "./errors.js";

export interface CancelDish extends DishLines {
  expectedContext: CancellationContext;
}

export interface CancelItemsAsk extends Pick<
  CancelItemAsk,
  | "submissionId"
  | "expectedBillRevision"
  | "outcome"
  | "preparationStarted"
  | "reasonId"
  | "note"
  | "approver"
> {
  /** The bill every dish is on. */
  expectedEdit: BillEditExpected;
  expectedPartyRevision: number;
  dishes: CancelDish[];
}

export type CancelItemsCommand = Omit<CancelItemsAsk, "approver"> & {
  admission: TradingAdmission;
  approver?: CheckedApprover;
};

/** How much of the dish can still be cancelled on an open bill, in thousandths. */
function cancellable({ lineId, lineIds }: DishLines, context: CancellationContext): number {
  const ids = lineIds ?? [lineId];
  return context.components
    .filter((row) => ids.includes(row.lineId))
    .reduce(
      (total, { quantity, cancelledQuantity }) =>
        total + stringToThousandths(quantity) - stringToThousandths(cancelledQuantity),
      0,
    );
}

export const cancellableQuantity = (dish: DishLines, context: CancellationContext) =>
  thousandthsToDecimal(cancellable(dish, context));

/** Whether any of the dish was fired to the kitchen. */
const wasFired = (context: CancellationContext) =>
  context.components.some((component) => component.firedAt !== null);

/** Whether cancelling the dish counts as preparation started: `preparationStarted` says nothing of
 * a dish never fired. */
export const cancelsStarted = (context: CancellationContext, preparationStarted?: boolean) =>
  context.stage === "started" || (preparationStarted === true && wasFired(context));

/** Every dish `ask` names, in line order and each row's portions too, once the bill, both
 * revisions and each dish are still as `ask` read them. Reads only. */
async function requireUnchanged(
  tx: Transaction,
  partyId: string,
  ask: CancelItemsCommand,
): Promise<CancelDish[]> {
  const { billId } = ask.expectedEdit;
  await refuseOtherPartysBill(tx, partyId, billId);
  const billRevision = await assertTabOpen(tx, billId);
  await checkPartyRevision(tx, partyId, ask.expectedPartyRevision, "any");
  if (billRevision !== ask.expectedBillRevision)
    throw new AppError("working_order.out_of_date", {
      workingOrderId: billId,
      revision: billRevision,
    });
  const rows = await tx
    .select({ id: workingOrderLines.id, lineNo: workingOrderLines.lineNo })
    .from(workingOrderLines)
    .where(
      and(
        eq(workingOrderLines.workingOrderId, billId),
        inArray(
          workingOrderLines.id,
          ask.dishes.flatMap(({ lineId, lineIds }) => [lineId, ...(lineIds ?? [])]),
        ),
      ),
    );
  const lineNoOf = new Map(rows.map(({ id, lineNo }) => [id, lineNo]));
  const placed: [number, CancelDish][] = [];
  for (const { lineId, lineIds, expectedContext } of ask.dishes) {
    if (!lineNoOf.has(lineId)) throw new AppError("tab.line_not_found", { tabId: billId, lineId });
    const { dishIds } = await requireRowCancellationContext(
      tx,
      partyId,
      lineId,
      expectedContext,
      lineIds,
    );
    // A row goes in the place of its first portion, whichever one the request named.
    placed.push([
      lineNoOf.get(dishIds[0]!)!,
      lineIds === undefined
        ? { lineId, expectedContext }
        : { lineId: dishIds[0]!, lineIds: dishIds, expectedContext },
    ]);
  }
  return placed.sort(([a], [b]) => a - b).map(([, dish]) => dish);
}

/** The row's context as it now stands, or undefined where its portions no longer make one row:
 * cancelling an earlier dish can move one of them into a set menu. */
async function readRow(
  tx: Transaction,
  partyId: string,
  lineId: string,
  lineIds: readonly string[],
): Promise<CancellationContext | undefined> {
  return (await readRowContext(tx, partyId, lineId, lineIds))?.context;
}

/** Cancels every dish `ask` names; a refusal undoes them all with the caller's transaction. When the
 * charges come off, `complete` runs once, after the last dish. */
export async function cancelItems(
  tx: Transaction,
  cfg: TradingContext,
  partyId: string,
  ask: CancelItemsCommand,
  operatorId: string,
  attendance: OrderAttendance | undefined,
  policy: {
    fallbackLocale: string;
    complete: (billId: string) => Promise<TillSaleResult | null>;
  },
): Promise<SeveralDishesAnswer> {
  const { billId } = ask.expectedEdit;
  return runServiceCommand(
    tx,
    { kind: "party", partyId },
    ask.submissionId,
    "line.cancel-items",
    {
      partyId,
      dishes: fingerprintDishes(ask.dishes, ({ expectedContext }) => ({
        expectedContext: orderedCancellationContext(expectedContext),
      })),
      outcome: ask.outcome,
      preparationStarted: ask.preparationStarted,
      expectedEdit: ask.expectedEdit,
      operatorId,
      reasonId: ask.reasonId,
      note: ask.note,
      approverId: ask.approver?.personId,
    },
    async () => {
      let revision = ask.expectedPartyRevision;
      const dishes = await requireUnchanged(tx, partyId, ask);
      const together =
        ask.outcome === "remove_charge" &&
        (await regroupTogether(
          tx,
          billId,
          dishes.flatMap((d) => d.lineIds ?? [d.lineId]),
        ));
      let remaining = dishes.length;
      const cancelOne = async (dish: DishLines, context: CancellationContext) => {
        const { lineId, lineIds } = dish;
        remaining--;
        ({ revision } = await cancelItem(
          tx,
          cfg,
          partyId,
          lineId,
          {
            admission: ask.admission,
            expectedEdit: ask.expectedEdit,
            expectedPartyRevision: revision,
            expectedBillRevision: await readOrderRevision(tx, billId),
            expectedContext: context,
            ...(lineIds === undefined ? {} : { lineIds }),
            quantity: cancellableQuantity(dish, context),
            outcome: ask.outcome,
            preparationStarted: wasFired(context) ? ask.preparationStarted : undefined,
            submissionId: dishSubmissionId(ask.submissionId, lineId),
            reasonId: ask.reasonId,
            note: ask.note,
            approver: ask.approver,
          },
          operatorId,
          attendance,
          {
            fallbackLocale: policy.fallbackLocale,
            menuRegroup: together ? (remaining === 0 ? "last" : "defer") : undefined,
          },
        ));
      };
      for (const { lineId, lineIds, expectedContext } of dishes) {
        const row = lineIds && (await readRow(tx, partyId, lineId, lineIds));
        if (row !== undefined) {
          await cancelOne({ lineId, lineIds }, row);
          continue;
        }
        // A split row may include portions already cancelled with their charge kept.
        const portions = lineIds
          ? lineIds.filter((id) => cancellable({ lineId: id }, expectedContext) > 0)
          : [lineId];
        remaining += portions.length - 1;
        for (const id of portions) {
          const context = await readCancellationContext(tx, partyId, id);
          await cancelOne({ lineId: id }, context);
        }
      }
      const invoice = ask.outcome === "remove_charge" ? await policy.complete(billId) : null;
      return {
        revision: await partyRevision(tx, partyId),
        billRevision: await readOrderRevision(tx, billId),
        ...(invoice === null ? {} : { invoice }),
      };
    },
    cfg.madeHereSink,
    (inner, id) => requireReopenedBillParty(inner, id, billId),
  );
}
