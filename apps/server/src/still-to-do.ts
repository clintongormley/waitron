import { and, eq } from "drizzle-orm";
import type { Hono } from "hono";
import { CARD_PROVIDERS } from "@waitron/composition";
import { listCredentials } from "@waitron/credentials";
import {
  defineSettingsDocument,
  departments,
  devices,
  deviceProfiles,
  readSettings,
  RECOVERY_PACK_SETTINGS,
  saveSettings,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import { authorizeManager } from "@waitron/identity";
import { resolveDevicePrinterIds } from "@waitron/layouts";
import { createErrorBoundary, readJsonBody, requireManagementSession } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { copyPlaces, readBackupDocument } from "./backup-copy-places.js";
import { canEmailInvoice } from "./invoice-email-contact.js";
import type { Logger } from "./logger.js";

type Choice = "cards" | "email" | "backups";
function isChoice(row: unknown): row is Choice {
  return row === "cards" || row === "email" || row === "backups";
}

interface Choices {
  dismissed: Choice[];
  hadStripe: boolean;
}
export const STILL_TO_DO = defineSettingsDocument<Choices>({
  module: "still_to_do",
  version: 1,
  transfers: false,
  defaults: () => ({ dismissed: [], hadStripe: false }),
  parse(input) {
    const doc = input as Partial<Choices> | null;
    if (!Array.isArray(doc?.dismissed) || !doc.dismissed.every(isChoice))
      return { ok: false, field: "dismissed" };
    if (typeof doc.hadStripe !== "boolean") return { ok: false, field: "hadStripe" };
    return { ok: true, doc: { dismissed: doc.dismissed, hadStripe: doc.hadStripe } };
  },
});

type EmailTask =
  | "email"
  | "email_unprinted"
  | { row: "contact" | "contact_unprinted"; department: { id: string; name: string } };

interface Dependencies {
  db: Database;
  live: boolean;
  invoiceEmailAvailableIn: (tx: Transaction) => Promise<boolean>;
}

async function emailTask(
  tx: Transaction,
  deps: Dependencies,
  unprinted: boolean,
): Promise<EmailTask | undefined> {
  if (!(await deps.invoiceEmailAvailableIn(tx))) return unprinted ? "email_unprinted" : "email";
  const [department] = await tx
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(and(eq(departments.isDefault, true), eq(departments.active, true)));
  if (
    !department ||
    (await canEmailInvoice(tx, { kind: "department", departmentId: department.id }, true))
  )
    return undefined;
  return { row: unprinted ? "contact_unprinted" : "contact", department };
}

export function mountStillToDo(app: Hono, deps: Dependencies, log: Logger): void {
  const run = createErrorBoundary(
    {
      "management_session.required": 401,
      "management_session.expired": 401,
      "person.suspended": 403,
      "authorization.not_permitted": 403,
      "management.request_invalid": 400,
      "settings.out_of_date": 409,
    },
    "still_to_do.failed",
  );
  const url = "/management-api/still-to-do";
  const authorize = async (tx: Transaction, managementSessionId: string, touch: boolean) => {
    const actor = await authorizeManager(tx, {
      managementSessionId,
      permission: "system.manage",
      touch,
    });
    if (!actor.authority.admin)
      throw new AppError("authorization.not_permitted", { permission: "admin" });
    return actor;
  };
  app.get(url, (c) =>
    run(c, log, () =>
      withTransaction(deps.db, async (tx) => {
        await authorize(tx, requireManagementSession(c), false);
        c.header("Cache-Control", "no-store");
        const rows: (string | EmailTask)[] = [];
        if (!deps.live) return c.json(rows);
        const { doc } = await readSettings(tx, STILL_TO_DO);
        if ((await readSettings(tx, RECOVERY_PACK_SETTINGS)).doc.pending) rows.push("pack");
        // For the Tills row a retired till still counts. A kitchen screen does not.
        const tills = await tx
          .select({ id: devices.id, active: devices.active })
          .from(devices)
          .innerJoin(deviceProfiles, eq(devices.deviceProfileId, deviceProfiles.id))
          .where(eq(deviceProfiles.formFactor, "pos"));
        if (tills.length === 0) rows.push("tills");
        if (!doc.dismissed.includes("cards")) {
          const credentials = await listCredentials(tx);
          if (
            !CARD_PROVIDERS.some((p) => credentials.some((c) => c.purpose === p.credentialPurpose))
          )
            rows.push(doc.hadStripe ? "stripe" : "cards");
        }
        const activeTills = tills.filter((till) => till.active).map((till) => till.id);
        const receiptPrinters = await resolveDevicePrinterIds(tx, activeTills, "receipt");
        const unprinted =
          receiptPrinters.size > 0 && [...receiptPrinters.values()].every((id) => id === null);
        if (unprinted || !doc.dismissed.includes("email")) {
          const task = await emailTask(tx, deps, unprinted);
          if (task) rows.push(task);
        }
        if (!doc.dismissed.includes("backups")) {
          const { copies } = copyPlaces(await readBackupDocument(tx));
          if (copies !== "unreadable" && !copies.continuous && !copies.scheduled && !copies.cloud)
            rows.push("backups");
        }
        return c.json(rows);
      }),
    ),
  );
  app.put(url, (c) =>
    run(c, log, async () => {
      const token = requireManagementSession(c);
      const { row, dismissed } = await readJsonBody<Record<string, unknown>>(c);
      return withTransaction(deps.db, async (tx) => {
        const { authorizedBy } = await authorize(tx, token, true);
        if (!deps.live || !isChoice(row) || typeof dismissed !== "boolean")
          throw new AppError("management.request_invalid", { field: "row" });
        const { doc, revision } = await readSettings(tx, STILL_TO_DO);
        const choices = new Set(doc.dismissed);
        if (dismissed) choices.add(row);
        else choices.delete(row);
        await saveSettings(tx, STILL_TO_DO, {
          doc: { ...doc, dismissed: [...choices] },
          expectedRevision: revision,
          personId: authorizedBy,
        });
        return c.json({ ok: true });
      });
    }),
  );
}
