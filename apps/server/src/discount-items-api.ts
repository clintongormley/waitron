import { withIssuanceTransaction } from "@waitron/core";
import { withTransaction } from "@waitron/db";
import type { PinThrottle } from "@waitron/identity";
import { readRawJsonBody, requireBodyUuid } from "@waitron/server-kit";
import type { Hono } from "hono";
import type { AdjustmentAsk } from "./adjustments-apply.js";
import { refuseInvalidTerms } from "./adjustments-terms.js";
import { invalid } from "./bill-allocation.js";
import { parseBillEditExpected } from "./bill-editing.js";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { asObject, submissionIdOf } from "./bill-payments-api.js";
import {
  discountItems,
  previewDiscountItems,
  type DiscountItemsAsk,
  type DiscountItemsTerms,
} from "./discount-items.js";
import { admittedSession } from "./line-cancel-api.js";
import {
  MAX_DISHES,
  parseApprover,
  parseDishList,
  parseNote,
  parseReasonId,
} from "./line-cancel-input.js";
import type { Logger } from "./logger.js";
import { requestLocale } from "./login-locale.js";
import { replayPrepayMadeHere, sendingCfg } from "./made-here.js";
import { overrideToCheck, withCheckUnder, withPinCheckAhead } from "./pin-check-ahead.js";
import { requestCfg } from "./request-config.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { Run } from "./till-api-errors.js";
import { overridePinAttempts, requireRevision } from "./till-request-fields.js";
import { requireSession } from "./till-session.js";
import { checkZones } from "./zone-access.js";
import "./errors.js";

/** The request's terms, with what `own` reads from it between its note and its bill. */
function parseTerms<Own extends object>(
  body: Record<string, unknown>,
  own: () => Own,
): DiscountItemsTerms & Own {
  const { action, percentBp } = body;
  if (action !== "comp" && action !== "discount_percent") throw invalid("action");
  if (percentBp !== undefined && typeof percentBp !== "number") throw invalid("percentBp");
  refuseInvalidTerms({ action, percentBp } as AdjustmentAsk);
  const reasonId = parseReasonId(body);
  if (reasonId === undefined) throw invalid("reasonId");
  const note = parseNote(body);
  return {
    ...own(),
    expectedEdit: parseBillEditExpected(body.expectedEdit),
    expectedPartyRevision: requireRevision(body.expectedPartyRevision, "expectedPartyRevision"),
    expectedBillRevision: requireRevision(body.expectedBillRevision, "expectedBillRevision"),
    reasonId,
    action,
    ...(percentBp === undefined ? {} : { percentBp }),
    ...(note === undefined ? {} : { note }),
    dishes: parseDishList(body.dishes, MAX_DISHES, () => ({})),
  };
}

function parseAsk(body: Record<string, unknown>): DiscountItemsAsk {
  return parseTerms(body, () => {
    const approver = parseApprover(body);
    return {
      ...(approver === undefined ? {} : { approver }),
      submissionId: submissionIdOf(body),
    };
  });
}

/** Gives several dishes of one unpaid table bill the same Free or percentage discount in one
 * request, all or none. */
export function mountDiscountItemsApi(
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
  app.post("/api/parties/:id/discount-items", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const partyId = requireBodyUuid(c.req.param("id"), "partyId").toLowerCase();
      const ask = parseAsk(asObject(await readRawJsonBody<unknown>(c)));
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const fallbackLocale = requestLocale(c, deps);
      // The till sends a PIN only once the preview asked for one, so it is worked out ahead
      // whenever the operator cannot approve discounts themselves.
      const toCheck = await overrideToCheck(
        deps.db,
        { sessionId: session.sessionId, permission: "adjustment.approve" },
        ask.approver,
      );
      const answer = await withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
        withIssuanceTransaction(
          deps.db,
          async (tx) => {
            const current = await admittedSession(tx, session);
            const cfg = sendingCfg(requestCfg(deps.cfg, current), c, current.device);
            await checkZones(tx, current, [{ partyId }]);
            return discountItems(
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
              {
                fallbackLocale,
                complete: async (billId) => {
                  const invoice = await issueIfFullyPaid(
                    tx,
                    fiscal,
                    cfg,
                    billId,
                    session.personId,
                    { closeZero: true },
                  );
                  await replayPrepayMadeHere(tx, cfg, billId);
                  return invoice;
                },
              },
            );
          },
          log,
        ),
      );
      return c.json(answer);
    }),
  );

  // No profile action, as the one-dish preview: it writes nothing that survives.
  app.post("/api/parties/:id/discount-items/preview", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      const partyId = requireBodyUuid(c.req.param("id"), "partyId").toLowerCase();
      const ask = parseTerms(asObject(await readRawJsonBody<unknown>(c)), () => ({}));
      const preview = await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [{ partyId }]);
        return previewDiscountItems(
          tx,
          deps.cfg,
          partyId,
          ask,
          session.personId,
          requestLocale(c, deps),
        );
      });
      return c.json(preview);
    }),
  );
}
