import { and, eq, inArray } from "drizzle-orm";
import { workingOrderLines, workingOrders, type Transaction } from "@waitron/db";
import { AppError, stringToThousandths, thousandthsToDecimal } from "@waitron/shared";
import type { CheckedApprover } from "./adjustments-apply.js";
import {
  orderedCancellationContext,
  readCancellationContext,
  readRowContext,
  requireRowCancellationContext,
  type CancellationContext,
} from "./line-cancel-context.js";
import { cancellationShares } from "./working-order-removal.js";
import { cancelItem, requireBlockedRemoval, type CancelItemAsk } from "./line-cancel.js";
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
import type { TradingAdmission } from "./trading-admission.js";
import { reopenBill } from "./bill-reopen.js";
import { requireOrderBillEditor } from "./bill-editing.js";
import {
  pricedByFinishPreview,
  readFinishMoney,
  checkFreeItemPairing,
} from "./finish-party-service.js";
import { holdReceiptDiscountsAgain } from "./split-after-print-discounts.js";
import type { TillSaleDeps } from "./working-order-context.js";
import type { DeviceRequestConfig } from "./trading-context.js";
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

/** How much of the dish can still be cancelled in thousandths. */
function cancellable({ lineId, lineIds }: DishLines, context: CancellationContext): number {
  const ids = lineIds ?? [lineId];
  return context.components
    .filter((row) => ids.includes(row.lineId))
    .reduce(
      (total, { quantity, cancelledQuantity, servedQuantity }) =>
        total +
        stringToThousandths(quantity) -
        stringToThousandths(cancelledQuantity) -
        (context.billStatus === "settled" ? stringToThousandths(servedQuantity) : 0),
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
  const [bill] = await tx
    .select({ status: workingOrders.status, revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (bill?.status !== "open" && bill?.status !== "settled")
    throw new AppError("tab.not_open", { tabId: billId });
  const billRevision = bill.revision;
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
  cfg: DeviceRequestConfig,
  partyId: string,
  ask: CancelItemsCommand,
  operatorId: string,
  attendance: OrderAttendance | undefined,
  policy: {
    fallbackLocale: string;
    fiscal: TillSaleDeps;
    sessionId: string;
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
      const checked = await requireUnchanged(tx, partyId, ask);
      const reopening =
        ask.outcome === "remove_charge" && checked[0]!.expectedContext.billStatus === "settled";
      // Once reopened, an ordinary adjustment can remove a served portion. Keep the paid selection.
      let dishes: CancelDish[] = reopening
        ? checked.flatMap((dish) => {
            if (!dish.lineIds) return [dish];
            const remaining = dish.lineIds.filter(
              (lineId) => cancellable({ lineId }, dish.expectedContext) > 0,
            );
            if (!remaining.length || remaining.length === dish.lineIds.length) return [dish];
            return remaining.map((lineId) => ({ lineId, expectedContext: dish.expectedContext }));
          })
        : checked;
      const portions = (d: CancelDish) =>
        (d.lineIds ?? [d.lineId]).map((id) => ({
          id,
          quantity: cancellable({ lineId: id }, d.expectedContext),
        }));
      const selectionBlocked =
        ask.outcome === "keep_charge" &&
        dishes.some(
          ({ expectedContext }) =>
            expectedContext.billStatus === "open" &&
            !cancelsStarted(expectedContext, ask.preparationStarted),
        );
      if (selectionBlocked) {
        await requireBlockedRemoval(
          tx,
          cfg,
          billId,
          operatorId,
          dishes.flatMap(portions).filter(({ quantity }) => quantity > 0),
          policy.fiscal,
        );
      }
      let reopeningApprover: string | null = null;
      if (reopening) {
        await requireOrderBillEditor(tx, billId, { operatorId, expectedEdit: ask.expectedEdit });
        const selected = dishes.flatMap(portions).filter(({ quantity }) => quantity > 0);
        reopeningApprover = await reopenForCancellation(
          tx,
          cfg,
          policy,
          billId,
          operatorId,
          ask,
          selected,
        );
        revision = await partyRevision(tx, partyId);
        // The receipt's discounts, held again, can break up a row before its first cancel.
        const apart: CancelDish[] = [];
        for (const dish of dishes) {
          const { lineId, lineIds, expectedContext } = dish;
          if (!lineIds || (await readRow(tx, partyId, lineId, lineIds))) apart.push(dish);
          else apart.push(...lineIds.map((id) => ({ lineId: id, expectedContext })));
        }
        dishes = apart;
      }
      const shares =
        ask.outcome === "remove_charge"
          ? await cancellationShares(tx, billId, dishes.map(portions))
          : undefined;
      const cancelOne = async (dish: DishLines, context: CancellationContext, index: number) => {
        const { lineId, lineIds } = dish;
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
            quantity: cancellableQuantity(
              dish,
              reopening ? dishes[index]!.expectedContext : context,
            ),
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
            selectionBlocked,
            menuRegroup: shares?.[index],
            reopeningApprover,
          },
        ));
      };
      for (const [i, { lineId, lineIds }] of dishes.entries()) {
        const row = lineIds && (await readRow(tx, partyId, lineId, lineIds));
        if (row !== undefined) {
          await cancelOne({ lineId, lineIds }, row, i);
          continue;
        }
        for (const id of lineIds ?? [lineId]) {
          const context = await readCancellationContext(tx, partyId, id);
          if (lineIds === undefined || cancellable({ lineId: id }, context) > 0)
            await cancelOne({ lineId: id }, context, i);
        }
      }
      if (reopening) await readFinishMoney(tx, billId);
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

export async function reopenForCancellation(
  tx: Transaction,
  cfg: DeviceRequestConfig,
  policy: { fiscal: TillSaleDeps; sessionId: string },
  billId: string,
  operatorId: string,
  ask: Pick<CancelItemsCommand, "expectedBillRevision" | "approver">,
  selected: { id: string; quantity: number }[],
) {
  await checkFreeItemPairing(
    tx,
    selected.map(({ id, quantity }) => ({
      billId,
      lineId: id,
      quantity: thousandthsToDecimal(quantity),
    })),
    new Set(selected.map(({ id }) => id)),
  );
  const { authorizedBy } = await reopenBill(
    tx,
    policy.fiscal,
    cfg,
    billId,
    ask.expectedBillRevision,
    {
      personId: operatorId,
      sessionId: policy.sessionId,
      sameDay: "payment.take",
      attempts: ask.approver?.attempts,
    },
    ask.approver,
  );

  if (await pricedByFinishPreview(tx, billId)) await holdReceiptDiscountsAgain(tx, billId);
  return authorizedBy;
}
