import { withIssuanceTransaction } from "@waitron/core";
import type { Database } from "@waitron/db";
import type { PinThrottle } from "@waitron/identity";
import { readRawJsonBody, requireBodyUuid } from "@waitron/server-kit";
import type { Hono } from "hono";
import { approverToCheck } from "./adjustments-api.js";
import { invalid } from "./bill-allocation.js";
import { parseBillEditExpected } from "./bill-editing.js";
import { asObject, submissionIdOf } from "./bill-payments-api.js";
import {
  cancellableQuantity,
  cancelItems,
  cancelsStarted,
  type CancelDish,
  type CancelItemsAsk,
} from "./cancel-items.js";
import { admittedSession, cancelCompletingBill } from "./line-cancel-api.js";
import {
  parseApprover,
  parseCancellationContext,
  parseFlag,
  parseLineIds,
  parseNote,
  parseOutcome,
  parseReasonId,
} from "./line-cancel-input.js";
import type { Logger } from "./logger.js";
import { requestLocale } from "./login-locale.js";
import { madeHereSinkFor, sendingCfg } from "./made-here.js";
import { withCheckUnder, withPinCheckAhead } from "./pin-check-ahead.js";
import { requestCfg } from "./request-config.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { Run } from "./till-api-errors.js";
import { overridePinAttempts, requireRevision } from "./till-request-fields.js";
import { requireSession } from "./till-session.js";
import { checkZones } from "./zone-access.js";
import "./errors.js";

const MAX_DISHES = 100;

function parseDishes(raw: unknown): CancelDish[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_DISHES) throw invalid("dishes");
  const dishes = raw.map((item: unknown) => {
    const dish = asObject(item);
    const lineIds = parseLineIds(dish);
    return {
      lineId: requireBodyUuid(dish.lineId, "lineId").toLowerCase(),
      ...(lineIds === undefined ? {} : { lineIds }),
      expectedContext: parseCancellationContext(dish.expectedContext),
    };
  });
  const named = dishes.flatMap(({ lineId, lineIds }) => [
    ...(lineIds?.includes(lineId) === true ? [] : [lineId]),
    ...(lineIds ?? []),
  ]);
  if (new Set(named).size !== named.length) throw invalid("dishes");
  return dishes;
}

function parseAsk(body: Record<string, unknown>): CancelItemsAsk {
  const ask = {
    submissionId: submissionIdOf(body),
    expectedEdit: parseBillEditExpected(body.expectedEdit),
    expectedPartyRevision: requireRevision(body.expectedPartyRevision, "expectedPartyRevision"),
    expectedBillRevision: requireRevision(body.expectedBillRevision, "expectedBillRevision"),
    outcome: parseOutcome(body),
    preparationStarted: parseFlag(body, "preparationStarted"),
    reasonId: parseReasonId(body),
    note: parseNote(body),
    approver: parseApprover(body),
    dishes: parseDishes(body.dishes),
  };
  if (
    ask.outcome === "remove_charge" &&
    ask.reasonId === undefined &&
    (ask.preparationStarted === true ||
      ask.dishes.some(({ expectedContext }) => expectedContext.stage === "started"))
  )
    throw invalid("reasonId");
  return ask;
}

/** The approver whose PIN is worked out before the write lock: when any dish needs one. */
async function approverAhead(
  db: Database,
  ask: CancelItemsAsk,
  operatorId: string,
  fallbackLocale: string,
) {
  if (ask.outcome !== "remove_charge" || ask.approver === undefined) return undefined;
  for (const dish of ask.dishes) {
    if (!cancelsStarted(dish.expectedContext, ask.preparationStarted)) continue;
    const approver = await approverToCheck(
      db,
      {
        orderId: ask.expectedEdit.billId,
        expectedEdit: ask.expectedEdit,
        expectedRevision: ask.expectedBillRevision,
        lineId: dish.lineId,
        ...(dish.lineIds === undefined ? {} : { lineIds: dish.lineIds }),
        reasonId: ask.reasonId!,
        action: "cancel",
        quantity: cancellableQuantity(dish, dish.expectedContext),
        note: ask.note ?? null,
        operatorId,
      },
      ask.approver,
      fallbackLocale,
    );
    if (approver !== undefined) return approver;
  }
  return undefined;
}

/** Cancels several dishes of one unpaid table bill in one request, all or none. */
export function mountCancelItemsApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
  pinThrottle: PinThrottle,
): void {
  const fiscal = {
    db: deps.db,
    backend: deps.backend,
    admission: deps.admission,
    clock: deps.clock,
    log,
  };
  app.post("/api/parties/:id/cancel-items", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const partyId = requireBodyUuid(c.req.param("id"), "partyId").toLowerCase();
      const body = asObject(await readRawJsonBody<unknown>(c));
      const ask = parseAsk(body);
      const closeConfirmed = parseFlag(body, "closeConfirmed") === true;
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const fallbackLocale = requestLocale(c, deps);
      const toCheck = await approverAhead(deps.db, ask, session.personId, fallbackLocale);
      const answer = await withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
        withIssuanceTransaction(
          deps.db,
          async (tx) => {
            const current = await admittedSession(tx, session);
            const cfg = sendingCfg(requestCfg(deps.cfg, current), c, current.device);
            await checkZones(tx, current, [{ partyId }]);
            return cancelCompletingBill(
              tx,
              { fiscal, cfg, operatorId: session.personId, madeHereSink: madeHereSinkFor(c) },
              !closeConfirmed && ask.outcome === "remove_charge",
              (complete) =>
                cancelItems(
                  tx,
                  cfg,
                  partyId,
                  {
                    ...ask,
                    admission: deps.admission,
                    approver: withCheckUnder(ask.approver, checked, attempts),
                  },
                  session.personId,
                  deps.attendance === undefined
                    ? undefined
                    : { recorder: deps.attendance, clock: deps.clock },
                  { fallbackLocale, complete },
                ),
            );
          },
          log,
        ),
      );
      return c.json(answer);
    }),
  );
}
