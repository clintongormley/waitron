import { setImmediate as nextTurn } from "node:timers/promises";
import type { Hono } from "hono";
import { readTaxpayer, type Database } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { authorizeManager } from "@waitron/identity";
import { jsonFile, type BookingAdvanceServices, type WaitronModule } from "@waitron/module";
import { readPrivacyContact } from "@waitron/provisioning";
import { civilDateOf, resolveVenueClock } from "@waitron/reporting";
import { readJsonBody, requireManagementSession } from "@waitron/server-kit";
import { AppError, isUuid, resolveActiveLocale } from "@waitron/shared";
import { readCustomerCopy, type TickedRow } from "./customer-copy.js";
import { archiveFileName, zipArchiveInTurns } from "./download-archive.js";
import { outputLanguage } from "./i18n/output-language.js";
import {
  buildInvoiceCustomerFiles,
  type InvoiceCustomerFilesDeps,
} from "./invoice-customer-data.js";
import type { Logger } from "./logger.js";
import { enabledCustomerBookings } from "./modules.js";
import { withPersonalDataErrors } from "./personal-data-export-api.js";
import { customerCopyReadme } from "./personal-data-readme.js";
import type { TradingContext } from "./trading-context.js";
import { knownZone } from "./venue-time-zone.js";

export interface CustomerCopyDeps {
  db: Database;
  backend: FiscalBackend;
  tradingContext: TradingContext;
  venueLocale: string;
  now?: () => Date;
  render?: InvoiceCustomerFilesDeps["render"];
  readDocument?: InvoiceCustomerFilesDeps["readDocument"];
  /** Read per request; true refuses the copy. */
  onMirror: () => boolean;
  /** What Find a customer reads bookings with. */
  visits: {
    modules: readonly WaitronModule[];
    core: Pick<BookingAdvanceServices, "describeAdvances">;
  };
}

export const MOST_COPIED = 500;

const MOST_NAMED = 3;

const isTextOrNull = (value: unknown) => value === null || typeof value === "string";

function parsedRows({ visits }: { visits?: unknown }): TickedRow[] {
  if (
    !Array.isArray(visits) ||
    visits.length === 0 ||
    visits.length > MOST_COPIED ||
    !visits.every(
      (row: Partial<TickedRow> | null) =>
        typeof row?.id === "string" &&
        isUuid(row.id) &&
        isTextOrNull(row.name) &&
        isTextOrNull(row.detail),
    )
  )
    throw new AppError("management.request_invalid", { field: "visits" });
  return visits as TickedRow[];
}

/** One ZIP with what the visits an administrator ticked in Find a customer hold about the
 * person their rows show. A header tells the page what was left out. */
export function mountCustomerCopyApi(app: Hono, deps: CustomerCopyDeps, log: Logger): void {
  const { db } = deps;
  const bookings = enabledCustomerBookings(deps.visits.modules);
  app.post("/management-api/customers/copy", (c) =>
    withPersonalDataErrors(c, log, async () => {
      if (deps.onMirror()) throw new AppError("node.read_only", {});
      const managementSessionId = requireManagementSession(c);
      // Read through the database itself: a transaction's closing write fails on a full disk.
      const authorize = () =>
        db.withWriteLock(() =>
          authorizeManager(db, {
            managementSessionId,
            permission: "personal_data.export",
            touch: false,
          }),
        );
      const { authorizedBy, authority } = await authorize();
      const ticked = parsedRows(await readJsonBody<{ visits?: unknown }>(c));
      const at = (deps.now ?? (() => new Date()))();
      const read = await db.withReadTransaction(async (tx) => {
        const clock = await resolveVenueClock(tx, deps.tradingContext.nodeId);
        return {
          timeZone: knownZone(clock.timeZone),
          venue: (await readTaxpayer(tx))?.legalName ?? null,
          privacyNoticeUrl: (await readPrivacyContact(tx))?.privacyNoticeUrl ?? undefined,
          copy: await readCustomerCopy(
            tx,
            { bookings, core: deps.visits.core, authority, clock },
            ticked,
          ),
        };
      });
      const { copy, timeZone } = read;
      await nextTurn();
      const built = await buildInvoiceCustomerFiles(
        { ...deps, log },
        copy.sales,
        copy.isTheirEmail,
      );
      const files = [
        jsonFile("customer.json", { ...copy.details, receipts: built.receipts }),
        ...built.files,
      ];
      const readme = customerCopyReadme({
        language: outputLanguage(resolveActiveLocale(null, deps.venueLocale)),
        venue: read.venue,
        customer: copy.customer,
        date: civilDateOf(at, timeZone),
        privacyNoticeUrl: read.privacyNoticeUrl,
        files: files.map(({ name }) => name),
        anyStaffNotes: copy.details.bookings.some(({ staffNotes }) => staffNotes !== null),
        anyTaxRecord: built.anyTaxRecord,
        anyEmail: built.anyEmail,
        leftOut: copy.leftOut.length > 0,
      });
      const body = await zipArchiveInTurns([{ name: "README.txt", content: readme }, ...files], at);
      // Making the file takes a while, so authority is checked again and nothing yields after it.
      if ((await authorize()).authorizedBy !== authorizedBy)
        throw new Error("customer copy authorisation named a different person after building");
      c.header("Content-Type", "application/zip");
      c.header(
        "Content-Disposition",
        `attachment; filename="${archiveFileName(copy.customer, at, timeZone)}"`,
      );
      if (copy.leftOut.length > 0)
        c.header(
          "X-Waitron-Left-Out",
          encodeURIComponent(
            JSON.stringify({
              details: copy.leftOut.slice(0, MOST_NAMED),
              count: copy.leftOut.length,
            }),
          ),
        );
      c.header("Cache-Control", "no-store");
      c.header("X-Content-Type-Options", "nosniff");
      return c.body(body);
    }),
  );
}
