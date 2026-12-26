import { canCancelSentDish } from "./line-cancel-context.js";
import { withSentOrderOpen } from "./sent-order-open.js";
import { withIssuanceTransaction } from "@waitron/core";
import { requireEconomicWrite } from "./trading-admission.js";
import { parseBillEditExpected } from "./bill-editing.js";
import type { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import {
  ADJUSTMENT_ACTIONS,
  COMP_ACTIONS,
  listAdjustmentReasons,
  NOT_SERVED_REASON,
} from "@waitron/adjustments";
import { workingOrders, workingOrderLines, withTransaction, type Database } from "@waitron/db";
import { listActivePersonsWithPermission, persons, type PinThrottle } from "@waitron/identity";
import { requireNullableBodyUuid, requireBodyUuid, readRawJsonBody } from "@waitron/server-kit";
import { AppError, decimal } from "@waitron/shared";
import {
  applyAdjustment,
  planAdjustment,
  previewAdjustment,
  reasonNameIn,
  type AdjustmentAsk,
} from "./adjustments-apply.js";
import { invalid } from "./bill-allocation.js";
import { afterStaffChange } from "./after-staff-change.js";
import { madeHereSinkFor, replayPrepayMadeHere, sendingCfg } from "./made-here.js";
import { asObject, optionalMoney, submissionIdOf } from "./bill-payments-api.js";
import type { Logger } from "./logger.js";
import { withCheckUnder, withPinCheckAhead } from "./pin-check-ahead.js";
import { partyRevisionOfOrder } from "./parties.js";
import {
  overridePinAttempts,
  parseDrawerOverride,
  requireRevision,
  requireTabParam,
} from "./till-request-fields.js";
import { runBodyIds, type Run } from "./till-api-errors.js";
import { type TillApiDeps } from "./till-api-deps.js";
import { requestCfg } from "./request-config.js";
import { discardDraft } from "./order-drafts.js";
import { requestLocale } from "./login-locale.js";
import { requireSession } from "./till-session.js";
import { withTransactionUndone } from "./undone-write.js";
import { checkZones } from "./zone-access.js";
import { saleDepsOf } from "./working-order-context.js";
import "./errors.js";

const NOTE_LIMIT = 500;

/** A non-UUID names no open bill, so it gets `tab.not_open`. */
function requireBill(id: string): string {
  return requireTabParam(id).toLowerCase();
}

/** The body an apply and a preview share, screened field by field as `management.request_invalid`. */
function parseAsk(
  orderId: string,
  operatorId: string,
  body: Record<string, unknown>,
): AdjustmentAsk {
  const { action, quantity, percentBp, note } = body;
  const expectedRevision = requireRevision(body.expectedRevision, "expectedRevision");
  if (typeof action !== "string" || !(ADJUSTMENT_ACTIONS as readonly string[]).includes(action)) {
    throw invalid("action");
  }
  if (body.lineId === undefined) throw invalid("lineId");
  const lineId = requireNullableBodyUuid(body.lineId, "lineId");
  const lineIds = lineIdsOf(body.lineIds, lineId);
  if (quantity !== undefined && typeof quantity !== "string") throw invalid("quantity");
  if (percentBp !== undefined && typeof percentBp !== "number") throw invalid("percentBp");
  const amount = optionalMoney(body.amount, "amount");
  const replaces =
    body.replacesDiscountId === undefined
      ? undefined
      : requireBodyUuid(body.replacesDiscountId, "replacesDiscountId").toLowerCase();
  if (replaces !== undefined && action === "cancel") throw invalid("replacesDiscountId");
  if (
    note !== undefined &&
    note !== null &&
    (typeof note !== "string" || note.length > NOTE_LIMIT)
  ) {
    throw invalid("note");
  }
  return {
    orderId,
    expectedEdit: body.expectedEdit as AdjustmentAsk["expectedEdit"],
    expectedRevision,
    lineId: lineId === null ? null : lineId.toLowerCase(),
    ...(lineIds === undefined ? {} : { lineIds }),
    reasonId: requireBodyUuid(body.reasonId, "reasonId").toLowerCase(),
    action: action as AdjustmentAsk["action"],
    ...(quantity === undefined ? {} : { quantity }),
    ...(percentBp === undefined ? {} : { percentBp }),
    ...(amount === undefined ? {} : { amount: decimal(amount) }),
    note: typeof note === "string" ? note : null,
    operatorId,
    ...(replaces === undefined ? {} : { replacesDiscountId: replaces }),
  };
}

function lineIdsOf(value: unknown, lineId: string | null): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || lineId === null) throw invalid("lineIds");
  const ids = value.map((id) => requireBodyUuid(id, "lineIds").toLowerCase());
  if (ids.length < 2 || new Set(ids).size !== ids.length || !ids.includes(lineId.toLowerCase())) {
    throw invalid("lineIds");
  }
  return ids;
}

