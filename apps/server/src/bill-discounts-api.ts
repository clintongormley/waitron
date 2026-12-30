import type { Hono } from "hono";
import { and, eq, inArray, sql } from "drizzle-orm";
import { deletePendingDiscounts, recordDiscountTakenOff } from "@waitron/adjustments";
import {
  billDiscounts,
  recordActivity,
  type Database,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { withIssuanceTransaction } from "@waitron/core";
import { holds, readPersonAuthority, type PinThrottle } from "@waitron/identity";
import { readRawJsonBody, requireBodyUuid } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { approvedBy, type AdjustmentArgs } from "./adjustments-apply.js";
import { refuseBelowAdvances } from "./bill-advances.js";
import { invalid } from "./bill-allocation.js";
import { afterStaffChange } from "./after-staff-change.js";
import { namedAsHeld } from "./bill-discounts-crystallise.js";
import { heldDiscountBillRevision } from "./bill-discounts-give.js";
import { readHeldBillDiscounts } from "./bill-discounts-read.js";
import { removalPastLimits } from "./bill-discounts-remove-limits.js";
import { withoutRows } from "./bill-discounts-standing.js";
import { parseBillEditExpected, requireOrderBillEditor } from "./bill-editing.js";
import { asObject, submissionIdOf } from "./bill-payments-api.js";
import type { Logger } from "./logger.js";
import { sendingCfg } from "./made-here.js";
import { withCheckUnder, withPinCheckAhead } from "./pin-check-ahead.js";
import { withPlacedOrderOpenForDiscounts } from "./sent-order-open.js";
import { readBillsOffTable, removableDiscounts } from "./reopened-bill-read.js";
import { discountTakeOff, readDiscountTakingOff } from "./reopening-discount-take-off.js";
import { keepTakeOff } from "./reopening-take-offs.js";
import { requestCfg } from "./request-config.js";
import { regroupBills } from "./set-menu-regroup.js";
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
import { storedOrderTotal } from "./stored-order-lines.js";
import { requireSession } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { captureOrderEdit, readOrderRevision, saleDepsOf } from "./working-order-context.js";
import { refusePendingPartPayment, refuseRefundInProgress } from "./working-order-edit-state.js";
import { checkZones } from "./zone-access.js";
import "./errors.js";

/**
 * The till's Remove on a held discount (plan A1621 D22), behind the till session: takes the
 * discount, every row given with it, off a bill that is open with no sale or reopened, or placed
 * with no sale. A Remove sent again under its
 * submission id is answered as it was the first time. One naming a discount the bill no longer
 * holds, sent against an older revision, is `working_order.out_of_date`, so the till reads again; so is
 * one {@link removableDiscounts} bars off the table.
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
      const toCheck = await removalApproverToCheck(
        deps.db,
        { orderId, discountId, personId, expectedRevision, expectedEdit },
        parsedApprover,
      );
      const saleCfg = sendingCfg(requestCfg(deps.cfg, session), c, session.device);
      const fiscal = saleDepsOf(deps, log);
      const answer = await withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
        withIssuanceTransaction(
          deps.db,
          async (tx) => {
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
              async () => {
                await removeHeldDiscount(tx, deps, {
                  orderId,
                  discountId,
                  personId,
                  expectedRevision,
                  expectedEdit,
                  approver,
                });
                await afterStaffChange(tx, fiscal, saleCfg, orderId);
                return {
                  revision: await readOrderRevision(tx, orderId),
                  party: await partyRevisionOfOrder(tx, orderId),
                };
              },
            );
          },
          log,
        ),
      );
      return c.json(answer);
    }),
  );
}

interface RemoveAsk {
  orderId: string;
  discountId: string;
  personId: string;
  expectedRevision: number;
  expectedEdit: BillEditExpected | null;
}

/**
 * The approver whose PIN the transaction will check: the Remove, read now, needs an approver. A
 * Remove refused here, such as one sent again after it was done, names no one, so its PIN is not
 * checked; the transaction then refuses it or answers it as it was answered first.
 */
async function removalApproverToCheck(
  db: Database,
  ask: RemoveAsk,
  approver: { personId: string; pin: string } | undefined,
): Promise<{ personId: string; pin: string } | undefined> {
  if (approver === undefined) return undefined;
  let past;
  try {
    ({ past } = await planRemoval(db, ask));
  } catch {
    return undefined;
  }
  return past === null ? undefined : approver;
}

/** What removing `ask.discountId` takes off and what it needs an approver for, writing nothing;
 * refused as {@link mountBillDiscountsApi} says. */
async function planRemoval(tx: Transaction, ask: RemoveAsk) {
  const { orderId, discountId, personId, expectedRevision, expectedEdit } = ask;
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
  const named = bill!.held.get(discountId)!;
  const refundedSince =
    (await readBillsOffTable(tx, [orderId])).has(orderId) &&
    !(await removableDiscounts(tx, orderId)).includes(discountId);
  if (refundedSince || revision !== expectedRevision) {
    throw new AppError("working_order.out_of_date", { workingOrderId: orderId, revision });
  }
  await requireOrderBillEditor(tx, orderId, { operatorId: personId, expectedEdit });
  const gone = new Set(
    [...bill!.held.values()]
      .filter((row) => row.givenTogether === named.givenTogether)
      .map(({ id }) => id),
  );
  const past = await removalPastLimits(tx, orderId, {
    before: bill!,
    after: withoutRows(bill!, gone),
    changed: gone,
    operatorId: personId,
  });
  return { removed, gone, past, named, held: { bill: bill!, worked } };
}

/** Takes the discount off as {@link mountBillDiscountsApi} says, its checks made first, and has
 * {@link regroupBills} work the bill's set menus out again, so a dish whose own discount goes
 * rejoins one. */
export async function removeHeldDiscount(
  tx: Transaction,
  deps: Pick<TillApiDeps, "attendance" | "clock">,
  ask: RemoveAsk & { approver: AdjustmentArgs["approver"] },
) {
  const { orderId, personId, approver } = ask;
  const { removed, gone, past, named, held } = await planRemoval(tx, ask);
  const approved = past === null ? null : await approvedBy(tx, past.approval, approver, past.named);
  const at = deps.attendance === undefined ? undefined : deps.clock.now().instant;
  const takingOff = await readDiscountTakingOff(tx, orderId, held, gone);
  // Regrouping writes lines, so a placed bill is opened for it while it still holds the discount.
  await withPlacedOrderOpenForDiscounts(tx, orderId, async () => {
    await deletePendingDiscounts(tx, [...gone]);
    await regroupBills(tx, [orderId]);
  });
  const recordId = await recordDiscountTakenOff(tx, orderId, named, personId, approved);
  if (recordId !== null && takingOff !== null)
    await keepTakeOff(tx, recordId, await discountTakeOff(tx, orderId, takingOff));
  // A dish back in a set menu can leave the bill cheaper than with its discount.
  await refuseBelowAdvances(tx, orderId, () => storedOrderTotal(tx, orderId));
  await tx
    .update(workingOrders)
    .set({ revision: sql`${workingOrders.revision} + 1` })
    .where(and(eq(workingOrders.id, orderId), inArray(workingOrders.status, ["open", "placed"])));
  const partyId = await partyOfOrder(tx, orderId);
  if (partyId !== null) await bumpPartyRevision(tx, partyId);
  await recordActivity(tx, {
    ...(at === undefined ? {} : { at }),
    kind: "discount.removed",
    subjectId: orderId,
    personId,
    data: { ...removed, left: null, approvedBy: approved },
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
