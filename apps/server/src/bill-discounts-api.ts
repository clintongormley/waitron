import type { Hono } from "hono";
import { and, eq, inArray, sql } from "drizzle-orm";
import { deletePendingDiscounts } from "@waitron/adjustments";
import { billDiscounts, recordActivity, withTransaction, workingOrders } from "@waitron/db";
import { holds, readPersonAuthority } from "@waitron/identity";
import { readRawJsonBody, requireBodyUuid } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import { namedAsHeld } from "./bill-discounts-crystallise.js";
import { heldDiscountBillRevision } from "./bill-discounts-give.js";
import { readHeldBillDiscounts } from "./bill-discounts-read.js";
import { parseBillEditExpected, requireOrderBillEditor } from "./bill-editing.js";
import { asObject } from "./bill-payments-api.js";
import type { Logger } from "./logger.js";
import { bumpPartyRevision, partyOfOrder, partyRevisionOfOrder } from "./parties.js";
import type { Run } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { requireRevision, requireTabParam } from "./till-request-fields.js";
import { requireSession } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { captureOrderEdit, readOrderRevision } from "./working-order-context.js";
import { refusePendingPartPayment, refuseRefundInProgress } from "./working-order-edit-state.js";
import { checkZones } from "./zone-access.js";
import "./errors.js";

/**
 * The till's Remove on a held discount (plan A1621 D22), behind the till session: takes the
 * discount, every row given with it, off a bill that is open or placed with no sale, with no PIN
 * and never refused for the simplified-invoice limit. It writes no line, so a placed bill stays
 * placed (D23 point 2). Answers the bill's new revision and its party.
 */
export function mountBillDiscountsApi(app: Hono, deps: TillApiDeps, log: Logger, run: Run): void {
  app.delete("/api/working-orders/:id/discounts/:discountId", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const orderId = requireTabParam(c.req.param("id")).toLowerCase();
      const discountId = requireBodyUuid(c.req.param("discountId"), "discountId").toLowerCase();
      const body = asObject(await readRawJsonBody<unknown>(c));
      const expectedRevision = requireRevision(body.expectedRevision, "expectedRevision");
      const expectedEdit =
        body.expectedEdit == null ? null : parseBillEditExpected(body.expectedEdit);
      const answer = await withTransaction(deps.db, async (tx) => {
        await requireEconomicWrite(tx, deps.cfg, deps.admission);
        await checkZones(tx, session, [{ orderId }]);
        if (!holds(await readPersonAuthority(tx, personId), "adjustment.apply")) {
          throw new AppError("authorization.not_permitted", { permission: "adjustment.apply" });
        }
        const revision = await heldDiscountBillRevision(tx, orderId);
        await refuseRefundInProgress(tx, [orderId]);
        await refusePendingPartPayment(tx, [orderId], "any");
        const { bill, worked } = await readHeldBillDiscounts(tx, orderId);
        const removed = namedAsHeld(bill, worked, discountId);
        if (removed === undefined) {
          // The till sends an unanswered Remove again with the revision it first sent; once that
          // Remove has moved the bill on, a discount no longer held is the one it took.
          const [elsewhere] = await tx
            .select({ id: billDiscounts.id })
            .from(billDiscounts)
            .where(eq(billDiscounts.id, discountId));
          if (elsewhere !== undefined || revision <= expectedRevision) throw invalid("discountId");
          return { revision, party: await partyRevisionOfOrder(tx, orderId) };
        }
        if (revision !== expectedRevision) {
          throw new AppError("working_order.out_of_date", { workingOrderId: orderId, revision });
        }
        await requireOrderBillEditor(tx, orderId, { operatorId: personId, expectedEdit });
        const givenTogether = bill!.held.get(discountId)!.givenTogether;
        await deletePendingDiscounts(
          tx,
          [...bill!.held.values()]
            .filter((row) => row.givenTogether === givenTogether)
            .map(({ id }) => id),
        );
        await tx
          .update(workingOrders)
          .set({ revision: sql`${workingOrders.revision} + 1` })
          .where(
            and(eq(workingOrders.id, orderId), inArray(workingOrders.status, ["open", "placed"])),
          );
        const partyId = await partyOfOrder(tx, orderId);
        if (partyId !== null) await bumpPartyRevision(tx, partyId);
        const at = deps.attendance === undefined ? undefined : deps.clock.now().instant;
        await recordActivity(tx, {
          ...(at === undefined ? {} : { at }),
          kind: "discount.removed",
          subjectId: orderId,
          personId,
          data: { ...removed, left: null },
        });
        const moved = await readOrderRevision(tx, orderId);
        if (deps.attendance !== undefined) {
          await captureOrderEdit(
            tx,
            { recorder: deps.attendance, clock: deps.clock },
            orderId,
            personId,
            moved,
            "adjustment",
            at?.toISOString(),
          );
        }
        return { revision: moved, party: await partyRevisionOfOrder(tx, orderId) };
      });
      return c.json(answer);
    }),
  );
}