function requireApproverPermission(
  value: string | undefined,
):
  | "adjustment.approve"
  | "payment.take"
  | "sale.refund"
  | "sale.rectify"
  | "sale.void"
  | "node.manage"
  | "order.custom_item" {
  if (
    value !== "adjustment.approve" &&
    value !== "payment.take" &&
    value !== "sale.refund" &&
    value !== "sale.rectify" &&
    value !== "sale.void" &&
    value !== "node.manage" &&
    value !== "order.custom_item"
  )
    throw invalid("permission");
  return value;
}

export async function approverToCheck(
  db: Database,
  ask: AdjustmentAsk,
  approver: { personId: string; pin: string } | undefined,
  fallbackLocale: string,
): Promise<{ personId: string; pin: string } | undefined> {
  if (approver === undefined) return undefined;
  let plan;
  try {
    // Outside a transaction it may write nothing, even to undo it. A different answer here only
    // moves where the PIN's key is derived: the transaction plans again and decides.
    plan = await planAdjustment(db, null, ask, fallbackLocale);
  } catch (error) {
    // A sent dish can only be planned once the transaction reopens its bill.
    if (ask.action === "cancel" && error instanceof AppError && error.code === "tab.not_open") {
      const [bill] = await db.select().from(workingOrders).where(eq(workingOrders.id, ask.orderId));
      if (bill && (await canCancelSentDish(db, bill))) return approver;
    }
    return undefined;
  }
  return plan.approval === null && !plan.floorUntried ? undefined : approver;
}

/**
 * The till's adjustment routes (service design §7), behind the till session: apply a
 * cancel, comp or discount to an open bill, a table's or a counter order, preview what it would
 * do, and the reasons and approvers the till offers.
 */
