import type { Hono } from "hono";
import { and, eq, sql } from "drizzle-orm";
import { recordDiscountTakenOff } from "@waitron/adjustments";
import { withIssuanceTransaction } from "@waitron/core";
import { adjustments, workingOrders, type Transaction } from "@waitron/db";
import { readRawJsonBody, requireBodyUuid } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { afterStaffChange } from "./after-staff-change.js";
import { invalid } from "./bill-allocation.js";
import { heldDiscountBillRevision } from "./bill-discounts-give.js";
import { parseBillEditExpected, requireOrderBillEditor } from "./bill-editing.js";
import { asObject, submissionIdOf } from "./bill-payments-api.js";
import type { Logger } from "./logger.js";
import { sendingCfg } from "./made-here.js";
import type { BillEditExpected } from "./order-drafts.js";
import {
  bumpPartyRevision,
  partyOfOrder,
  partyRevisionOfOrder,
  runServiceCommand,
} from "./parties.js";
import { markPutBack, readTakeOffs, restoreTakenOff } from "./reopening-take-offs.js";
import { requestCfg } from "./request-config.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { Run } from "./till-api-errors.js";
import { requireRevision, requireTabParam } from "./till-request-fields.js";
import { requireSession } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { captureOrderEdit, readOrderRevision, saleDepsOf } from "./working-order-context.js";
import { refusePendingPartPayment, refuseRefundInProgress } from "./working-order-edit-state.js";
import { checkZones } from "./zone-access.js";
import "./errors.js";

/**
 * The till's × on what was taken off a reopened bill's receipt: puts it back exactly as it was,
 * whoever approved taking it off, and tells the kitchen nothing. One sent again under its
 * submission id is answered as it was the first time. One read from an older bill, or that can no
 * longer be put back, is `working_order.out_of_date`.
 */
export function mountPutBackApi(app: Hono, deps: TillApiDeps, log: Logger, run: Run): void {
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
      const saleCfg = sendingCfg(requestCfg(deps.cfg, session), c, session.device);
      const fiscal = saleDepsOf(deps, log);
      const answer = await withIssuanceTransaction(
        deps.db,
        async (tx) => {
          await requireEconomicWrite(tx, deps.cfg, deps.admission);
          await checkZones(tx, session, [{ orderId }]);
          return runServiceCommand(
            tx,
            { kind: "bill", workingOrderId: orderId },
            submissionId,
            "take_off.put_back",
            { orderId, recordId, expectedEdit, operatorId: personId },
            async () => {
              await putBack(tx, deps, {
                orderId,
                recordId,
                personId,
                expectedRevision,
                expectedEdit,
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
      );
      return c.json(answer);
    }),
  );
}

async function putBack(
  tx: Transaction,
  deps: Pick<TillApiDeps, "attendance" | "clock">,
  ask: {
    orderId: string;
    recordId: string;
    personId: string;
    expectedRevision: number;
    expectedEdit: BillEditExpected | null;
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

  await restoreTakenOff(tx, orderId, found.change);
  await markPutBack(tx, recordId);
  const [cancel] = await tx
    .select({
      reasonId: adjustments.reasonId,
      reasonName: adjustments.reasonName,
      policySnapshot: adjustments.policySnapshot,
    })
    .from(adjustments)
    .where(eq(adjustments.id, recordId));
  const { reasonId, reasonName, policySnapshot } = cancel!;
  await recordDiscountTakenOff(
    tx,
    orderId,
    {
      reasonId: reasonId!,
      reasonName: reasonName!,
      policySnapshot: policySnapshot!,
      reappliesAdjustmentId: recordId,
    },
    personId,
    null,
  );
  await tx
    .update(workingOrders)
    .set({ revision: sql`${workingOrders.revision} + 1` })
    .where(and(eq(workingOrders.id, orderId), eq(workingOrders.status, "open")));
  const partyId = await partyOfOrder(tx, orderId);
  if (partyId !== null) await bumpPartyRevision(tx, partyId);
  if (deps.attendance !== undefined)
    await captureOrderEdit(
      tx,
      { recorder: deps.attendance, clock: deps.clock },
      orderId,
      personId,
      await readOrderRevision(tx, orderId),
      "adjustment",
      deps.clock.now().instant.toISOString(),
    );
}
