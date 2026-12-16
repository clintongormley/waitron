import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Hono } from "hono";
import { workingOrders, type Database } from "@waitron/db";
import type { Override } from "@waitron/identity";
import { readBillEditState } from "../bill-editing.js";
import type { CloseWithoutPayingView } from "../close-without-paying.js";
import { partyRevision } from "../parties.js";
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
    ending: "cancel",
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
