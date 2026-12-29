import "./errors.js";
import { requestFromBox } from "./request-from-box.js";
import type { Context, Hono } from "hono";
import type { Database } from "@waitron/db";
import {
  authorizeManager,
  requireFreshManagementSignIn,
  resolveManagementSession,
} from "@waitron/identity";
import { isAppError } from "@waitron/shared";
import { createErrorBoundary, requireManagementSession } from "@waitron/server-kit";
import { GO_LIVE_PACK_RECEIVED_PATH } from "./admin-shutdown.js";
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

/** `shown` is the name and tax ID the page showed; practice's own are the ones used. A certificate or
 * a mail server left out are the ones practice has saved. */
async function parseDetails(
  raw: unknown,
  look: ServerGoLive["look"],
): Promise<Omit<GoLiveRun, "personId" | "sessionId">> {
  const { aeatCert, email, shown } = asObject(raw, "body");
  const before = await look();
  const page = asObject(shown, "shown");
  const legalName = asString(page.legalName, "legalName");
  const taxId = asString(page.taxId, "taxId");
  refuseChanged(before, { ...before, venue: { ...before.venue, legalName, taxId } });
  const { venue, contribution } = checkedForLive(before);
  const { provisioningSecret } = contribution;
  if (aeatCert !== undefined) {
    if (!provisioningSecret?.required("production")) invalidRequest("aeatCert");
    await provisioningSecret.validate(aeatCert, { taxId: venue.taxId });
  }
  if (email !== undefined) parseEmailSettings(asObject(email, "email"));
  return { before, aeatCert, email };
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

  app.get(GO_LIVE_PATH, (c) =>
    run(c, log, async () => {
      await authorize(c);
      return c.json(goLive.view());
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
      // Room for the largest certificate, in base64.
      const details = await parseDetails(await readFirstFiscalBody(c, 256 * 1024), goLive.look);
      // Stopping practice waits for this request to be answered.
      goLive.start({ personId, sessionId: sessionRowId, ...details });
      return c.json(goLive.view(), 202);
    }),
  );

  const sessionOf = async (c: Context) =>
    resolveManagementSession(db, await authorize(c), { touch: false });

  app.get(`${GO_LIVE_PATH}/page`, (c) =>
    run(c, log, async () => c.json(await goLive.page(await sessionOf(c)))),
  );

  app.get(`${GO_LIVE_PATH}/pack`, (c) =>
    run(c, log, async () => c.json(goLive.pack((await sessionOf(c)).sessionRowId))),
  );

  app.post(GO_LIVE_PACK_RECEIVED_PATH, (c) =>
    run(c, log, async () => {
      await goLive.packReceived((await sessionOf(c)).sessionRowId, outgoingOf(c));
      return c.body(null, 204);
    }),
  );
}
