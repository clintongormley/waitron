import "./errors.js";
import type { Context, Hono } from "hono";
import { readTaxpayer, type Database } from "@waitron/db";
import {
  authorizeManager,
  requireFreshManagementSignIn,
  resolveManagementSession,
} from "@waitron/identity";
import { createErrorBoundary, requireManagementSession } from "@waitron/server-kit";
import { GO_LIVE_PACK_RECEIVED_PATH } from "./admin-shutdown.js";
import { parseEmailSettings } from "./email-settings-api.js";
import type { ServerGoLive } from "./go-live-boot.js";
import { refuseGoLive } from "./go-live-refused.js";
import type { GoLiveRun } from "./go-live.js";
import type { Logger } from "./logger.js";
import { requireNodeOperationHttps } from "./node-operation-https.js";
import { outgoingOf } from "./restart-after-response.js";
import { readFirstFiscalBody } from "./setup-first-fiscal-api.js";
import { checkVenueDetails, parseVenueDetails } from "./setup-provision-input.js";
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
    "box.shutdown_in_progress": 409,
  },
  "go_live.failed",
);

/** Business details, a certificate or a mail server left out are the ones practice has saved. */
async function parseDetails(
  raw: unknown,
  look: ServerGoLive["look"],
): Promise<Omit<GoLiveRun, "personId" | "sessionId">> {
  const { shown: sent, venue: typed, aeatCert, email } = asObject(raw, "body");
  const shown = asObject(sent, "shown");
  const legalName = asString(shown.legalName, "shown.legalName");
  const taxId = asString(shown.taxId, "shown.taxId");
  const before = await look();
  if (legalName !== before.venue.legalName || taxId !== before.venue.taxId)
    refuseGoLive("details_changed");
  const venue = parseVenueDetails(typed === undefined ? before.venue : typed);
  const { provisioningSecret } = checkVenueDetails(venue, "live");
  if (aeatCert !== undefined) {
    if (!provisioningSecret?.required("production")) invalidRequest("aeatCert");
    await provisioningSecret.validate(aeatCert, { taxId: venue.taxId });
  }
  if (email !== undefined) parseEmailSettings(asObject(email, "email"));
  return { before, venue, aeatCert, email };
}

export function mountGoLiveApi(
  app: Hono,
  { db, goLive }: { db: Database; goLive: Omit<ServerGoLive, "close"> },
  log: Logger,
): void {
  async function authorize(c: Context): Promise<string> {
    c.header("Cache-Control", "no-store");
    requireNodeOperationHttps(c);
    const managementSessionId = requireManagementSession(c);
    const permission = "system.manage";
    await authorizeManager(db, { managementSessionId, permission, touch: false });
    return managementSessionId;
  }

  app.get(GO_LIVE_PATH, (c) =>
    run(c, log, async () => {
      await authorize(c);
      return c.json(goLive.view());
    }),
  );

  app.get(`${GO_LIVE_PATH}/page`, (c) =>
    run(c, log, async () => {
      await authorize(c);
      const { legalName, taxId } = (await db.withReadTransaction(readTaxpayer))!;
      return c.json({ legalName, taxId });
    }),
  );

  app.post(GO_LIVE_PATH, (c) =>
    run(c, log, async () => {
      const token = await authorize(c);
      const noCode = { allowRecoveryCode: false };
      const { personId, sessionRowId } = await requireFreshManagementSignIn(db, token, noCode);
      // Room for the largest certificate, in base64.
      const details = await parseDetails(await readFirstFiscalBody(c, 256 * 1024), goLive.look);
      // Stopping practice waits for this request to be answered.
      goLive.start({ personId, sessionId: sessionRowId, ...details });
      return c.json(goLive.view(), 202);
    }),
  );

  const sessionIdOf = async (c: Context) => {
    const token = await authorize(c);
    return (await resolveManagementSession(db, token, { touch: false })).sessionRowId;
  };

  app.get(`${GO_LIVE_PATH}/pack`, (c) =>
    run(c, log, async () => c.json(goLive.pack(await sessionIdOf(c)))),
  );

  app.post(GO_LIVE_PACK_RECEIVED_PATH, (c) =>
    run(c, log, async () => {
      await goLive.packReceived(await sessionIdOf(c), outgoingOf(c));
      return c.body(null, 204);
    }),
  );
}
