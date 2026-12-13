import type { Hono } from "hono";
import { withIssuanceTransaction } from "@waitron/core";
import type { Override, PinThrottle } from "@waitron/identity";
import { readRawJsonBody } from "@waitron/server-kit";
import { invalid } from "./bill-allocation.js";
import { parseBillEditExpecteds } from "./bill-editing.js";
import { asObject, submissionIdOf } from "./bill-payments-api.js";
import {
  closeWithoutPaying,
  prepareCloseWithoutPaying,
  type CloseWithoutPayingRequest,
} from "./close-without-paying.js";
import type { Logger } from "./logger.js";
import { requestLocale } from "./login-locale.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import { requestCfg } from "./request-config.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { Run } from "./till-api-errors.js";
import {
  overridePinAttempts,
  parseOverrideField,
  requireRevision,
  requireTabParam,
} from "./till-request-fields.js";
import { requireSession } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { withTransactionUndone } from "./undone-write.js";
import { checkZones } from "./zone-access.js";

function parseClose(body: Record<string, unknown>): CloseWithoutPayingRequest {
  if (body.ending !== "unpaid" && body.ending !== "cancel") throw invalid("ending");
  if (typeof body.shown !== "string") throw invalid("shown");
  return {
    submissionId: submissionIdOf(body),
    ending: body.ending,
    shown: body.shown,
    ...revisionOf(body),
    expectedEdits: parseBillEditExpecteds(body.expectedEdits),
    override: parseOverrideField(body.override),
  };
}

/** Exactly one of the party's revision, for a bill at a table, and the bill's own, for one with
 * none. */
function revisionOf(
  body: Record<string, unknown>,
): { expectedPartyRevision: number } | { expectedRevision: number } {
  if ((body.expectedPartyRevision === undefined) === (body.expectedRevision === undefined))
    throw invalid("expectedRevision");
  return body.expectedRevision === undefined
    ? {
        expectedPartyRevision: requireRevision(body.expectedPartyRevision, "expectedPartyRevision"),
      }
    : { expectedRevision: requireRevision(body.expectedRevision, "expectedRevision") };
}

export function mountCloseWithoutPayingApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
  pinThrottle: PinThrottle,
): void {
  app.get("/api/bills/:id/close-without-paying", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders", passive: true });
      const cfg = requestCfg(deps.cfg, session);
      const billId = requireTabParam(c.req.param("id")).toLowerCase();
      const { view } = await withTransactionUndone(deps.db, async (tx) => {
        await checkZones(tx, session, [{ orderId: billId }]);
        await requireEconomicWrite(tx, cfg, deps.admission);
        return prepareCloseWithoutPaying(tx, deps, cfg, billId, session.personId);
      });
      return c.json(view);
    }),
  );

  app.post("/api/bills/:id/close-without-paying", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId, sessionId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const billId = requireTabParam(c.req.param("id")).toLowerCase();
      const request = parseClose(asObject(await readRawJsonBody<unknown>(c)));
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      let toCheck: Override | undefined;
      for (const permission of ["sale.void", "sale.rectify"] as const)
        toCheck ??= await overrideToCheck(deps.db, { sessionId, permission }, request.override);
      const result = await withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
        withIssuanceTransaction(
          deps.db,
          async (tx) => {
            await checkZones(tx, session, [{ orderId: billId }]);
            return closeWithoutPaying(
              tx,
              { ...deps, log },
              cfg,
              billId,
              { ...request, override: withCheck(request.override, checked) },
              { personId, sessionId, attempts },
              requestLocale(c, deps),
            );
          },
          log,
        ),
      );
      return c.json(result);
    }),
  );
}
