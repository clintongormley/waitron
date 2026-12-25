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
import { readCustomerCopy } from "./customer-copy.js";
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

function parsedIds({ visitIds }: { visitIds?: unknown }): string[] {
  if (
    !Array.isArray(visitIds) ||
    visitIds.length === 0 ||
    visitIds.length > MOST_COPIED ||
    !visitIds.every((id) => typeof id === "string" && isUuid(id))
  )
    throw new AppError("management.request_invalid", { field: "visitIds" });
  return visitIds as string[];
}

/** One ZIP with what the visits an administrator ticked in Find a customer hold about that person. */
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
      const ids = parsedIds(await readJsonBody<{ visitIds?: unknown }>(c));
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
            ids,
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
        leftOut: copy.leftOut,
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
      c.header("Cache-Control", "no-store");
      c.header("X-Content-Type-Options", "nosniff");
      return c.body(body);
    }),
  );
}
