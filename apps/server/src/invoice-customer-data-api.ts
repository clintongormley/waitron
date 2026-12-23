import { createHash } from "node:crypto";
import { jsonFile } from "@waitron/module";
import "./errors.js";
import { setImmediate as nextTurn } from "node:timers/promises";
import { bodyLimit } from "hono/body-limit";
import type { Context, Hono } from "hono";
import { readTaxpayer, type Database } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import { authorizeManager } from "@waitron/identity";
import { readPrivacyContact } from "@waitron/provisioning";
import { civilDateOf, resolveVenueClock } from "@waitron/reporting";
import { AppError, calendarDateKey, resolveActiveLocale } from "@waitron/shared";
import { readJsonBody, requireManagementSession } from "@waitron/server-kit";
import { archiveFileName, zipArchiveInTurns } from "./download-archive.js";
import {
  buildInvoiceCustomerFiles,
  customerPage,
  findInvoiceCustomers,
  type InvoiceCustomerFilesDeps,
} from "./invoice-customer-data.js";
import type { Logger } from "./logger.js";
import { venuePlace, withPersonalDataErrors } from "./personal-data-export-api.js";
import { outputLanguage } from "./i18n/output-language.js";
import { invoiceCustomerReadme } from "./personal-data-readme.js";
import type { TradingContext } from "./trading-context.js";

export interface InvoiceCustomerDataDeps {
  db: Database;
  searchState: () => "preparing" | "ready" | "failed";
  backend: FiscalBackend;
  tradingContext: TradingContext;
  venueLocale: string;
  now?: () => Date;
  render?: InvoiceCustomerFilesDeps["render"];
  readDocument?: InvoiceCustomerFilesDeps["readDocument"];
  /** Read per request; true refuses all routes (decision 14). */
  onMirror: () => boolean;
}

const SEARCH_PATH = "/management-api/invoice-customers/personal-data";
const DOWNLOAD_PATH = "/management-api/invoice-customers/personal-data/export";

function groupId(
  page: number,
  group: NonNullable<Awaited<ReturnType<typeof findInvoiceCustomers>>>[number],
) {
  return page + "." + createHash("sha256").update(JSON.stringify(group)).digest("hex");
}

function validText(input: unknown): input is string {
  return (
    typeof input === "string" &&
    [...input.replace(/\s/gu, "")].length >= 3 &&
    !input.includes("\0") &&
    input.indexOf("@") === input.lastIndexOf("@")
  );
}

function details(
  group: NonNullable<Awaited<ReturnType<typeof findInvoiceCustomers>>>[number],
  timeZone: string,
) {
  return {
    ...group.identity,
    ...("bookings" in group ? { bookings: group.bookings } : {}),
    ...("payments" in group ? { payments: group.payments } : {}),
    ...("orders" in group ? { orders: group.orders } : {}),
    ...("receipts" in group
      ? {
          receipts: group.receipts?.map((row) =>
            "issuedAt" in row ? { ...row, issueDay: calendarDateKey(row.issuedAt, timeZone) } : row,
          ),
        }
      : {}),
  };
}