export function mountAdjustmentsApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
  pinThrottle: PinThrottle,
): void {
  const runAsk = runBodyIds("tab.line_not_found");
  const fiscal = saleDepsOf(deps, log);

  app.post("/api/parties/:id/drafts/:did/discard", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const cfg = requestCfg(deps.cfg, session);
      const partyId = requireBodyUuid(c.req.param("id"), "partyId").toLowerCase();
      const draftId = requireBodyUuid(c.req.param("did"), "draftId").toLowerCase();
      const body = asObject(await readRawJsonBody<unknown>(c));
      const expectedEdit = parseBillEditExpected(body.expectedEdit);
      const revision = requireRevision(body.revision);
      const expectedRevision = requireRevision(body.expectedRevision, "expectedRevision");
      const submissionId = submissionIdOf(body);
      const answer = await withIssuanceTransaction(
        deps.db,
        async (tx) => {
          await requireEconomicWrite(tx, deps.cfg, deps.admission);
          await checkZones(tx, session, [{ partyId }]);
          return discardDraft(
            tx,
            cfg,
            partyId,
            draftId,
            session.personId,
            { admission: deps.admission, submissionId, revision, expectedRevision, expectedEdit },
            deps.attendance === undefined
              ? undefined
              : { recorder: deps.attendance, clock: deps.clock },
            (billId) =>
              afterStaffChange(
                tx,
                fiscal,
                sendingCfg(cfg, c, session.device),
                billId,
                session.personId,
              ),
          );
        },
        log,
      );
      return c.json(answer);
    }),
  );

  app.post("/api/working-orders/:id/adjustments", (c) =>
    runAsk(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const id = requireBill(c.req.param("id"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const ask = parseAsk(id, personId, body);
      if (ask.action === "cancel" && (ask.lineId === null || ask.lineIds !== undefined))
        throw invalid("action");
      const submissionId = submissionIdOf(body);
      const parsedApprover = parseDrawerOverride(
        body.approver as { personId?: unknown; pin?: unknown } | undefined,
      );
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const toCheck = await approverToCheck(deps.db, ask, parsedApprover, requestLocale(c, deps));
      const answer = await withPinCheckAhead(deps.db, toCheck, attempts, (checked) => {
        const approver = withCheckUnder(parsedApprover, checked, attempts);
        const saleCfg = sendingCfg(cfg, c, session.device);
        return withIssuanceTransaction(
          deps.db,
          async (tx) => {
            await requireEconomicWrite(tx, deps.cfg, deps.admission);
            await checkZones(tx, session, [{ orderId: id }]);
            if (ask.action === "cancel") {
              const [line] = await tx
                .select({ parentLineId: workingOrderLines.parentLineId })
                .from(workingOrderLines)
                .where(
                  and(
                    eq(workingOrderLines.workingOrderId, id),
                    eq(workingOrderLines.id, ask.lineId!),
                  ),
                );
              if (line?.parentLineId == null) throw invalid("action");
            }
            const applied = await applyAdjustment(
              tx,
              // A repeated request answers again what this device was told to make.
              { ...cfg, madeHereSink: saleCfg.madeHereSink },
              {
                ...ask,
                admission: deps.admission,
                submissionId,
                ...(approver === undefined ? {} : { approver }),
              },
              requestLocale(c, deps),
              deps.attendance === undefined
                ? undefined
                : { recorder: deps.attendance, clock: deps.clock },
              () =>
                afterStaffChange(tx, fiscal, saleCfg, id, personId, {
                  closeZero: COMP_ACTIONS.some((action) => action === ask.action),
                }),
            );
            await replayPrepayMadeHere(tx, { madeHereSink: madeHereSinkFor(c) }, id);
            return {
              ...applied,
              party: await partyRevisionOfOrder(tx, id),
            };
          },
          log,
        );
      });
      return c.json(answer);
    }),
  );

  app.post("/api/working-orders/:id/adjustments/preview", (c) =>
    runAsk(c, log, async () => {
      const session = await requireSession(deps, c);
      const { personId } = session;
      const id = requireBill(c.req.param("id"));
      const ask = parseAsk(id, personId, asObject(await readRawJsonBody<unknown>(c)));
      const preview = await withTransactionUndone(deps.db, async (tx) => {
        await checkZones(tx, session, [{ orderId: id }]);
        const preview = () => previewAdjustment(tx, deps.cfg, ask, requestLocale(c, deps));
        if (ask.action === "cancel") {
          const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, id));
          if (bill && (await canCancelSentDish(tx, bill)))
            return withSentOrderOpen(tx, id, preview, true);
        }
        return preview();
      });
      return c.json(preview);
    }),
  );

  // Every reason, named in the operator's language, else the browser's, else the venue's.
  app.get("/api/adjustment-reasons", (c) =>
    run(c, log, async () => {
      const { personId } = await requireSession(deps, c);
      const reasons = await withTransaction(deps.db, async (tx) => {
        const [person] = await tx
          .select({ locale: persons.locale })
          .from(persons)
          .where(eq(persons.id, personId));
        const listed = await listAdjustmentReasons(tx);
        const start = listed.find(
          (reason) =>
            reason.kind === "void" &&
            reason.actions.includes("cancel") &&
            (reason.names.en ?? reason.name) === NOT_SERVED_REASON,
        );
        return listed.map((reason) => ({
          id: reason.id,
          name: reasonNameIn(reason, person?.locale ?? null, requestLocale(c, deps)),
          kind: reason.kind,
          actions: reason.actions,
          noteRequired: reason.noteRequired,
          maxPercentBp: reason.maxPercentBp,
          maxAmount: reason.maxAmount,
          startsFinishTable: reason === start,
        }));
      });
      c.header("Vary", "Accept-Language");
      return c.json(reasons);
    }),
  );

  // Session-gated only, like the drawer's authorizers: any operator may see who could approve.
  app.get("/api/adjustment-approvers", (c) =>
    run(c, log, async () => {
      await requireSession(deps, c);
      const asked = c.req.queries("permission") ?? [undefined];
      const permissions = [...new Set(asked.map(requireApproverPermission))];
      const approvers = await withTransaction(deps.db, async (tx) => {
        const [first, ...rest] = permissions;
        let held = await listActivePersonsWithPermission(tx, first!);
        for (const permission of rest) {
          const holders = new Set(
            (await listActivePersonsWithPermission(tx, permission)).map((p) => p.personId),
          );
          held = held.filter((person) => holders.has(person.personId));
        }
        return held;
      });
      return c.json(approvers);
    }),
  );
}
