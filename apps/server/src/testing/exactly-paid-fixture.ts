import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect } from "vitest";
import { billPayments } from "@waitron/db";
import { filedForOrder } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { decimalToCents, decimal } from "@waitron/shared";
import {
  fiscalRecordCount,
  inTx,
  send,
  statusOf,
  type Answer,
  type BillVenue,
} from "./bill-venue.js";
import { reopeningsOf } from "./bill-reopenings.js";
import { seedGivenAwayLine } from "./cancel-line.js";
import { placeOrder } from "./order-writer-fixture.js";
import { testTradingAdmission } from "./trading-admission.js";
import { readBillEditState } from "../bill-editing.js";
import { parkOrder } from "../working-order-open.js";

/** The payment a till sends to close a bill that has nothing left to pay. */
export function closeRequest(fields: Record<string, unknown> = {}) {
  return {
    submissionId: randomUUID(),
    kind: "contribution",
    amount: "0.00",
    method: "cash",
    tendered: "0.00",
    applied: "0.00",
    tip: "0.00",
    ...fields,
  };
}

/** The revision a till names to close the bill as it now stands: a Counter order's own, and none
 * for a bill at a table. */
export function closeRevision(venue: Pick<BillVenue, "db">, billId: string): { revision?: number } {
  const [order] = venue.db.all<{ revision: number }>(
    sql`select revision from working_orders where id = ${billId} and party_id is null`,
  );
  return order === undefined ? {} : { revision: order.revision };
}

/** Presses the button that closes the bill, as `cookie`'s till does. */
export async function pressClose(
  venue: Pick<BillVenue, "db" | "app">,
  cookie: string,
  billId: string,
  fields: Record<string, unknown> = {},
): Promise<Answer> {
  const path = `/api/working-orders/${billId}/payments`;
  const expectedEdit = await inTx(venue, (tx) => readBillEditState(tx, billId));
  const body = closeRequest({ ...closeRevision(venue, billId), expectedEdit, ...fields });
  return send(venue.app, cookie, "POST", path, body);
}

/** Expects `change`, which staff made to the bill, to have left it open with nothing filed for it, and
 * to have answered no invoice. */
export async function expectStillOpen(
  venue: Pick<BillVenue, "db">,
  billId: string,
  change: Answer,
  status = "open",
): Promise<void> {
  expect(change.status, JSON.stringify(change.json)).toBeLessThan(300);
  expect(JSON.stringify(change.json) ?? "").not.toMatch(/invoice":/i);
  expect(await statusOf(venue, billId)).toBe(status);
  expect(fiscalRecordCount(venue, billId)).toBe(0);
}

/** {@link expectStillOpen}, then one press of the button closes the bill and files one record.
 * Answers the press. */
export async function expectClosedByButton(
  venue: Pick<BillVenue, "db" | "app">,
  cookie: string,
  billId: string,
  change: Answer,
  status = "open",
): Promise<Answer> {
  await expectStillOpen(venue, billId, change, status);
  const closed = await pressClose(venue, cookie, billId);
  expect(closed.status, JSON.stringify(closed.json)).toBe(200);
  expect(closed.json).toHaveProperty("invoice");
  expect(await statusOf(venue, billId)).toBe("settled");
  expect(fiscalRecordCount(venue, billId)).toBe(1);
  return closed;
}

/** Runs `change`, by staff, which must leave the reopened bill open and file nothing, then closes the
 * bill with one press of the button. Answers what `change` does. */
export async function changeThenPress<T>(
  venue: Pick<BillVenue, "db" | "app" | "cookie">,
  billId: string,
  change: () => Promise<T>,
): Promise<T> {
  const records = fiscalRecordCount(venue);
  const answer = await change();
  expect(await statusOf(venue, billId)).toBe("open");
  expect(reopeningsOf(venue.db, billId).at(-1)).toMatchObject({ closedHow: null });
  expect(fiscalRecordCount(venue)).toBe(records);
  const closed = await pressClose(venue, venue.cookie, billId);
  expect(closed.status, JSON.stringify(closed.json)).toBe(200);
  expect(await statusOf(venue, billId)).not.toBe("open");
  return answer;
}

export function openedAt(venue: BillVenue, billId: string, at: string): void {
  venue.db.run(sql`update working_orders set trusted_opened_at = ${at} where id = ${billId}`);
}

/** Cash the first till took on the bill at `at`, stored without the closing a payment does. */
export async function storeCash(
  venue: Pick<BillVenue, "db" | "operatorId" | "deviceId">,
  billId: string,
  amount: string,
  at = new Date().toISOString(),
): Promise<string> {
  const cents = decimalToCents(decimal(amount));
  const [payment] = await inTx(venue, (tx) =>
    tx
      .insert(billPayments)
      .values({
        workingOrderId: billId,
        submissionId: randomUUID(),
        fingerprint: randomUUID(),
        kind: "contribution",
        method: "cash",
        applied: cents,
        tendered: cents,
        tip: 0,
        state: "received",
        createdAt: at,
        receivedAt: at,
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: venue.deviceId,
      })
      .returning({ id: billPayments.id }),
  );
  return payment!.id;
}

/** A Counter order of one of each named dish in `zoneId`, not sent to the kitchen. */
export async function heldCounterOrder(
  venue: BillVenue,
  zoneId: string,
  names: string[],
  opened?: string,
): Promise<string> {
  const id = randomUUID();
  await parkOrder({ db: venue.db }, venue.cfg, {
    id,
    lines: names.map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
    zoneId,
    operatorId: venue.operatorId,
  });
  if (opened !== undefined) openedAt(venue, id, opened);
  return id;
}

/** {@link heldCounterOrder} sent to the kitchen, the lines in `givenAway` made free first. */
export async function sentCounterOrder(
  venue: BillVenue,
  zoneId: string,
  names: string[],
  { opened, givenAway = [] }: { opened?: string; givenAway?: number[] } = {},
): Promise<string> {
  const id = await heldCounterOrder(venue, zoneId, names, opened);
  for (const lineNo of givenAway) await seedGivenAwayLine(venue, id, lineNo);
  const { db, backend, clock } = venue;
  const deps = { db, backend, clock, admission: testTradingAdmission() };
  // A box whose time is not confirmed still sends an order opened on an earlier day.
  await placeOrder(deps, { ...venue.cfg, clockUnconfirmed: () => true }, id, venue.operatorId);
  return id;
}

export function filedOf(venue: Pick<BillVenue, "db">, billId: string) {
  return filedForOrder(venue.db, billId);
}

/** When the order was handed over, or null while it waits. */
export function collectedAt(venue: BillVenue, id: string): string | null {
  return venue.db.all<{ at: string | null }>(
    sql`select collected_at as at from working_orders where id = ${id}`,
  )[0]!.at;
}