export function mountInvoiceCustomerDataApi(
  app: Hono,
  deps: InvoiceCustomerDataDeps,
  log: Logger,
): void {
  // Lock turns read through the database itself, not `withTransaction`: nothing is written, and
  // its closing change-log drain is a write a full disk refuses.
  const tx = deps.db;
  const authorize = (token: string) =>
    authorizeManager(tx, {
      managementSessionId: token,
      permission: "personal_data.export",
      touch: false,
    });
  // Closed on a mirror for good: the owner decided on 2026-10-26 that a mirror serves no dashboard.
  const refuseOnMirror = () => {
    if (deps.onMirror()) throw new AppError("node.read_only", {});
  };

  const lookup = (c: Context, oversized: boolean) =>
    withPersonalDataErrors(c, log, async () => {
      refuseOnMirror();
      const token = requireManagementSession(c);
      const body = oversized
        ? null
        : await readJsonBody<{ text?: unknown; page?: unknown } | string>(c);
      const result = await tx.withWriteLock(async () => {
        await authorize(token);
        if (new URL(c.req.url).search)
          throw new AppError("management.request_invalid", { field: "query" });
        const input = typeof body === "string" ? body : body?.text;
        const page = typeof body === "string" ? 0 : body?.page;
        if (
          !validText(input) ||
          typeof page !== "number" ||
          !Number.isSafeInteger(page) ||
          page < 0
        )
          throw new AppError("management.request_invalid", { field: "taxId" });
        const state = deps.searchState();
        if (state !== "ready") return { state };
        const { timeZone } = await resolveVenueClock(tx, deps.tradingContext.nodeId);
        const matches = await customerPage(tx, input, page);
        const { customers: groups, nextPage } = matches;
        return {
          nextPage,
          customers: groups.map((group) => ({
            groupId: groupId(page, group),
            ...details(group, timeZone),
            invoices: group.sales.map(({ invoice, saleId, issuedAt, name, total }) => ({
              invoice,
              saleId,
              issueDay: calendarDateKey(issuedAt, timeZone),
              issuedAt,
              name,
              total,
            })),
          })),
        };
      });
      c.header("Cache-Control", "no-store");
      return c.json(result);
    });

  app.post(SEARCH_PATH, bodyLimit({ maxSize: 4096, onError: (c) => lookup(c, true) }), (c) =>
    lookup(c, false),
  );

  const download = (c: Context, oversized: boolean) =>
    withPersonalDataErrors(c, log, async () => {
      refuseOnMirror();
      const token = requireManagementSession(c);
      const input = oversized ? null : await readJsonBody<{ text?: unknown; groupId?: unknown }>(c);
      const selected = async () => {
        if (
          new URL(c.req.url).search ||
          !validText(input?.text) ||
          typeof input.groupId !== "string" ||
          Object.keys(input).length !== 2
        )
          throw new AppError("management.request_invalid", { field: "query" });
        const page = Number(input.groupId.split(".")[0]);
        const groups =
          deps.searchState() === "ready" && Number.isSafeInteger(page) && page >= 0
            ? await findInvoiceCustomers(tx, input.text, page)
            : [];
        const group = groups?.find((row) => groupId(page, row) === input.groupId);
        if (!group) throw new AppError("invoice_customer.not_found", {});
        return group;
      };
      const at = (deps.now ?? (() => new Date()))();
      const first = await tx.withWriteLock(async () => {
        const { authorizedBy } = await authorize(token);
        const group = await selected();
        const place = await venuePlace(tx);
        const taxpayer = await readTaxpayer(tx);
        const privacyNoticeUrl = (await readPrivacyContact(tx))?.privacyNoticeUrl ?? null;
        return { authorizedBy, group, place, taxpayer, privacyNoticeUrl };
      });
      const { identity, sales } = first.group;
      const customer =
        "name" in identity ? identity.name : "email" in identity ? identity.email : sales[0]!.name;
      await nextTurn();
      const built =
        "taxId" in identity
          ? await buildInvoiceCustomerFiles(
              {
                db: deps.db,
                backend: deps.backend,
                tradingContext: deps.tradingContext,
                log,
                render: deps.render,
                readDocument: deps.readDocument,
              },
              identity.taxId,
              [...sales].reverse(),
            )
          : { files: [], anyTaxRecord: false, anyEmail: false };
      const extra = "bookings" in first.group || "email" in identity || "receipts" in first.group;
      const notes = "staffNotes" in first.group ? { staffNotes: first.group.staffNotes } : {};
      const files = extra
        ? [
            jsonFile("customer.json", {
              ...details(first.group, first.place.timeZone),
              ...notes,
              invoices: sales.map((sale) => sale.invoice),
            }),
            ...built.files,
          ]
        : built.files;
      const readme = invoiceCustomerReadme({
        // A customer has no saved language, so the venue's (decision 10).
        language: outputLanguage(resolveActiveLocale(null, deps.venueLocale)),
        venue: first.taxpayer?.legalName ?? null,
        customer,
        date: civilDateOf(at, first.place.timeZone),
        ...(first.privacyNoticeUrl === null ? {} : { privacyNoticeUrl: first.privacyNoticeUrl }),
        hasStaffNotes: "staffNotes" in notes,
        anyTaxRecord: built.anyTaxRecord,
        files: files.map((file) => file.name),
        anyEmail: built.anyEmail || "receipts" in first.group,
      });
      const body = await zipArchiveInTurns([{ name: "README.txt", content: readme }, ...files], at);
      // Both the session and the selected records can change while the ZIP is built.
      await deps.db.withWriteLock(async () => {
        refuseOnMirror();
        const again = await authorize(token);
        if (again.authorizedBy !== first.authorizedBy)
          throw new Error("invoice customer authorisation named a different person after building");
        await selected();
      });
      c.header("Content-Type", "application/zip");
      c.header(
        "Content-Disposition",
        `attachment; filename="${archiveFileName(customer, at, first.place.timeZone)}"`,
      );
      c.header("Cache-Control", "no-store");
      c.header("X-Content-Type-Options", "nosniff");
      return c.body(body);
    });
  app.post(DOWNLOAD_PATH, bodyLimit({ maxSize: 8192, onError: (c) => download(c, true) }), (c) =>
    download(c, false),
  );
}
