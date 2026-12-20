import type { Context, Hono } from "hono";
import { inArray } from "drizzle-orm";
import type { PaidMailFailures, PaidMailResume } from "./cloud-email.js";
import { outgoingMail, withTransaction, type Database } from "@waitron/db";
import { authorizeManager, holds, type Permission } from "@waitron/identity";
import { AppError, isUuid, isValidEmail } from "@waitron/shared";
import {
  codeOf,
  createErrorBoundary,
  readJsonBody,
  requireManagementSession,
} from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import type { MailpitClient } from "./mailpit-client.js";
import { paidMailRetryKey, retryPaidMail, type PaidMailRetryDeps } from "./paid-mail-retry.js";
import "./errors.js";

export type EmailDeliveryMode = "local_capture" | "smtp" | "cloud" | "unconfigured";

export interface EmailInboxApiDeps {
  db: Database;
  resolveMode(): Promise<EmailDeliveryMode>;
  mailpit: MailpitClient;
  paidMailFailures(): Promise<PaidMailFailures | null>;
  retry?: PaidMailRetryDeps;
  resumePaidMail?(pauseId: string): Promise<PaidMailResume>;
}

const STATUS = {
  "management.request_invalid": 400,
  "management_session.required": 401,
  "management_session.expired": 401,
  "person.suspended": 403,
  "authorization.not_permitted": 403,
  "email.test_inbox_unavailable": 409,
  "email.message_not_found": 404,
  "cloud.unavailable": 503,
  "email.retry_address_mismatch": 400,
  "email.retry_unavailable": 409,
  "node.read_only": 403,
} as const;

export function mountEmailInboxApi(app: Hono, deps: EmailInboxApiDeps, log: Logger): void {
  const run = createErrorBoundary(STATUS, "email_inbox.failed");
  const authorize = async (c: Context, permission: Permission = "person.manage") => {
    const sessionId = requireManagementSession(c);
    return withTransaction(deps.db, async (tx) => {
      return authorizeManager(tx, { managementSessionId: sessionId, permission });
    });
  };

  app.get("/management-api/email", (c) =>
    run(c, log, async () => {
      const actor = await authorize(c);
      const mode = await deps.resolveMode();
      if (mode !== "local_capture" || !holds(actor.authority, "person.admin"))
        return c.json({ mode, count: 0, messages: [] });
      const inbox = await deps.mailpit.list();
      return c.json({ mode, ...inbox });
    }),
  );

  app.get("/management-api/email/failures", (c) =>
    run(c, log, async () => {
      await authorize(c, "person.admin");
      const feed = await deps.paidMailFailures();
      if (!feed || feed.entries.length === 0) return c.json(feed);
      const capable = feed.typedRetry && deps.retry && (await deps.retry.allowed(deps.db));
      const rows = await deps.db
        .select()
        .from(outgoingMail)
        .where(
          inArray(
            outgoingMail.claimToken,
            feed.entries.map((entry) => entry.messageId),
          ),
        );
      const sources = new Map(rows.map((row) => [row.claimToken, row]));
      const retries = capable
        ? await deps.db
            .select({ key: outgoingMail.dedupeKey, status: outgoingMail.status })
            .from(outgoingMail)
            .where(
              inArray(
                outgoingMail.dedupeKey,
                feed.entries.map(({ messageId }) => paidMailRetryKey(messageId)),
              ),
            )
        : [];
      const states = new Map(retries.map(({ key, status }) => [key, status]));
      const available = capable ? deps.retry!.available() : undefined;
      const entries = [];
      for (const entry of feed.entries) {
        const source = sources.get(entry.messageId);
        const state = states.get(paidMailRetryKey(entry.messageId));
        const matched = source?.kind === entry.class;
        let retry;
        if (available && matched && source.recipient) {
          if (state === "sent") retry = "queued";
          else if (state === "unknown") retry = "unknown";
          else {
            try {
              if (await available(deps.db, source)) retry = "available";
            } catch (error) {
              log("warn", "email.retry_check_failed", {
                kind: source.kind,
                errorCode: codeOf(error),
              });
            }
          }
        }
        entries.push({
          ...entry,
          recipient: matched ? source.recipient : null,
          ...(retry && { retry }),
        });
      }
      return c.json({
        entries,
        olderCount: feed.olderCount,
        ...(feed.pause && { pause: feed.pause }),
      });
    }),
  );

  app.post("/management-api/email/failures/resume", (c) =>
    run(c, log, async () => {
      await authorize(c, "person.admin");
      const { pauseId } = await readJsonBody<{ pauseId?: unknown }>(c);
      if (typeof pauseId !== "string" || !isUuid(pauseId))
        throw new AppError("management.request_invalid", { field: "pauseId" });
      if (!deps.resumePaidMail) throw new AppError("cloud.unavailable", {});
      return c.json(await deps.resumePaidMail(pauseId));
    }),
  );

  app.post("/management-api/email/failures/:messageId/retry", (c) =>
    run(c, log, async () => {
      const actor = await authorize(c, "person.admin");
      const messageId = c.req.param("messageId");
      if (!deps.retry || !isUuid(messageId)) throw new AppError("email.retry_unavailable", {});
      const { recipient } = await readJsonBody<{ recipient?: unknown }>(c);
      if (typeof recipient !== "string" || recipient.length > 320 || !isValidEmail(recipient))
        throw new AppError("email.retry_address_mismatch", { field: "recipient" });
      return c.json(
        await retryPaidMail(deps.db, deps.retry, messageId, recipient, actor.authorizedBy),
      );
    }),
  );

  app.get("/management-api/email/message/:id", (c) =>
    run(c, log, async () => {
      await authorize(c, "person.admin");
      if ((await deps.resolveMode()) !== "local_capture") {
        throw new AppError("email.test_inbox_unavailable", {});
      }
      return c.json(await deps.mailpit.read(c.req.param("id")));
    }),
  );
}
