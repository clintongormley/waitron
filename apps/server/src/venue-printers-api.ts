import type { Hono } from "hono";
import { readSettings, withTransaction, type Database, type Transaction } from "@waitron/db";
import { authorizeManager } from "@waitron/identity";
import { readJsonBody, requireManagementSession } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import type { Logger } from "./logger.js";
import { run } from "./print-api-errors.js";
import { VENUE_PRINTERS, saveVenuePrinters } from "./venue-printers.js";

const PATH = "/management-api/venue-printers";

export function mountVenuePrintersApi(app: Hono, deps: { db: Database }, log: Logger): void {
  // Bodies are screened inside the gate, so a caller without the permission learns nothing about them.
  const gated = <T>(sessionId: string, fn: (tx: Transaction, personId: string) => Promise<T>) =>
    withTransaction(deps.db, async (tx) => {
      const { authorizedBy } = await authorizeManager(tx, {
        managementSessionId: sessionId,
        permission: "hardware.manage",
      });
      return fn(tx, authorizedBy);
    });

  app.get(PATH, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const { doc, revision } = await gated(sessionId, (tx) => readSettings(tx, VENUE_PRINTERS));
      return c.json({ ...doc, revision });
    }),
  );

  app.put(PATH, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<Record<string, unknown>>(c);
      const saved = await gated(sessionId, (tx, personId) => {
        const parsed = VENUE_PRINTERS.parse(body);
        if (!parsed.ok) throw new AppError("management.request_invalid", { field: parsed.field });
        const { revision } = body;
        if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0)
          throw new AppError("management.request_invalid", { field: "revision" });
        return saveVenuePrinters(tx, { doc: parsed.doc, expectedRevision: revision, personId });
      });
      return c.json({ ...saved.doc, revision: saved.revision });
    }),
  );
}
