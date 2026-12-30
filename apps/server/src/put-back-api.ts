import type { Hono } from "hono";
import { recordDiscountTakenOff } from "@waitron/adjustments";
import { withIssuanceTransaction } from "@waitron/core";
import type { Transaction } from "@waitron/db";
import type { PinThrottle } from "@waitron/identity";
import { readRawJsonBody, requireBodyUuid } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import type { AdjustmentArgs } from "./adjustments-apply.js";
import { afterStaffChange } from "./after-staff-change.js";
import { invalid } from "./bill-allocation.js";
import { heldDiscountBillRevision } from "./bill-discounts-give.js";
import { readHeldBillDiscounts } from "./bill-discounts-read.js";
import { parseBillEditExpected, requireOrderBillEditor } from "./bill-editing.js";
import { asObject, submissionIdOf } from "./bill-payments-api.js";
import type { Logger } from "./logger.js";
import { sendingCfg } from "./made-here.js";
import type { BillEditExpected } from "./order-drafts.js";
import { partyRevisionOfOrder, runServiceCommand } from "./parties.js";
import { withCheckUnder, withPinCheckAhead } from "./pin-check-ahead.js";
import { approvedBeside, putDiscountBack } from "./reopening-discount-take-off.js";
import { markPutBack, readTakeOffs, restoreTakenOff } from "./reopening-take-offs.js";
import { requestCfg } from "./request-config.js";
import { regroupBills } from "./set-menu-regroup.js";
import { refuseOrderOverSimplifiedLimit, totalBeforeEdit } from "./stored-order-lines.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { Run } from "./till-api-errors.js";
import {
  overridePinAttempts,
  parseDrawerOverride,
  requireRevision,
  requireTabParam,
} from "./till-request-fields.js";
import { requireSession } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import type { TradingContext } from "./trading-context.js";
import { raiseRevisions } from "./waiting-customer-change.js";
import { captureOrderEdit, readOrderRevision, saleDepsOf } from "./working-order-context.js";
import { refusePendingPartPayment, refuseRefundInProgress } from "./working-order-edit-state.js";
import { checkZones } from "./zone-access.js";
import "./errors.js";

/**
 * The till's × on what was taken off a reopened bill's receipt: puts it back exactly as it was,
 * whoever approved taking it off. It makes no ticket for what is put back; at a table that pays
 * before sending, a bill it leaves owing nothing sends its waiting dishes, as after any discount.
 * A discount, or a dish's own coming back with it, that passes a limit beside one given or put back
 * since needs an approver, as giving it would (`adjustment.approval_required`, naming what passes).
 * One sent again under its submission id is answered as it was the first time. One read from an
 * older bill, or that can no longer be put back, is `working_order.out_of_date`.
 */
export function mountPutBackApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
  pinThrottle: PinThrottle,
): void {
  app.post("/api/working-orders/:id/take-offs/:recordId/put-back", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const orderId = requireTabParam(c.req.param("id")).toLowerCase();
      const recordId = requireBodyUuid(c.req.param("recordId"), "recordId").toLowerCase();
      const body = asObject(await readRawJsonBody<unknown>(c));
      const expectedRevision = requireRevision(body.expectedRevision, "expectedRevision");
      const expectedEdit =
        body.expectedEdit == null ? null : parseBillEditExpected(body.expectedEdit);
      const submissionId = submissionIdOf(body);
      const parsedApprover = parseDrawerOverride(
        body.approver as { personId?: unknown; pin?: unknown } | undefined,
      );
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const saleCfg = sendingCfg(requestCfg(deps.cfg, session), c, session.device);
      const fiscal = saleDepsOf(deps, log);
      const answer = await withPinCheckAhead(deps.db, parsedApprover, attempts, (checked) =>
        withIssuanceTransaction(
          deps.db,
          async (tx) => {
            await requireEconomicWrite(tx, deps.cfg, deps.admission);
            await checkZones(tx, session, [{ orderId }]);
            const approver = withCheckUnder(parsedApprover, checked, attempts);
            return runServiceCommand(
              tx,
              { kind: "bill", workingOrderId: orderId },
              submissionId,
              "take_off.put_back",
              {
                orderId,
                recordId,
                expectedEdit,
                operatorId: personId,
                approverId: approver?.personId,
              },
              async () => {
                await putBack(tx, deps, saleCfg, {
                  orderId,
                  recordId,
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

async function putBack(
  tx: Transaction,
  deps: Pick<TillApiDeps, "attendance" | "clock">,
  cfg: TradingContext,
  ask: {
    orderId: string;
    recordId: string;
    personId: string;
    expectedRevision: number;
    expectedEdit: BillEditExpected | null;
    approver: AdjustmentArgs["approver"];
  },
): Promise<void> {
  const { orderId, recordId, personId, expectedRevision, expectedEdit } = ask;
  const revision = await heldDiscountBillRevision(tx, orderId);
  await refuseRefundInProgress(tx, [orderId]);
  await refusePendingPartPayment(tx, [orderId], "any");
  const outOfDate = () =>
    new AppError("working_order.out_of_date", { workingOrderId: orderId, revision });
  if (revision !== expectedRevision) throw outOfDate();
  const found = (await readTakeOffs(tx, orderId)).find(({ shown }) => shown.recordId === recordId);
  if (found === undefined) throw invalid("recordId");
  if (!found.shown.canPutBack) throw outOfDate();
  await requireOrderBillEditor(tx, orderId, { operatorId: personId, expectedEdit });

  const before = await totalBeforeEdit(tx, cfg, orderId);
  const at = deps.attendance === undefined ? undefined : deps.clock.now().instant;
  if (found.before.kind === "discount")
    await putDiscountBack(tx, orderId, { ...found, before: found.before }, { ...ask, at });
  else {
    await restoreTakenOff(tx, orderId, found.before.change);
    // A set menu's discount stays on the bill, taking nothing, while a dish of the menu is off.
    const own = found.before.change.discounts.filter(({ was }) => was !== null);
    const approved =
      own.length === 0
        ? null
        : await approvedBeside(
            tx,
            orderId,
            await readHeldBillDiscounts(tx, orderId),
            own,
            found,
            ask,
          );
    await recordDiscountTakenOff(tx, orderId, found.record, personId, approved);
  }
  await markPutBack(tx, recordId);
  // Exactly back, a dish can now make a set menu with one added since.
  if ((await readTakeOffs(tx, orderId)).length === 0) await regroupBills(tx, [orderId]);
  await refuseOrderOverSimplifiedLimit(tx, cfg, orderId, before);
  await raiseRevisions(tx, orderId);
  if (deps.attendance !== undefined)
    await captureOrderEdit(
      tx,
      { recorder: deps.attendance, clock: deps.clock },
      orderId,
      personId,
      await readOrderRevision(tx, orderId),
      "adjustment",
      at!.toISOString(),
    );
}
