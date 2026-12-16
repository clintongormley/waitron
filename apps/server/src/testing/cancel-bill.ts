import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import { withIssuanceTransaction } from "@waitron/core";
import { workingOrders, type Database } from "@waitron/db";
import type { Override, PinAttempts } from "@waitron/identity";
import { readBillEditState } from "../bill-editing.js";
import {
  closeWithoutPaying,
  prepareCloseWithoutPaying,
  type CloseDeps,
  type CloseWithoutPayingView,
} from "../close-without-paying.js";
import { partyRevision } from "../parties.js";
import type { DeviceRequestConfig } from "../trading-context.js";
import { withTransactionUndone } from "../undone-write.js";
import { send, type Answer } from "./bill-venue.js";
import { closingEditsForTest } from "./party-close-fixture.js";

export const closeWithoutPayingPath = (billId: string) =>
  `/api/bills/${billId}/close-without-paying`;

/** The request cancelling the bill as it stands now, for a till that was shown `shown`. */
export async function cancelBillRequest(
  db: Database,
  billId: string,
  shown: unknown,
  override?: Override,
) {
  const [bill] = await db
    .select({ partyId: workingOrders.partyId, revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  const { partyId, revision } = bill!;
  return {
    submissionId: randomUUID(),
    ending: "cancel" as const,
    shown,
    ...(partyId === null
      ? { expectedRevision: revision, expectedEdits: [await readBillEditState(db, billId)] }
      : {
          expectedPartyRevision: await partyRevision(db, partyId),
          expectedEdits: await closingEditsForTest(db, partyId),
        }),
    ...(override === undefined ? {} : { override }),
  };
}

/** Cancels the bill over Close without paying, as the till does. `view` is what the till was shown;
 * when that read is refused, the answer is its refusal and nothing is sent. */
export async function cancelBillOnTill(
  { app, cookie, db }: { app: Hono; cookie: string; db: Database },
  billId: string,
  { override }: { override?: Override } = {},
): Promise<Answer & { view?: CloseWithoutPayingView }> {
  const path = closeWithoutPayingPath(billId);
  const read = await send(app, cookie, "GET", path);
  if (read.status !== 200) return read;
  const view = read.json as unknown as CloseWithoutPayingView;
  const request = await cancelBillRequest(db, billId, view.shown, override);
  return { view, ...(await send(app, cookie, "POST", path, request)) };
}

/** {@link cancelBillOnTill}, except that a refused read does not stop it: the request goes all the
 * same, as from a till that read the bill earlier, so the answer is the cancel's own. */
export async function pressCancelOnTill(
  { app, cookie, db }: { app: Hono; cookie: string; db: Database },
  billId: string,
  { override }: { override?: Override } = {},
): Promise<Answer> {
  const { view, ...answer } = await cancelBillOnTill({ app, cookie, db }, billId, { override });
  if (view !== undefined) return answer;
  const request = await cancelBillRequest(db, billId, "", override);
  return send(app, cookie, "POST", closeWithoutPayingPath(billId), request);
}

/** Cancels the bill as the route does, for a suite with no till app: reads it, then closes it on the
 * operator's own rights. The reason is named in English for an operator with no language. */
export async function cancelBillDirectly(
  { db, ...deps }: CloseDeps & { db: Database },
  cfg: DeviceRequestConfig,
  billId: string,
  operator: { personId: string; sessionId: string; attempts: PinAttempts },
) {
  const { view } = await withTransactionUndone(db, (tx) =>
    prepareCloseWithoutPaying(tx, deps, cfg, billId, operator.personId),
  );
  const request = await cancelBillRequest(db, billId, view.shown);
  return withIssuanceTransaction(db, (tx) =>
    closeWithoutPaying(tx, deps, cfg, billId, { ...request, shown: view.shown }, operator, "en-GB"),
  );
}
