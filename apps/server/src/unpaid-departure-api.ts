import { withIssuanceTransaction } from "@waitron/core";
import type { Hono } from "hono";
import { withTransaction } from "@waitron/db";
import { listActivePersonsWithPermission, type PinThrottle } from "@waitron/identity";
import { requireBodyUuid, readRawJsonBody } from "@waitron/server-kit";
import { asObject } from "./bill-payments-api.js";
import type { Logger } from "./logger.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import {
  overridePinAttempts,
  parseOverrideField,
  parseReason,
  requirePartyParam,
  requireRevision,
} from "./till-request-fields.js";
import { type Run } from "./till-api-errors.js";
import { type TillApiDeps } from "./till-api-deps.js";
import { requestCfg } from "./request-config.js";
import { requireSession } from "./till-session.js";
import { recordUnpaidDeparture, type UnpaidDepartureRequest } from "./unpaid-departure.js";
import { parseShownInvoice } from "./merge-invoice.js";
import "./errors.js";
import { checkZones } from "./zone-access.js";
import type { BillEditExpected } from "./order-drafts.js";

/** The body, refused field by field as `management.request_invalid`, as a bill refund's is. */
function parseDeparture(body: Record<string, unknown>): UnpaidDepartureRequest {
  const expectedPartyRevision = requireRevision(
    body.expectedPartyRevision,
    "expectedPartyRevision",
  );
  const reason = parseReason(body.reason);
  const override = parseOverrideField(body.override);
  const shownInvoice = parseShownInvoice(body.shownInvoice);
  return {
    billId: requireBodyUuid(body.billId, "billId").toLowerCase(),
    expectedPartyRevision,
    expectedEdits: body.expectedEdits as BillEditExpected[],
    reason,
    ...(override === undefined ? {} : { override }),
    ...(shownInvoice === undefined ? {} : { shownInvoice }),
  };
}

/**
 * Record unpaid departure (spec §8), behind the till session: the departure itself, who may
 * authorise one, and the departures still owed. The invoices a departure issues are filed under the
 * requesting device, as a bill payment's are.
 */
export function mountUnpaidDepartureApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
  pinThrottle: PinThrottle,
): void {
  app.post("/api/parties/:id/unpaid-departure", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const { personId, sessionId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const partyId = requirePartyParam(c.req.param("id")).toLowerCase();
      const request = parseDeparture(asObject(await readRawJsonBody<unknown>(c)));
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const toCheck = await overrideToCheck(
        deps.db,
        { sessionId, permission: "sale.void" },
        request.override,
      );
      const result = await withPinCheckAhead(deps.db, toCheck, attempts, (checked) => {
        const checkedRequest = { ...request, override: withCheck(request.override, checked) };
        return withIssuanceTransaction(
          deps.db,
          async (tx) => {
            await checkZones(tx, session, [{ partyId }]);
            return recordUnpaidDeparture(tx, { ...deps, log }, cfg, partyId, checkedRequest, {
              personId,
              sessionId,
              attempts,
            });
          },
          log,
        );
      });
      return c.json(result);
    }),
  );

  // Like the refund's list: any operator may see who could approve their departure.
  app.get("/api/unpaid-departure-authorizers", (c) =>
    run(c, log, async () => {
      await requireSession(deps, c);
      return c.json(
        await withTransaction(deps.db, (tx) => listActivePersonsWithPermission(tx, "sale.void")),
      );
    }),
  );
}
