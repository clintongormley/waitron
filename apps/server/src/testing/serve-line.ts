import { ensureOperator } from "./cancel-line.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { partyTables, parties, workingOrderLines, workingOrders } from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { thousandthsToDecimal } from "@waitron/shared";
import { writePartyAllergy } from "@waitron/venue-service";
import { splitBill } from "./bill-action-fixture.js";
import { partyRevisionOfOrder } from "../parties.js";
import type { OriginConfig, TradingContext } from "../trading-context.js";
import { openTab } from "../working-order-open.js";
import { fireLines, fireableLineColumns } from "../working-order-kitchen-fire.js";
import { markServed, unmarkServed } from "../working-order-serving.js";

const OPERATOR = "cccccccc-0000-4000-8000-0000000000f1";

/**
 * `openTab` with its lines, for a party of its own seated at the table, the rows `seatTable` writes:
 * a table's bill always belongs to a party, and seating takes no lines.
 */
export async function openPartyTab(
  tx: Transaction,
  cfg: OriginConfig,
  req: {
    tableId: string;
    lines?: { menuItemId: string; quantity: string }[];
    /** Credited with `lines`. */
    operatorId?: string;
  },
): Promise<{ tabId: string; orderNumber: number; partyId: string }> {
  await ensureOperator(tx, OPERATOR);
  const [party] = await tx
    .insert(parties)
    .values({ guestCount: null, openedBy: OPERATOR })
    .returning({ id: parties.id });
  const opened = await openTab(tx, cfg, { ...req, partyId: party!.id });
  await tx.insert(partyTables).values({ partyId: party!.id, tableId: req.tableId });
  await writePartyAllergy(tx, party!.id, { answer: "none", guests: [] }, OPERATOR);
  return { ...opened, partyId: party!.id };
}

/**
 * `splitBill` on a party's bill, sent with the party's revision as it stands: the chosen items go on
 * a new bill of the party.
 */
export async function splitPartyBill(
  tx: Transaction,
  cfg: OriginConfig,
  billId: string,
  transfers: { lineNo: number; quantity?: string }[],
): Promise<{ billId: string }> {
  await ensureOperator(tx, OPERATOR);
  const party = await partyRevisionOfOrder(tx, billId);
  return splitBill(tx, cfg, billId, transfers, {
    expectedPartyRevision: party!.revision,
    operatorId: OPERATOR,
  });
}

/** Marks served, straight in the rows, every dish sent from the table's bill `billId`, or from every
 * one, where no receipt is issued and no money taken: the day close and Close without paying charge
 * only those. */
export function serveSent({ db }: { db: Database }, billId?: string): void {
  db.run(sql`update working_order_lines set served_quantity = quantity where sent_at is not null
    and working_order_id in (select id from working_orders w where party_id is not null
      and status in ('open', 'placed') and id = coalesce(${billId ?? null}, id)
      and not exists (select 1 from sales where working_order_id = w.id)
      and not exists (select 1 from bill_payments
        where working_order_id = w.id and state = 'received'))
    and not exists (select 1 from order_groups g where g.id = group_id and g.state = 'held')`);
}

/** Marks every dish of the bill `id` served, straight in the rows: held ones too, and whatever was
 * printed or paid, which {@link serveSent} leaves alone. */
export function markServedAtTable({ db }: { db: Database }, id: string): void {
  db.run(
    sql`update working_order_lines set served_quantity = quantity where working_order_id = ${id}`,
  );
}

/** Fire every line of the bill, as `tables.test.ts` fires `openTab`'s lines: only work the waiter
 * has asked for can be served. */
export async function fireAll(
  tx: Transaction,
  cfg: TradingContext,
  orderId: string,
): Promise<void> {
  const lines = await tx
    .select(fireableLineColumns)
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, orderId))
    .orderBy(workingOrderLines.lineNo);
  await fireLines(tx, cfg, orderId, lines);
}

async function partyLine(tx: Transaction, orderId: string, lineNo: number) {
  const [line] = await tx
    .select({
      id: workingOrderLines.id,
      quantity: workingOrderLines.quantity,
      servedQuantity: workingOrderLines.servedQuantity,
      partyId: workingOrders.partyId,
      revision: parties.revision,
    })
    .from(workingOrderLines)
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .innerJoin(parties, eq(parties.id, workingOrders.partyId))
    .where(
      and(eq(workingOrderLines.workingOrderId, orderId), eq(workingOrderLines.lineNo, lineNo)),
    );
  if (line === undefined) throw new Error(`no line ${lineNo} on a party's bill ${orderId}`);
  return line;
}

/** Mark the rest of line `lineNo` of a party's bill served, as a command of its own. */
export async function serveLine(
  tx: Transaction,
  cfg: TradingContext,
  orderId: string,
  lineNo: number,
): Promise<{ revision: number }> {
  const line = await partyLine(tx, orderId, lineNo);
  return markServed(
    tx,
    cfg,
    line.partyId!,
    [{ lineId: line.id, quantity: thousandthsToDecimal(line.quantity - line.servedQuantity) }],
    { submissionId: randomUUID(), expectedPartyRevision: line.revision, operatorId: OPERATOR },
  );
}

/** Take back everything marked served on line `lineNo` of a party's bill. */
export async function unserveLine(
  tx: Transaction,
  cfg: TradingContext,
  orderId: string,
  lineNo: number,
): Promise<{ revision: number }> {
  const line = await partyLine(tx, orderId, lineNo);
  return unmarkServed(
    tx,
    cfg,
    line.partyId!,
    [{ lineId: line.id, quantity: thousandthsToDecimal(line.servedQuantity) }],
    { submissionId: randomUUID(), expectedPartyRevision: line.revision, operatorId: OPERATOR },
  );
}
