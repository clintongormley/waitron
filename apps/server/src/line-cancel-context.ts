import { isUnansweredCopy } from "./copied-bill-mark.js";
import { sentCounterOrderWithoutReceipt } from "./sent-order-open.js";
import { isDeepStrictEqual } from "node:util";
import { and, eq, inArray, or } from "drizzle-orm";
import { ticketItems, workingOrderLines, workingOrders, type Transaction } from "@waitron/db";
import { AppError, thousandthsToDecimal } from "@waitron/shared";
import { cancelRowMembers } from "./adjustments-apply.js";
import { invalid } from "./bill-allocation.js";
import { isStarted, type TicketState } from "./kitchen-ticket-state.js";
import { readLineCancellations } from "./line-service-state.js";
import { partyFamily } from "./parties.js";
import { isReopenedIn } from "./reopened-party-guard.js";
import "./errors.js";

export type CancellationTarget = string | { billId: string };

export interface CancellationContext {
  billStatus: typeof workingOrders.$inferSelect.status;
  stage: "not_started" | "started";
  components: {
    id: string | null;
    lineId: string;
    state: TicketState | null;
    firedAt: string | null;
    holdPaperQueued?: boolean;
    requestedAt: string | null;
    stationId: string | null;
    quantity: string;
    kitchenQuantity: string | null;
    servedQuantity: string;
    cancelledQuantity: string;
  }[];
}

export function orderedCancellationContext(context: CancellationContext): CancellationContext {
  return {
    ...context,
    components: [...context.components].sort((a, b) => {
      const left = a.id ?? a.lineId;
      const right = b.id ?? b.lineId;
      return left < right ? -1 : left > right ? 1 : 0;
    }),
  };
}

export async function readCancellationContext(
  tx: Transaction,
  target: CancellationTarget,
  lineId: string,
  lineIds?: readonly string[],
): Promise<CancellationContext> {
  const read = await readRowContext(tx, target, lineId, lineIds);
  if (read === undefined) throw invalid("lineIds");
  return read.context;
}

/** The context, and the dish lines it was read over: `lineId`, or the till row `lineIds` names in
 * line order. Undefined where `lineIds` do not name one till row. */
export async function readRowContext(
  tx: Transaction,
  target: CancellationTarget,
  lineId: string,
  lineIds: readonly string[] | undefined,
): Promise<{ context: CancellationContext; dishIds: string[] } | undefined> {
  const [subject] = await tx
    .select({
      id: workingOrderLines.id,
      parentLineId: workingOrderLines.parentLineId,
      bill: workingOrders,
    })
    .from(workingOrderLines)
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(eq(workingOrderLines.id, lineId));
  const notHere = () =>
    new AppError(
      "tab.line_not_found",
      typeof target === "string" ? { partyId: target, lineId } : { tabId: target.billId, lineId },
    );
  if (subject === undefined || subject.parentLineId !== null) throw notHere();
  if (typeof target !== "string") {
    if (subject.bill.id !== target.billId || subject.bill.partyId !== null) throw notHere();
    if (subject.bill.status !== "open" && !(await canCancelSentDish(tx, subject.bill)))
      throw new AppError("working_order.not_open", { workingOrderId: subject.bill.id });
  } else if (
    subject.bill.partyId !== target &&
    (subject.bill.partyId === null ||
      !(await partyFamily(tx, target)).includes(subject.bill.partyId))
  )
    throw new AppError("bill.other_party", { workingOrderId: subject.bill.id });
  if (subject.bill.status === "abandoned")
    throw new AppError("tab.not_open", { tabId: subject.bill.id });
  // A till row of identical dishes: what the cancel takes from depends on every one of them.
  const dishIds =
    lineIds === undefined ? [lineId] : await cancelRowMembers(tx, subject.bill.id, lineId, lineIds);
  if (dishIds === null) return undefined;
  const family = await tx
    .select({
      lineId: workingOrderLines.id,
      quantity: workingOrderLines.quantity,
      servedQuantity: workingOrderLines.servedQuantity,
      id: ticketItems.id,
      state: ticketItems.state,
      firedAt: ticketItems.firedAt,
      holdPaperQueued: ticketItems.holdPaperQueued,
      requestedAt: ticketItems.requestedAt,
      stationId: ticketItems.stationId,
      kitchenQuantity: ticketItems.quantity,
    })
    .from(workingOrderLines)
    .leftJoin(ticketItems, eq(ticketItems.workingOrderLineId, workingOrderLines.id))
    .where(
      and(
        eq(workingOrderLines.workingOrderId, subject.bill.id),
        or(
          inArray(workingOrderLines.id, dishIds),
          inArray(workingOrderLines.parentLineId, dishIds),
        ),
      ),
    );
  const cancellations = await readLineCancellations(
    tx,
    family.map((line) => line.lineId),
  );
  const context = orderedCancellationContext({
    billStatus: subject.bill.status,
    stage:
      family.some((line) => isStarted(line.state) || line.servedQuantity > 0) ||
      (subject.bill.partyId === null && (await isReopenedIn(tx, null, subject.bill.id)))
        ? "started"
        : "not_started",
    components: family.map((line) => ({
      id: line.id,
      lineId: line.lineId,
      state: line.state,
      firedAt: line.firedAt,
      ...(line.holdPaperQueued ? { holdPaperQueued: true } : {}),
      requestedAt: line.requestedAt,
      stationId: line.stationId,
      quantity: thousandthsToDecimal(line.quantity),
      kitchenQuantity:
        line.id === null ? null : thousandthsToDecimal(line.kitchenQuantity ?? line.quantity),
      servedQuantity: thousandthsToDecimal(line.servedQuantity),
      cancelledQuantity: thousandthsToDecimal(cancellations.get(line.lineId) ?? 0),
    })),
  });
  return { context, dishIds };
}

export async function requireCancellationContext(
  tx: Transaction,
  target: CancellationTarget,
  lineId: string,
  expected: CancellationContext,
): Promise<CancellationContext> {
  return (await requireRowCancellationContext(tx, target, lineId, expected, undefined)).context;
}

/** {@link requireCancellationContext} over the till row `lineIds` names, answering its dish lines
 * too. */
export async function requireRowCancellationContext(
  tx: Transaction,
  target: CancellationTarget,
  lineId: string,
  expected: CancellationContext,
  lineIds: readonly string[] | undefined,
): Promise<{ context: CancellationContext; dishIds: string[] }> {
  // Kitchen transitions need not advance a bill or party revision.
  const read = await readRowContext(tx, target, lineId, lineIds);
  if (read === undefined) throw invalid("lineIds");
  if (!isDeepStrictEqual(orderedCancellationContext(expected), read.context))
    throw new AppError("tab.cancel_context_changed", { context: read.context });
  return read;
}

export async function canCancelSentDish(tx: Transaction, bill: typeof workingOrders.$inferSelect) {
  return (
    bill.collectedAt === null &&
    !isUnansweredCopy(bill) &&
    (await sentCounterOrderWithoutReceipt(tx, bill.id, bill))
  );
}
