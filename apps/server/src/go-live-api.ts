import "./errors.js";
import { requestFromBox } from "./request-from-box.js";
import type { Context, Hono } from "hono";
import type { Database } from "@waitron/db";
import {
  authorizeManager,
  requireFreshManagementSignIn,
  resolveManagementSession,
} from "@waitron/identity";
import { hasCode, isAppError, lettersFault } from "@waitron/shared";
import { createErrorBoundary, requireManagementSession } from "@waitron/server-kit";
import { parseEmailSettings } from "./email-settings-api.js";
import type { ServerGoLive } from "./go-live-boot.js";
import { checkedForLive, refuseChanged } from "./go-live-refusals.js";
import type { GoLiveRun } from "./go-live.js";
import type { Logger } from "./logger.js";
import { requireNodeOperationHttps } from "./node-operation-https.js";
import { outgoingOf } from "./restart-after-response.js";
import { readFirstFiscalBody } from "./setup-first-fiscal-api.js";
import { asObject, asString, invalidRequest } from "./setup-request-fields.js";

const GO_LIVE_PATH = "/api/box/go-live";

const run = createErrorBoundary(
  {
    "management_session.required": 401,
    "management_session.expired": 401,
    "management_session.proof_required": 403,
    "person.suspended": 403,
    "authorization.not_permitted": 403,
    "node.operation_page_required": 403,
    "go_live.refused": 409,
    "setup.clock_step_unsaved": 409,
    "box.shutdown_in_progress": 409,
  },
  "go_live.failed",
);

/** `shown` is the name and tax ID the page showed; practice's own are the ones used, with
 * its saved certificate, and its saved mail server where none is sent. A press without `letters` is
 * refused: they cannot be changed once live, so none is a choice that has to be said. */
async function parseDetails(
  raw: unknown,
  look: ServerGoLive["look"],
): Promise<Omit<GoLiveRun, "personId" | "sessionId">> {
  const { email, shown, letters } = asObject(raw, "body");
  const before = await look();
  const page = asObject(shown, "shown");
  const legalName = asString(page.legalName, "legalName");
  const taxId = asString(page.taxId, "taxId");
  refuseChanged(before, { ...before, venue: { ...before.venue, legalName, taxId } });
  checkedForLive(before);
  if (email !== undefined) parseEmailSettings(asObject(email, "email"));
  if (typeof letters !== "string" || (letters !== "" && lettersFault(letters) !== undefined))
    invalidRequest("letters");
  return { before, email, letters };
}

export function mountGoLiveApi(
  app: Hono,
  { db, goLive }: { db: Database; goLive: Omit<ServerGoLive, "close"> },
  log: Logger,
  fromBox: (c: Context) => boolean = requestFromBox,
): void {
  async function authorize(c: Context): Promise<string> {
    c.header("Cache-Control", "no-store");
    requireNodeOperationHttps(c);
    const managementSessionId = requireManagementSession(c);
    const permission = "node.manage";
    await authorizeManager(db, { managementSessionId, permission, touch: false });
    return managementSessionId;
  }

  /** During a run or on live, somebody who may not go live is told `known` and not refused. A stop
   * that is not Go live's own, and a backup file's name and size, are not theirs to see. */
  async function authorizeRead(c: Context) {
    try {
      return { managementSessionId: await authorize(c) };
    } catch (error) {
      const lacking = isAppError(error) && hasCode(error, "authorization.not_permitted");
      const known = lacking ? goLive.known() : undefined;
      if (!known) throw error;
      return { known };
    }
  }

  app.get(GO_LIVE_PATH, (c) =>
    run(c, log, async () => {
      const { known } = await authorizeRead(c);
      const view = goLive.view();
      goLive.asked(outgoingOf(c));
      if (!known) return c.json(view);
      const { status, step, shutdown } = view;
      const { phase, goLive: own } = shutdown;
      return c.json({
        ...{ status, step },
        shutdown: own ? { phase, goLive: own } : { phase: "idle" },
      });
    }),
  );
  app.get(`${GO_LIVE_PATH}/page`, (c) =>
    run(c, log, async () => {
      const { known, managementSessionId } = await authorizeRead(c);
      if (known) return c.json(known);
      // A HEAD request runs this handler too, and opens no page.
      if (c.req.method === "GET" && c.req.query("reread") === undefined) goLive.opened();
      const session = await resolveManagementSession(db, managementSessionId, { touch: false });
      return c.json(await goLive.page(session));
    }),
  );

  app.get(`${GO_LIVE_PATH}/same-tax-id`, (c) =>
    run(c, log, async () => {
      await authorize(c);
      const { venue } = await goLive.look();
      return c.json((await goLive.sameTaxId(venue.taxId)) ?? []);
    }),
  );

  const proven = async (c: Context) =>
    requireFreshManagementSignIn(db, await authorize(c), {
      allowRecoveryCode: false,
      loginCounts: false,
    });
  app.post(`${GO_LIVE_PATH}/clock/challenge`, (c) =>
    run(c, log, async () => {
      const { sessionRowId } = await proven(c);
      return c.json(goLive.clock().issue(sessionRowId));
    }),
  );
  app.post(`${GO_LIVE_PATH}/clock/set`, (c) =>
    run(c, log, async () => {
      const { personId, sessionRowId } = await proven(c);
      const sent = asObject(await readFirstFiscalBody(c, 1024), "body");
      try {
        return c.json(await goLive.setTime(personId, sessionRowId, sent, fromBox(c)));
      } catch (error) {
        // A refusal can name an open table and amount. Keep those out of the request log.
        if (!isAppError(error) || error.code !== "go_live.refused") throw error;
        c.set("refusalCode", error.code);
        return c.json({ error: { code: error.code, params: error.params } }, 409);
      }
    }),
  );
  app.post(`${GO_LIVE_PATH}/clock/confirm`, (c) =>
    run(c, log, async () => {
      const { personId, sessionRowId } = await proven(c);
      const sent = asObject(await readFirstFiscalBody(c, 1024), "body");
      const answer = goLive.clock().confirm(sessionRowId, sent, fromBox(c));
      if (answer.result === "confirmed")
        log("info", "go_live.clock_confirmed", {
          personId,
          deviceMs: answer.deviceMs,
          serverMs: answer.serverMs,
        });
      return c.json(answer);
    }),
  );

  app.post(GO_LIVE_PATH, (c) =>
    run(c, log, async () => {
      const { personId, sessionRowId } = await proven(c);
      const details = await parseDetails(await readFirstFiscalBody(c), goLive.look);
      // Stopping practice waits for this request to be answered.
      goLive.start({ personId, sessionId: sessionRowId, ...details });
      return c.json(goLive.view(), 202);
    }),
  );
}
