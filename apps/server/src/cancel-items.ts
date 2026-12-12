import { createHash } from "node:crypto";
import { inArray } from "drizzle-orm";
import { workingOrderLines, type Transaction } from "@waitron/db";
import { AppError, decimal, decimalToThousandths, thousandthsToDecimal } from "@waitron/shared";
import type { CheckedApprover } from "./adjustments-apply.js";
import {
  orderedCancellationContext,
  readCancellationContext,
  requireRowCancellationContext,
  type CancellationContext,
} from "./line-cancel-context.js";
import { cancelItem, type CancelItemAsk } from "./line-cancel.js";
import { partyRevision, runServiceCommand } from "./parties.js";
import type { BillEditExpected } from "./order-drafts.js";
import type { TillSaleResult } from "./till-sale.js";
import { requireReopenedBillParty } from "./reopened-party-guard.js";
import { assertTabOpen } from "./stored-order-lines.js";
import { requireEconomicWrite, type TradingAdmission } from "./trading-admission.js";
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
        total +
        decimalToThousandths(decimal(quantity)) -
        decimalToThousandths(decimal(cancelledQuantity)),
      0,
    );
}

export const cancellableQuantity = (dish: Named, context: CancellationContext) =>
  thousandthsToDecimal(cancellable(dish, context));

/** Whether the kitchen was sent any of the dish. */
const wasSent = (context: CancellationContext) =>
  context.components.some((component) => component.firedAt !== null);

/** Whether cancelling the dish counts as preparation started: `preparationStarted` says nothing of
 * a dish the kitchen was never sent. */
export const cancelsStarted = (context: CancellationContext, preparationStarted?: boolean) =>
  context.stage === "started" || (preparationStarted === true && wasSent(context));

/** Every dish `ask` names, in line order, once the bill, both revisions and each dish are still as
 * `ask` read them. Reads only. */
async function requireUnchanged(tx: Transaction, partyId: string, ask: CancelItemsCommand) {
  const { billId } = ask.expectedEdit;
  const billRevision = await assertTabOpen(tx, billId);
  const revision = await partyRevision(tx, partyId);
  if (revision !== ask.expectedPartyRevision)
    throw new AppError("party.out_of_date", { partyId, revision });
  if (billRevision !== ask.expectedBillRevision)
    throw new AppError("working_order.out_of_date", {
      workingOrderId: billId,
      revision: billRevision,
    });
  const rows = await tx
    .select({
      id: workingOrderLines.id,
      lineNo: workingOrderLines.lineNo,
      billId: workingOrderLines.workingOrderId,
    })
    .from(workingOrderLines)
    .where(
      inArray(
        workingOrderLines.id,
        ask.dishes.map(({ lineId }) => lineId),
      ),
    );
  const lineNoOf = new Map(
    rows.filter((row) => row.billId === billId).map(({ id, lineNo }) => [id, lineNo]),
  );
  for (const { lineId, lineIds, expectedContext } of ask.dishes) {
    if (!lineNoOf.has(lineId)) throw new AppError("tab.line_not_found", { tabId: billId, lineId });
    await requireRowCancellationContext(tx, partyId, lineId, expectedContext, lineIds);
  }
  return [...ask.dishes].sort((a, b) => lineNoOf.get(a.lineId)! - lineNoOf.get(b.lineId)!);
}

/** The dish as it now stands, or its portions still to cancel one by one where they no longer make
 * one row: cancelling an earlier dish can move one of them into a set menu. */
async function readAsItStands(
  tx: Transaction,
  partyId: string,
  { lineId, lineIds }: CancelDish,
): Promise<Named[]> {
  if (lineIds === undefined) return [{ lineId }];
  try {
    await readCancellationContext(tx, partyId, lineId, lineIds);
    return [{ lineId, lineIds }];
  } catch (error) {
    if (
      !(error instanceof AppError) ||
      error.code !== "management.request_invalid" ||
      (error.params as { field?: string }).field !== "lineIds"
    )
      throw error;
    const portions = [];
    for (const id of lineIds)
      if (cancellable({ lineId: id }, await readCancellationContext(tx, partyId, id)) > 0)
        portions.push({ lineId: id });
    return portions;
  }
}

/** Cancels every dish `ask` names, or none. `complete` runs once, after the last dish. */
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
  await requireEconomicWrite(tx, cfg, ask.admission);
  const { billId } = ask.expectedEdit;
  return runServiceCommand(
    tx,
    { kind: "party", partyId },
    ask.submissionId,
    "line.cancel-items",
    {
      partyId,
      dishes: ask.dishes
        .map((dish) => ({
          ...dish,
          expectedContext: orderedCancellationContext(dish.expectedContext),
        }))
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
      const cancelOne = async (dish: Named) => {
        const { lineId, lineIds } = dish;
        const context = await readCancellationContext(tx, partyId, lineId, lineIds);
        await cancelItem(
          tx,
          cfg,
          partyId,
          lineId,
          {
            admission: ask.admission,
            expectedEdit: ask.expectedEdit,
            expectedPartyRevision: await partyRevision(tx, partyId),
            expectedBillRevision: await readOrderRevision(tx, billId),
            expectedContext: context,
            ...(lineIds === undefined ? {} : { lineIds }),
            quantity: cancellableQuantity(dish, context),
            outcome: ask.outcome,
            preparationStarted: wasSent(context) ? ask.preparationStarted : undefined,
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
        );
      };
      for (const dish of await requireUnchanged(tx, partyId, ask))
        for (const standing of await readAsItStands(tx, partyId, dish)) await cancelOne(standing);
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
