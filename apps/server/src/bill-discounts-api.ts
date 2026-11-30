import type { Hono } from "hono";
import { and, eq, inArray, sql } from "drizzle-orm";
import { deletePendingDiscounts } from "@waitron/adjustments";
import {
  billDiscounts,
  recordActivity,
  withTransaction,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { holds, readPersonAuthority, type PinThrottle } from "@waitron/identity";
import { readRawJsonBody, requireBodyUuid } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { approvedBy, type AdjustmentArgs } from "./adjustments-apply.js";
import { invalid } from "./bill-allocation.js";
import { namedAsHeld } from "./bill-discounts-crystallise.js";
import { heldDiscountBillRevision } from "./bill-discounts-give.js";
import { readHeldBillDiscounts } from "./bill-discounts-read.js";
import { removalPastLimits } from "./bill-discounts-remove-limits.js";
import { withoutRows } from "./bill-discounts-standing.js";
import { parseBillEditExpected, requireOrderBillEditor } from "./bill-editing.js";
import { asObject, submissionIdOf } from "./bill-payments-api.js";
import type { Logger } from "./logger.js";
import { withCheckUnder, withPinCheckAhead } from "./pin-check-ahead.js";
import type { BillEditExpected } from "./order-drafts.js";
import {
  bumpPartyRevision,
  partyOfOrder,
  partyRevisionOfOrder,
  runServiceCommand,
} from "./parties.js";
import type { Run } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import {
  overridePinAttempts,
  parseDrawerOverride,
  requireRevision,
  requireTabParam,
} from "./till-request-fields.js";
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
 * placed (D23 point 2). Answers the bill's new revision and its party; a Remove sent again under
 * its submission id is answered as it was the first time. One naming a discount the bill no longer
 * holds, sent against an older revision, is `working_order.out_of_date`, so the till reads again.
 * A Remove that would take another held discount past its limit needs an approver's PIN, as the
 * comp window's discount would (`adjustment.approval_required`, naming those discounts).
 */
export function mountBillDiscountsApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
  pinThrottle: PinThrottle,
): void {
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
      const submissionId = submissionIdOf(body);
      const parsedApprover = parseDrawerOverride(
        body.approver as { personId?: unknown; pin?: unknown } | undefined,
      );
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const answer = await withPinCheckAhead(deps.db, parsedApprover, attempts, (checked) =>
        withTransaction(deps.db, async (tx) => {
          await requireEconomicWrite(tx, deps.cfg, deps.admission);
          await checkZones(tx, session, [{ orderId }]);
          if (!holds(await readPersonAuthority(tx, personId), "adjustment.apply")) {
            throw new AppError("authorization.not_permitted", { permission: "adjustment.apply" });
          }
          const approver = withCheckUnder(parsedApprover, checked, attempts);
          return runServiceCommand(
            tx,
            { kind: "bill", workingOrderId: orderId },
            submissionId,
            "discount.remove",
            {
              orderId,
              discountId,
              expectedEdit,
              operatorId: personId,
              approverId: approver?.personId,
            },
            () =>
              removeHeld(tx, deps, {
                orderId,
                discountId,
                personId,
                expectedRevision,
                expectedEdit,
                approver,
              }),
          );
        }),
      );
      return c.json(answer);
    }),
  );
}

async function removeHeld(
  tx: Transaction,
  deps: TillApiDeps,
  ask: {
    orderId: string;
    discountId: string;
    personId: string;
    expectedRevision: number;
    expectedEdit: BillEditExpected | null;
    approver: AdjustmentArgs["approver"];
  },
) {
  const { orderId, discountId, personId, expectedRevision, expectedEdit, approver } = ask;
  const revision = await heldDiscountBillRevision(tx, orderId);
  await refuseRefundInProgress(tx, [orderId]);
  await refusePendingPartPayment(tx, [orderId], "any");
  const { bill, worked } = await readHeldBillDiscounts(tx, orderId);
  const removed = namedAsHeld(bill, worked, discountId);
  if (removed === undefined) {
    const [elsewhere] = await tx
      .select({ id: billDiscounts.id })
      .from(billDiscounts)
      .where(eq(billDiscounts.id, discountId));
    if (elsewhere !== undefined || revision === expectedRevision) throw invalid("discountId");
    throw new AppError("working_order.out_of_date", { workingOrderId: orderId, revision });
  }
  if (revision !== expectedRevision) {
    throw new AppError("working_order.out_of_date", { workingOrderId: orderId, revision });
  }
  await requireOrderBillEditor(tx, orderId, { operatorId: personId, expectedEdit });
  const givenTogether = bill!.held.get(discountId)!.givenTogether;
  const gone = new Set(
    [...bill!.held.values()]
      .filter((row) => row.givenTogether === givenTogether)
      .map(({ id }) => id),
  );
  const past = await removalPastLimits(tx, orderId, {
    before: bill!,
    after: withoutRows(bill!, gone),
    changed: gone,
    operatorId: personId,
  });
  const approved =
    past === null
      ? null
      : await approvedBy(tx, past.approval, approver, { discounts: past.discounts });
  await deletePendingDiscounts(tx, [...gone]);
  await tx
    .update(workingOrders)
    .set({ revision: sql`${workingOrders.revision} + 1` })
    .where(and(eq(workingOrders.id, orderId), inArray(workingOrders.status, ["open", "placed"])));
  const partyId = await partyOfOrder(tx, orderId);
  if (partyId !== null) await bumpPartyRevision(tx, partyId);
  const at = deps.attendance === undefined ? undefined : deps.clock.now().instant;
  await recordActivity(tx, {
    ...(at === undefined ? {} : { at }),
    kind: "discount.removed",
    subjectId: orderId,
    personId,
    data: { ...removed, left: null, ...(approved === null ? {} : { approvedBy: approved }) },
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
}
