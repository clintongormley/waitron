import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { workingOrderLines, type Transaction } from "@waitron/db";
import { AppError, stringToThousandths, thousandthsToDecimal } from "@waitron/shared";
import type { CheckedApprover } from "./adjustments-apply.js";
import {
  orderedCancellationContext,
  readCancellationContext,
  requireRowCancellationContext,
  type CancellationContext,
} from "./line-cancel-context.js";
import { cancelItem, type CancelItemAsk } from "./line-cancel.js";
import { checkPartyRevision, partyRevision, runServiceCommand } from "./parties.js";
import type { BillEditExpected } from "./order-drafts.js";
import type { TillSaleResult } from "./till-sale.js";
import { refuseOtherPartysBill, requireReopenedBillParty } from "./reopened-party-guard.js";
import { assertTabOpen } from "./stored-order-lines.js";
import type { TradingAdmission } from "./trading-admission.js";
import type { TradingContext } from "./trading-context.js";
import { readOrderRevision, type OrderAttendance } from "./working-order-context.js";
import "./errors.js";

export interface CancelDish {
  lineId: string;
  /** Every portion line of one till row, `lineId` among them. */
  lineIds?: string[];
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

export interface CancelItemsAnswer {
  revision: number;
  billRevision: number;
  invoice?: TillSaleResult;
}

type Named = Pick<CancelDish, "lineId" | "lineIds">;

/** How much of the dish can still be cancelled on an open bill, in thousandths. */
function cancellable({ lineId, lineIds }: Named, context: CancellationContext): number {
  const ids = lineIds ?? [lineId];
  return context.components
    .filter((row) => ids.includes(row.lineId))
    .reduce(
      (total, { quantity, cancelledQuantity }) =>
        total + stringToThousandths(quantity) - stringToThousandths(cancelledQuantity),
      0,
    );
}

export const cancellableQuantity = (dish: Named, context: CancellationContext) =>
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
): Promise<Named[]> {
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
  const placed: [number, Named][] = [];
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
      { lineId, ...(lineIds === undefined ? {} : { lineIds: dishIds }) },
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
  try {
    return await readCancellationContext(tx, partyId, lineId, lineIds);
  } catch (error) {
    if (
      !(error instanceof AppError) ||
      error.code !== "management.request_invalid" ||
      (error.params as { field?: string }).field !== "lineIds"
    )
      throw error;
    return undefined;
  }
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
): Promise<CancelItemsAnswer> {
  const { billId } = ask.expectedEdit;
  return runServiceCommand(
    tx,
    { kind: "party", partyId },
    ask.submissionId,
    "line.cancel-items",
    {
      partyId,
      // A row is the same row whichever of its portions the request goes by.
      dishes: ask.dishes
        .map(({ lineId, lineIds, expectedContext }) => {
          const portions = lineIds === undefined ? undefined : [...lineIds].sort();
          return {
            lineId: portions?.[0] ?? lineId,
            ...(portions === undefined ? {} : { lineIds: portions }),
            expectedContext: orderedCancellationContext(expectedContext),
          };
        })
        .sort((a, b) => (a.lineId < b.lineId ? -1 : 1)),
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
      const cancelOne = async (dish: Named, context: CancellationContext) => {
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
            quantity: cancellableQuantity(dish, context),
            outcome: ask.outcome,
            preparationStarted: wasFired(context) ? ask.preparationStarted : undefined,
            submissionId: createHash("sha256")
              .update(JSON.stringify([ask.submissionId, lineId]))
              .digest("hex"),
            reasonId: ask.reasonId,
            note: ask.note,
            approver: ask.approver,
          },
          operatorId,
          attendance,
          { fallbackLocale: policy.fallbackLocale },
        ));
      };
      for (const { lineId, lineIds } of await requireUnchanged(tx, partyId, ask)) {
        const row = lineIds && (await readRow(tx, partyId, lineId, lineIds));
        if (row !== undefined) {
          await cancelOne({ lineId, lineIds }, row);
          continue;
        }
        for (const id of lineIds ?? [lineId]) {
          const context = await readCancellationContext(tx, partyId, id);
          if (lineIds === undefined || cancellable({ lineId: id }, context) > 0)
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
