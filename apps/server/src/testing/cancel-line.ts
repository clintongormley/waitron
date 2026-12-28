import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./trading-admission.js";
import { readBillEditState } from "../bill-editing.js";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { expect } from "vitest";
import {
  ADJUSTMENTS_PERMISSIONS,
  adjustmentReasons,
  createAdjustmentReason,
  type AdjustmentReasonInput,
} from "@waitron/adjustments";
import {
  billPayments,
  refunds,
  sales,
  tenders,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { persons, registerModulePermissions } from "@waitron/identity";
import { decimal, decimalToCents, thousandthsToDecimal } from "@waitron/shared";
import { cancelItem, type CancelItemAsk } from "../line-cancel.js";
import { readCancellationContext } from "../line-cancel-context.js";
import { partyRevision } from "../parties.js";
import type { OrderAttendance } from "../working-order-context.js";
import { applyAdjustment } from "../adjustments-apply.js";
import type { TradingContext } from "../trading-context.js";
import type { AdjustmentVenue } from "./adjustment-venue.js";
import { refundAsManager, statusOf, send, type BillVenue } from "./bill-venue.js";

// At import, before any test writes a role: a built-in role row keeps the permissions registered
// when it was written (`ensureBuiltInRoles`), so registering later leaves the supervisor without
// Approve discounts.
registerModulePermissions(ADJUSTMENTS_PERMISSIONS);

const OPERATOR = "cccccccc-0000-4000-8000-0000000000c1";

/** A Void reason with no note. */
export const CANCEL_REASON: AdjustmentReasonInput = {
  name: "Cancelled in a test",
  names: {},
  kind: "void",
  actions: ["cancel"],
  maxPercentBp: null,
  maxAmount: null,

  noteRequired: false,
};

/** A Comp reason giving a line away, applied by anyone with no approval and no note. */
export const GIVE_AWAY_REASON: AdjustmentReasonInput = {
  name: "Given away in a test",
  names: {},
  kind: "comp",
  actions: ["comp"],
  maxPercentBp: null,
  maxAmount: null,

  noteRequired: false,
};

/** A Comp reason taking a percentage off a whole bill, applied by anyone with no approval and no
 * note. */
export const COMP_BILL_REASON: AdjustmentReasonInput = {
  name: "Bill comped in a test",
  names: {},
  kind: "comp",
  actions: ["comp", "discount_percent"],
  maxPercentBp: null,
  maxAmount: null,

  noteRequired: false,
};

/** `reason`'s id, created the first time a database is asked for it. */
export async function reasonIdOf(tx: Transaction, reason: AdjustmentReasonInput): Promise<string> {
  const [found] = await tx
    .select({ id: adjustmentReasons.id })
    .from(adjustmentReasons)
    .where(eq(adjustmentReasons.name, reason.name));
  return found?.id ?? (await createAdjustmentReason(tx, reason)).id;
}

/** {@link CANCEL_REASON}'s id, created the first time a database is asked for it. */
export function cancelReasonId(tx: Transaction): Promise<string> {
  return reasonIdOf(tx, CANCEL_REASON);
}

/** A person with `id`, added as a supervisor when no person has that id: an adjustment is
 * requested by someone, and a supervisor holds Approve discounts, which a sent dish's cancel needs. */
export async function ensureOperator(tx: Transaction, id: string): Promise<string> {
  if (!(await tx.select({ id: persons.id }).from(persons).where(eq(persons.id, id)))[0]) {
    await seedPersons(tx, { id, displayName: `Operator ${id}`, role: "supervisor" });
  }
  return id;
}

/** Line `lineNo`'s id and the bill's revision, as they stand. */
async function lineAndRevision(
  tx: Transaction,
  orderId: string,
  lineNo: number,
): Promise<{ lineId: string; revision: number }> {
  const [line] = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(
      and(eq(workingOrderLines.workingOrderId, orderId), eq(workingOrderLines.lineNo, lineNo)),
    );
  if (line === undefined) throw new Error(`no line ${lineNo} on bill ${orderId}`);
  const [order] = await tx
    .select({ revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, orderId));
  return { lineId: line.id, revision: order!.revision };
}

/**
 * The body of `POST /api/working-orders/:id/adjustments` cancelling `quantity` of line `lineNo`, all
 * of it when absent, under {@link CANCEL_REASON} at the bill's current revision.
 */
export async function cancelBody(
  db: Database,
  orderId: string,
  lineNo: number,
  quantity?: string,
): Promise<Record<string, unknown>> {
  return withTransaction(db, async (tx) => {
    const { lineId, revision } = await lineAndRevision(tx, orderId, lineNo);
    return {
      submissionId: randomUUID(),
      expectedRevision: revision,
      expectedEdit: await readBillEditState(tx, orderId),
      lineId,
      reasonId: await cancelReasonId(tx),
      action: "cancel",
      ...(quantity === undefined ? {} : { quantity }),
      note: null,
    };
  });
}

/**
 * Cancel `quantity` of line `lineNo` of a party's bill, all of it when absent, through
 * {@link applyAdjustment}, which the adjustment route calls, without the route's invoice issue: at
 * the bill's current revision, under {@link CANCEL_REASON}. `operatorId` is made a person when it is
 * not one yet.
 */
export async function cancelLine(
  tx: Transaction,
  cfg: TradingContext,
  orderId: string,
  lineNo: number,
  quantity?: string,
  operatorId?: string,
): Promise<{ adjustmentIds: string[]; revision: number }> {
  const { lineId, revision } = await lineAndRevision(tx, orderId, lineNo);
  return applyAdjustment(
    tx,
    cfg,
    {
      admission: testTradingAdmission(),
      orderId,
      expectedEdit: await readBillEditState(tx, orderId),
      submissionId: randomUUID(),
      expectedRevision: revision,
      lineId,
      reasonId: await cancelReasonId(tx),
      action: "cancel",
      ...(quantity === undefined ? {} : { quantity }),
      note: null,
      operatorId: await ensureOperator(tx, operatorId ?? OPERATOR),
    },
    cfg.locale,
  );
}

/** Seeds a comp on an open bill for tests of a later operation that settles it. */
export async function seedGivenAwayLine(venue: BillVenue, billId: string, lineNo: number) {
  return withTransaction(venue.db, async (tx) => {
    const { lineId, revision } = await lineAndRevision(tx, billId, lineNo);
    await applyAdjustment(
      tx,
      venue.cfg,
      {
        admission: testTradingAdmission(),
        orderId: billId,
        expectedEdit: await readBillEditState(tx, billId),
        submissionId: randomUUID(),
        expectedRevision: revision,
        lineId,
        reasonId: await reasonIdOf(tx, GIVE_AWAY_REASON),
        action: "comp",
        note: null,
        operatorId: venue.operatorId,
      },
      venue.cfg.locale,
    );
  });
}

/** Takes `percentBp` off the whole bill through the adjustment route, under
 * {@link COMP_BILL_REASON}: 10000 makes it free. */
export async function compWholeBill(
  venue: BillVenue,
  billId: string,
  percentBp: number,
): Promise<void> {
  const reasonId = await withTransaction(venue.db, (tx) => reasonIdOf(tx, COMP_BILL_REASON));
  const body = await cancelBody(venue.db, billId, 1);
  const comped = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/adjustments`,
    { ...body, lineId: null, reasonId, action: "discount_percent", percentBp },
  );
  expect(comped.status).toBe(200);
}

export async function observedCancelItem(
  tx: Transaction,
  orderId: string,
  lineNo: number,
  quantity?: string,
) {
  const { lineId, revision } = await lineAndRevision(tx, orderId, lineNo);
  const [line] = await tx.select().from(workingOrderLines).where(eq(workingOrderLines.id, lineId));
  const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, orderId));
  const target = bill!.partyId ?? { billId: orderId };
  const body: Omit<CancelItemAsk, "approver"> = {
    expectedEdit: await readBillEditState(tx, orderId),
    expectedBillRevision: revision,
    ...(bill!.partyId === null
      ? {}
      : { expectedPartyRevision: await partyRevision(tx, bill!.partyId) }),
    expectedContext: await readCancellationContext(tx, target, lineId),
    quantity: quantity ?? thousandthsToDecimal(line!.quantity),
    outcome: "remove_charge",
    submissionId: randomUUID(),
  };
  return { target, lineId, body };
}

export async function cancelItemForTest(
  tx: Transaction,
  cfg: TradingContext,
  orderId: string,
  lineNo: number,
  quantity?: string,
  operatorId?: string,
  attendance?: OrderAttendance,
  overrides: Partial<Omit<CancelItemAsk, "approver">> = {},
) {
  const { target, lineId, body } = await observedCancelItem(tx, orderId, lineNo, quantity);
  return cancelItem(
    tx,
    cfg,
    target,
    lineId,
    {
      ...body,
      reasonId: await cancelReasonId(tx),
      admission: testTradingAdmission(),
      ...overrides,
    },
    await ensureOperator(tx, operatorId ?? OPERATOR),
    attendance,
  );
}

export async function cancelItemRequest(
  db: Database,
  orderId: string,
  lineNo: number,
  quantity?: string,
  overrides: Partial<CancelItemAsk> = {},
) {
  const observed = await withTransaction(db, async (tx) => {
    const current = await observedCancelItem(tx, orderId, lineNo, quantity);
    if (overrides.lineIds !== undefined)
      current.body.expectedContext = await readCancellationContext(
        tx,
        current.target,
        current.lineId,
        overrides.lineIds,
      );
    return current;
  });
  const path =
    typeof observed.target === "string"
      ? `/api/parties/${observed.target}/lines/${observed.lineId}/cancel-item`
      : `/api/working-orders/${orderId}/lines/${observed.lineId}/cancel-item`;
  return { path, body: { ...observed.body, ...overrides } };
}

export async function cancelItemHttp(
  db: Database,
  app: Parameters<typeof send>[0],
  cookie: string,
  orderId: string,
  lineNo: number,
  quantity?: string,
  overrides: Partial<CancelItemAsk> = {},
) {
  const { path, body } = await cancelItemRequest(db, orderId, lineNo, quantity, overrides);
  return send(app, cookie, "POST", path, body);
}

/**
 * The request cancelling several dishes of a table's bill, read as it stands now. A dish is named
 * by its line, or by every portion line of its till row.
 */
export async function cancelItemsRequest(
  db: Database,
  billId: string,
  dishes: readonly (string | readonly string[])[],
  overrides: Record<string, unknown> = {},
) {
  return withTransaction(db, async (tx) => {
    const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, billId));
    const partyId = bill!.partyId!;
    const named = [];
    for (const dish of dishes) {
      const row = typeof dish === "string" ? undefined : [...dish];
      const lineId = row === undefined ? (dish as string) : row[0]!;
      named.push({
        lineId,
        ...(row === undefined ? {} : { lineIds: row }),
        expectedContext: await readCancellationContext(tx, partyId, lineId, row),
      });
    }
    const body: Record<string, unknown> = {
      submissionId: randomUUID(),
      expectedEdit: await readBillEditState(tx, billId),
      expectedPartyRevision: await partyRevision(tx, partyId),
      expectedBillRevision: bill!.revision,
      outcome: "remove_charge",
      dishes: named,
      ...overrides,
    };
    return { path: `/api/parties/${partyId}/cancel-items`, body };
  });
}

/**
 * Cancels all of line `lineNo` of a settled bill keeping its charge, with the Refund tick, through
 * {@link cancelItem}, as Cancel and refund does; answers the cancel's id for a refund to name.
 */
export async function refundableCancel(
  db: Database,
  cfg: TradingContext,
  orderId: string,
  lineNo: number,
  operatorId?: string,
): Promise<string> {
  return withTransaction(db, async (tx) => {
    const answer = await cancelItemForTest(
      tx,
      cfg,
      orderId,
      lineNo,
      undefined,
      operatorId,
      undefined,
      {
        outcome: "keep_charge",
        refundHandoff: true,
      },
    );
    const linked = answer.refundLinks?.[0]?.adjustmentId;
    if (linked === undefined) throw new Error(`cancel of line ${lineNo} named no refund link`);
    return linked;
  });
}

export async function settleCancelledCash(venue: AdjustmentVenue, billId: string, amount: string) {
  const payments = await venue.db
    .select()
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, billId));
  expect(payments).toHaveLength(1);
  const [receipt] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, billId));
  const result = await refundAsManager(
    { app: venue.app, cookie: venue.cookie.manager, adminId: venue.managerId },
    billId,
    payments[0]!.id,
    amount,
    { overpaid: true, withoutPin: true },
  );
  expect(result.status, JSON.stringify(result.json)).toBe(200);
  expect(result.json).toMatchObject({ refund: { state: "completed", appliedAmount: amount } });
  expect(
    await venue.db
      .select({ applied: refunds.appliedAmount, state: refunds.state })
      .from(refunds)
      .innerJoin(tenders, eq(tenders.id, refunds.tenderId))
      .where(eq(tenders.saleId, receipt!.id)),
  ).toEqual([{ applied: decimalToCents(decimal(amount)), state: "completed" }]);
  expect(await statusOf(venue, billId)).toBe("settled");
  return venue.db
    .select({ total: sales.total })
    .from(sales)
    .where(eq(sales.correctsSaleId, receipt!.id));
}
