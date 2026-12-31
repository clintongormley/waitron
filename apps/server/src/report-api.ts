import { accountantPayroll } from "./payroll-download.js";
import { accountantTips } from "./accountant-tips.js";
import { namedTipShares } from "./tip-shares.js";
import { readPaymentDifferences } from "./return-payment-differences.js";
import { optionalSearch } from "./orders-list.js";
import { receiptRollColumns, tableInService } from "@waitron/db";
import "./errors.js";
import type { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { and, asc, eq, sql } from "drizzle-orm";
import {
  AppError,
  businessDayBounds,
  calendarDateKey,
  nodeId as brandNodeId,
  type BusinessDayClock,
  type NodeId,
  type SupportedLocale,
} from "@waitron/shared";
import {
  handoverActivations,
  isReceiptPrinter,
  printers,
  readHistoryNodes,
  readTaxpayer,
  recordActivity,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import {
  CATEGORY_REPORT_MODES,
  computeCategorySales,
  computeDailyClose,
  computeOverdueOrders,
  computeTopSellers,
  computeVatCorrections,
  computeVatReturn,
  computeVatSummaryForPeriod,
  currentBusinessDay,
  resolveVenueClock,
  mapModelo303,
  parsePeriodToken,
  toDr303Record,
  type CategoryReport,
  type CategoryReportMode,
  type LiquidationPeriod,
} from "@waitron/reporting";
import { currentClassifications } from "@waitron/menu";
import { enqueuePrintJob } from "@waitron/printing";
import { authorizeManager, holds, type PersonAuthority, type Permission } from "@waitron/identity";
import { createErrorBoundary } from "@waitron/server-kit";
import { readJsonBody, requireBodyUuid, requireEnum } from "@waitron/server-kit";
import { requireManagementSession } from "@waitron/server-kit";
import { requirePeriod, requireRange } from "@waitron/server-kit";
import type { PrintJobDocument } from "./print-job-document.js";
import { formatCategorySalesPage } from "./category-sales-page.js";
import { outputLanguage } from "./i18n/output-language.js";
import { listAccountantExport, renderAccountantWorkbook } from "./accountant-export.js";
import { renderCorrectionsWorkbook, renderWrongVatRatesWorkbook } from "./corrections-report.js";
import { readWrongVatRates } from "./wrong-vat-rates.js";
import { listFreeItems } from "./free-items.js";
import { workbookDownloadHeaders } from "./xlsx-workbook.js";
import { resolveSessionLocale } from "./session-locale.js";
import { overpaidReport } from "./overpaid-bills.js";
import { renderDailyReportText } from "./daily-report-text.js";
import { readDailySalesFigures, summariseClosures } from "./daily-sales-figures.js";
import { correctiveNames } from "./corrective-to-zero.js";
import { readHandoverIntervals } from "./handover-intervals.js";
import { renderCopiedBillsWorkbook } from "./copied-bills-workbook.js";
import { readCopiedBills } from "./copied-bills-report.js";
import { listDrawerCloses, readDrawerCloseForPrint } from "./drawer-close-report.js";
import { formatDrawerCloseTicket } from "./drawer-close-ticket.js";
import type { FiscalBackend, ReturnedInvoiceRecord } from "@waitron/fiscal";
import type { Logger } from "./logger.js";

/**
 * On a mirror the data node is the ORIGIN recorded in node.db's `box` mirror-link group, not the
 * mirror's own id. Per-node reports use it; venue-wide reports read every node.
 */
export interface ReportApiDeps {
  now?: () => Date;
  workforceEnabled?: boolean;
  hasReturnedInvoices?: FiscalBackend["hasReturnedInvoices"];
  returnedInvoices?: FiscalBackend["returnedInvoices"];
  db: Database;
  cfg: { nodeId: string };
  /** The printed page's language when neither the person nor the browser names one, and always the
   * download language. */
  venueLocale: SupportedLocale;
}

const REPORT_EXPORT_PERMISSION: Permission = "report.export";
const REPORT_VIEW_PERMISSION: Permission = "report.view";

/** Client faults only; anything else reaches `run` as a server fault. */
const STATUS: Record<string, ContentfulStatusCode> = {
  "management_session.required": 401,
  "management_session.expired": 401,
  "person.suspended": 403,
  "authorization.not_permitted": 403,
  "management.request_invalid": 400,
  "printer.not_found": 404,
  "drawer.close_not_found": 404,
  // Today's menu fails the checks a sale's snapshot passes, as the till route answers it.
  "sale_classification.invalid": 409,
};

interface CategoryRequest {
  from: string;
  to: string;
  mode: CategoryReportMode;
  extrasIntoDish: boolean;
}

/** Absent is false; the query string spells a flag "true" or "false". */
export function queryFlag(raw: string | undefined, field: string): boolean {
  if (raw === undefined) return false;
  if (raw === "true" || raw === "false") return raw === "true";
  throw new AppError("management.request_invalid", { field });
}

function bodyFlag(raw: unknown, field: string): boolean {
  if (raw === undefined) return false;
  if (typeof raw === "boolean") return raw;
  throw new AppError("management.request_invalid", { field });
}

const run = createErrorBoundary(STATUS, "report.failed");
// A category report print names its printer only in the body's `printerId`.
const runCategoryPrint = createErrorBoundary(
  { ...STATUS, "printer.not_found": 400 },
  "report.failed",
);

/**
 * 1000..9998, the bound `validatePeriod` enforces, so a screened year never reaches its
 * plain-`Error` throw; `/^\d{4}$/` would admit "0999".
 */
function requireYear(raw: string | undefined): number {
  if (raw === undefined || !/^[1-9]\d{3}$/.test(raw) || raw === "9999") {
    throw new AppError("management.request_invalid", { field: "year" });
  }
  return Number(raw);
}

/**
 * Monthly "01".."12" or quarterly "1T".."4T", through the same `parsePeriodToken` grammar the DR303
 * writer uses. ANNUAL is deliberately refused: the annual summary is modelo 390, not a 303. Returns
 * the union and the normalized token from one source, so they cannot disagree.
 */
function requireLiquidationPeriod(raw: string | undefined): {
  period: LiquidationPeriod;
  token: string;
} {
  if (raw !== undefined) {
    const token = raw.trim().toUpperCase();
    const period = parsePeriodToken(token);
    if (period !== undefined) return { period, token };
  }
  throw new AppError("management.request_invalid", { field: "period" });
}

/**
 * One character, the DR303 field's length. The allowed set is an AEAT/asesor question, so any
 * single character passes.
 */
function requireDeclarationType(raw: string | undefined): string {
  if (raw === undefined || Array.from(raw).length !== 1) {
    throw new AppError("management.request_invalid", { field: "declarationType" });
  }
  return raw;
}

export { resolveVenueClock } from "@waitron/reporting";

async function countOpenTables(tx: Transaction): Promise<{ open: number; total: number }> {
  // `cast(x as text)`: this engine has no `::` operator, and text keeps both counts one type for
  // `Number()`. A table is open while a party holds it (an active membership). An imported zone has
  // no floor until a till first needs one, so its saved tables count until then; a joined table is
  // counted by its parts, as on the floor.
  const { rows } = await tx.execute<{ total: string; open: string }>(sql`
    select cast(count(*) + (
             select count(*) from floor_plan_tables saved
             join floor_zones zone on zone.id = saved.zone_id
             where zone.active = 1 and zone.today_business_day is null and not exists (
               select 1 from floor_plan_tables part where part.part_of_table_id = saved.id
             )
           ) as text) as total,
           cast(count(*) filter (where exists (
             select 1 from party_tables pt where pt.table_id = dt.id and pt.left_at is null
           )) as text) as open
    from dining_tables dt
    where ${tableInService(sql`dt.id`)}
  `);
  return { open: Number(rows[0]!.open), total: Number(rows[0]!.total) };
}

/**
 * Mount reporting routes through the shared authorization gate. report.view
 * permits operational reports; report.export permits downloads such as the accountant workbook.
 * The modelo 303 file remains a candidate requiring uploader validation and asesor
 * confirmation for prorrata handling.
 */
export function mountReportApi(app: Hono, deps: ReportApiDeps, log: Logger): void {
  const gated = <T>(
    sessionId: string,
    permission: Permission,
    fn: (tx: Transaction, authority: PersonAuthority) => Promise<T>,
  ): Promise<T> =>
    withTransaction(deps.db, async (tx) => {
      const { authority } = await authorizeManager(tx, {
        managementSessionId: sessionId,
        permission,
      });
      return fn(tx, authority);
    });

  // Every per-node route derives its boxes and venue clock here, so they cannot drift. The boxes
  // are this one and every box it took over from.
  const buildReportContext = async (
    tx: Transaction,
  ): Promise<{
    nodeIds: readonly NodeId[];
    clock: BusinessDayClock;
  }> => {
    const nodeIds = await readHistoryNodes(tx, brandNodeId(deps.cfg.nodeId));
    const clock = await resolveVenueClock(tx, deps.cfg.nodeId);
    return { nodeIds, clock };
  };

  const categoryReport = async (tx: Transaction, req: CategoryRequest): Promise<CategoryReport> => {
    const { nodeIds, clock } = await buildReportContext(tx);
    return computeCategorySales(
      tx,
      {
        nodeIds,
        fromBusinessDay: req.from,
        toBusinessDay: req.to,
        timeZone: clock.timeZone,
        dayCutover: clock.dayCutover,
        cutoverChanges: clock.cutoverChanges,
        mode: req.mode,
        extrasIntoDish: req.extrasIntoDish,
      },
      req.mode === "current" ? (ids) => currentClassifications(tx, ids) : undefined,
    );
  };

  const activePrinters = () => and(isReceiptPrinter(), eq(printers.active, true));

  app.get("/management-api/reports/handover-warning", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const result = await gated(sessionId, REPORT_VIEW_PERMISSION, async (tx) => {
        const [activation] = await tx
          .select({ operationId: handoverActivations.operationId })
          .from(handoverActivations)
          .where(eq(handoverActivations.scenario, "emergency"))
          .limit(1);
        const hasReturnedInvoices = (await deps.hasReturnedInvoices?.(tx)) ?? false;
        return {
          hasEmergencyHandover: activation !== undefined,
          hasReturnedInvoices,
        };
      });
      c.header("Cache-Control", "no-store");
      return c.json(result);
    }),
  );

  app.get("/management-api/reports/returned-invoices", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const result = await gated(sessionId, REPORT_VIEW_PERMISSION, async (tx) => {
        for (const field of ["offset", "limit", "pageSize"]) {
          if (c.req.query(field) !== undefined)
            throw new AppError("management.request_invalid", { field });
        }
        const raw = c.req.query("page") ?? "0";
        const page = Number(raw);
        if (!/^\d+$/.test(raw) || !Number.isSafeInteger(page) || !Number.isSafeInteger(page * 50))
          throw new AppError("management.request_invalid", { field: "page" });
        const sortKey = requireEnum(c.req.query("sortKey") ?? "", "sortKey", [
          "",
          "receivedAt",
        ] as const);
        const sortDirection = requireEnum(
          c.req.query("sortDirection") ?? "descending",
          "sortDirection",
          ["ascending", "descending"] as const,
        );
        const result = (await deps.returnedInvoices?.(tx, {
          search: optionalSearch(c.req.query("search"), "search") ?? "",
          page,
          sortKey,
          sortDirection,
        })) ?? { rows: [], total: 0, page: 0, pageSize: 50 };
        const named = (row: ReturnedInvoiceRecord) =>
          row.category === "correction" || row.category === "simplified";
        const names = await correctiveNames(
          tx,
          result.rows.filter(named).map((row) => row.saleId),
        );
        const rows = result.rows.map((row) => {
          const name = named(row) ? names.get(row.saleId) : undefined;
          return name === undefined ? row : { ...row, [name]: true as const };
        });
        return {
          ...result,
          rows,
          timeZone: (await resolveVenueClock(tx, deps.cfg.nodeId)).timeZone,
        };
      });
      c.header("Cache-Control", "no-store");
      return c.json(result);
    }),
  );

  app.get("/management-api/reports/copied-bills", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const result = await gated(sessionId, REPORT_VIEW_PERMISSION, async (tx) => ({
        rows: await readCopiedBills(tx, deps.cfg.nodeId),
        differences: await readPaymentDifferences(tx),
        timeZone: (await resolveVenueClock(tx, deps.cfg.nodeId)).timeZone,
      }));
      c.header("Cache-Control", "no-store");
      return c.json(result);
    }),
  );

  app.get("/management-api/reports/copied-bills/download", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const { rows, timeZone, differences } = await gated(
        sessionId,
        REPORT_EXPORT_PERMISSION,
        async (tx) => ({
          rows: await readCopiedBills(tx, deps.cfg.nodeId),
          differences: await readPaymentDifferences(tx),
          timeZone: (await resolveVenueClock(tx, deps.cfg.nodeId)).timeZone,
        }),
      );
      return c.body(
        await renderCopiedBillsWorkbook(
          rows,
          outputLanguage(deps.venueLocale),
          timeZone,
          differences,
        ),
        200,
        workbookDownloadHeaders(`copied-bills-${calendarDateKey(new Date(), timeZone)}.xlsx`),
      );
    }),
  );

  app.get("/management-api/reports/handover-intervals", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const result = await gated(sessionId, REPORT_VIEW_PERMISSION, async (tx) => ({
        intervals: await readHandoverIntervals(tx),
        timeZone: (await resolveVenueClock(tx, deps.cfg.nodeId)).timeZone,
      }));
      c.header("Cache-Control", "no-store");
      return c.json(result);
    }),
  );

  app.get("/management-api/reports/modelo-303", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const year = requireYear(c.req.query("year"));
      const { period, token } = requireLiquidationPeriod(c.req.query("period"));
      const declarationType = requireDeclarationType(c.req.query("declarationType"));

      const record = await gated(sessionId, REPORT_EXPORT_PERMISSION, async (tx) => {
        const issuer = await readTaxpayer(tx);
        /* v8 ignore start */
        if (issuer === null) {
          throw new Error("report-api: no taxpayer row");
        }
        /* v8 ignore stop */
        const vatReturn = await computeVatReturn(tx, {
          year,
          period,
        });
        const modelo = mapModelo303(vatReturn);
        // The same token parsed above, so the writer's envelope cross-check cannot mismatch the
        // aggregate.
        return toDr303Record(modelo, {
          taxId: issuer.taxId,
          name: issuer.legalName,
          year,
          period: token,
          declarationType,
        });
      });

      // A per-request fiscal document behind auth: never cached, downloaded as an attachment.
      return c.body(new Uint8Array(record), 200, {
        "Content-Type": "text/plain; charset=ISO-8859-1",
        "Content-Disposition": `attachment; filename="modelo-303-${year}-${token}.txt"`,
        "Cache-Control": "no-store",
      });
    }),
  );

  app.get("/management-api/reports/corrections", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const year = requireYear(c.req.query("year"));
      const { period } = requireLiquidationPeriod(c.req.query("period"));
      const { corrections, free, wrong } = await gated(
        sessionId,
        REPORT_EXPORT_PERMISSION,
        async (tx) => ({
          corrections: await computeVatCorrections(tx, { year, period }),
          free: await listFreeItems(tx, await resolveVenueClock(tx, deps.cfg.nodeId), {
            year,
            period,
          }),
          wrong: await readWrongVatRates(tx, { year, period }),
        }),
      );
      return c.body(
        await renderCorrectionsWorkbook(
          corrections,
          free,
          outputLanguage(deps.venueLocale),
          wrong,
          period.kind,
        ),
        200,
        workbookDownloadHeaders(`corrections-${corrections.madeIn}.xlsx`),
      );
    }),
  );

  app.get("/management-api/reports/wrong-vat-rates", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const recordingId = requireBodyUuid(c.req.query("recording"), "recording");
      const blocks = await gated(sessionId, REPORT_EXPORT_PERMISSION, (tx) =>
        readWrongVatRates(tx, { recordingId }),
      );
      if (blocks.length === 0) {
        throw new AppError("management.request_invalid", { field: "recording" });
      }
      return c.body(
        await renderWrongVatRatesWorkbook(blocks, outputLanguage(deps.venueLocale)),
        200,
        workbookDownloadHeaders(`wrong-vat-rates-${blocks[0]!.recordedOn}.xlsx`),
      );
    }),
  );

  // The overview aggregates every node for the venue's CURRENT business day.
  app.get("/management-api/reports/overview", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const result = await gated(sessionId, REPORT_VIEW_PERMISSION, async (tx) => {
        const clock = await resolveVenueClock(tx, deps.cfg.nodeId);
        const businessDay = currentBusinessDay(clock);
        // No `nodeIds`: venue-wide.
        const input = {
          businessDay,
          timeZone: clock.timeZone,
          dayCutover: clock.dayCutover,
          cutoverChanges: clock.cutoverChanges,
        };
        // Awaited in turn, never `Promise.all`: they share one transaction (CLAUDE.md §3).
        const close = await computeDailyClose(tx, input);
        const topSellers = await computeTopSellers(tx, {
          fromBusinessDay: businessDay,
          toBusinessDay: businessDay,
          timeZone: clock.timeZone,
          dayCutover: clock.dayCutover,
          cutoverChanges: clock.cutoverChanges,
          limit: 5,
        });
        const openTables = await countOpenTables(tx);
        const closureSummary = summariseClosures(close);
        return {
          businessDay,
          takings: {
            tenderTotal: close.cash.tenderTotal,
            tipTotal: close.cash.tipTotal,
            grossTotal: close.vat.grossTotal,
          },
          closureSummary,
          departmentTakings: close.departmentTakings,
          counts: close.counts,
          openTables,
          topSellers,
        };
      });
      return c.json(result);
    }),
  );

  // The full daily close and top sellers for ONE explicit business day.
  app.get("/management-api/reports/daily-close", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const businessDay = requirePeriod(c.req.query("businessDay"), "businessDay");
      const download = queryFlag(c.req.query("download"), "download");
      const result = await gated(sessionId, REPORT_VIEW_PERMISSION, async (tx, authority) => {
        const { nodeIds, clock } = await buildReportContext(tx);
        const input = {
          nodeIds,
          businessDay,
          timeZone: clock.timeZone,
          dayCutover: clock.dayCutover,
          cutoverChanges: clock.cutoverChanges,
        };
        const figures = await readDailySalesFigures(tx, input);
        if (download) {
          const locale = await resolveSessionLocale(
            tx,
            sessionId,
            c.req.header("Accept-Language"),
            deps.venueLocale,
          );
          const language = outputLanguage(locale);
          return renderDailyReportText(tx, input, figures, language);
        }
        const { close, cash, topSellers, closureSummary, outsidePayments } = figures;
        return {
          businessDay,
          tipShares:
            deps.workforceEnabled && holds(authority, REPORT_EXPORT_PERMISSION)
              ? await namedTipShares(tx, input, businessDay, holds(authority, "workforce.correct"))
              : undefined,
          vat: close.vat,
          cash,
          outsidePayments,
          overpaid: await overpaidReport(tx, clock, businessDay),
          timeZone: clock.timeZone,
          closureSummary,
          departmentTakings: close.departmentTakings,
          counts: close.counts,
          topSellers,
          fromOldBox: close.fromOldBox,
        };
      });
      if (typeof result === "string") {
        return c.text(result, 200, {
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Disposition": `attachment; filename="daily-report-${businessDay}.txt"`,
          "Cache-Control": "no-store",
        });
      }
      return c.json(result);
    }),
  );

  // VAT summary and top sellers over an inclusive business-day range.
  app.get("/management-api/reports/period", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const { from, to } = requireRange(c.req.query("from"), c.req.query("to"));
      const result = await gated(sessionId, REPORT_VIEW_PERMISSION, async (tx, authority) => {
        const { nodeIds, clock } = await buildReportContext(tx);
        const common = {
          nodeIds,
          fromBusinessDay: from,
          toBusinessDay: to,
          timeZone: clock.timeZone,
          dayCutover: clock.dayCutover,
          cutoverChanges: clock.cutoverChanges,
        };
        // Sequential, not Promise.all: both reads share ONE transaction (see the overview route).
        const vat = await computeVatSummaryForPeriod(tx, common);
        const topSellers = await computeTopSellers(tx, { ...common, limit: 10 });
        const tipShares =
          deps.workforceEnabled && holds(authority, REPORT_EXPORT_PERMISSION)
            ? await namedTipShares(
                tx,
                { ...common, businessDay: from },
                to,
                holds(authority, "workforce.correct"),
              )
            : undefined;
        return {
          from,
          to,
          vat,
          topSellers,
          tipShares,
          overpaid: await overpaidReport(tx, clock, from, to),
        };
      });
      return c.json(result);
    }),
  );

  app.post("/management-api/reports/accountant-export", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const { from, to } = requireRange(c.req.query("from"), c.req.query("to"));
      const { data, payroll } = await withTransaction(deps.db, async (tx) => {
        const { authorizedBy, authority } = await authorizeManager(tx, {
          managementSessionId: sessionId,
          permission: REPORT_EXPORT_PERMISSION,
        });
        const data = await listAccountantExport(tx, { from, to });
        let payroll;
        if (deps.workforceEnabled) {
          const { nodeIds, clock } = await buildReportContext(tx);
          payroll = await accountantPayroll(
            tx,
            authority,
            from,
            to,
            outputLanguage(deps.venueLocale),
            deps.now?.() ?? new Date(),
          );
          data.tips = await accountantTips(
            tx,
            { ...clock, nodeIds, businessDay: from },
            to,
            outputLanguage(deps.venueLocale),
          );
        }
        await recordActivity(tx, {
          kind: "accountant_export.downloaded",
          subjectId: "accountant-export",
          personId: authorizedBy,
          data: { from, to, invoices: data.invoices.length, purchases: data.purchases.length },
        });
        return { data, payroll };
      });
      data.payroll = await payroll?.();
      return c.body(
        await renderAccountantWorkbook(data, outputLanguage(deps.venueLocale)),
        200,
        workbookDownloadHeaders(`accountant-${from}-${to}.xlsx`),
      );
    }),
  );

  // Sales by reporting category over an inclusive business-day range.
  app.get("/management-api/reports/categories", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const req: CategoryRequest = {
        ...requireRange(c.req.query("from"), c.req.query("to")),
        mode: requireEnum(c.req.query("mode"), "mode", CATEGORY_REPORT_MODES),
        extrasIntoDish: queryFlag(c.req.query("extrasIntoDish"), "extrasIntoDish"),
      };
      const result = await gated(sessionId, REPORT_VIEW_PERMISSION, (tx) =>
        categoryReport(tx, req),
      );
      return c.json(result);
    }),
  );

  app.get("/management-api/reports/drawer-closes", (c) =>
    run(c, log, async () => {
      const session = requireManagementSession(c);
      const { from, to } = requireRange(c.req.query("from"), c.req.query("to"));
      const result = await gated(session, REPORT_VIEW_PERMISSION, async (tx) => {
        const { nodeIds, clock } = await buildReportContext(tx);
        const closes = await listDrawerCloses(tx, nodeIds, {
          startAt: businessDayBounds(clock, from).startAt,
          endAt: businessDayBounds(clock, to).endAt,
        });
        return { timeZone: clock.timeZone, closes };
      });
      return c.json(result);
    }),
  );

  app.post("/management-api/reports/drawer-closes/:closeId/print", (c) =>
    run(c, log, async () => {
      const session = requireManagementSession(c);
      const body = await readJsonBody<Record<string, unknown>>(c);
      const printerId = requireBodyUuid(body.printerId, "printerId");
      const closeId = requireBodyUuid(c.req.param("closeId"), "closeId");
      const job = await gated(session, REPORT_VIEW_PERMISSION, async (tx) => {
        const { nodeIds, clock } = await buildReportContext(tx);
        const close = await readDrawerCloseForPrint(tx, nodeIds, closeId);
        if (close === null) throw new AppError("drawer.close_not_found", {});
        const [printer] = await tx
          .select(receiptRollColumns)
          .from(printers)
          .where(and(eq(printers.id, printerId), activePrinters()));
        if (printer === undefined) throw new AppError("printer.not_found", { id: printerId });
        const locale = await resolveSessionLocale(
          tx,
          session,
          c.req.header("Accept-Language"),
          deps.venueLocale,
        );
        return enqueuePrintJob(
          tx,
          printerId,
          formatDrawerCloseTicket(close, printer, locale, clock.timeZone),
          "drawer_close",
        );
      });
      return c.json(job, 202);
    }),
  );

  // The printers a report may be printed on. The printer settings list needs `hardware.manage`,
  // which a supervisor printing a report does not hold.
  app.get("/management-api/reports/printers", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const rows = await gated(sessionId, REPORT_VIEW_PERMISSION, (tx) =>
        tx
          .select({ id: printers.id, name: printers.name })
          .from(printers)
          .where(activePrinters())
          .orderBy(asc(printers.name), asc(printers.id)),
      );
      return c.json(rows);
    }),
  );

  app.post("/management-api/reports/categories/print", (c) =>
    runCategoryPrint(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<Record<string, unknown>>(c);
      const req: CategoryRequest = {
        ...requireRange(body.from, body.to),
        mode: requireEnum(body.mode, "mode", CATEGORY_REPORT_MODES),
        extrasIntoDish: bodyFlag(body.extrasIntoDish, "extrasIntoDish"),
      };
      const printerId = requireBodyUuid(body.printerId, "printerId");
      const queued = await gated(sessionId, REPORT_VIEW_PERMISSION, async (tx) => {
        const [printer] = await tx
          .select({
            ...receiptRollColumns,
          })
          .from(printers)
          .where(and(eq(printers.id, printerId), activePrinters()));
        if (printer === undefined) throw new AppError("printer.not_found", { id: printerId });
        const report = await categoryReport(tx, req);
        const locale = await resolveSessionLocale(
          tx,
          sessionId,
          c.req.header("Accept-Language"),
          deps.venueLocale,
        );
        const { from, to, extrasIntoDish } = req;
        const input = { from, to, extrasIntoDish, report, locale };
        const reprintDocument: PrintJobDocument = { version: 1, builder: "category_sales", input };
        const payload = formatCategorySalesPage({ ...input, printer });
        return enqueuePrintJob(tx, printerId, payload, "report", { reprintDocument });
      });
      return c.json(queued, 202);
    }),
  );

  // The venue's open kitchen orders whose worst unserved line is overdue, worst first. A live
  // snapshot.
  app.get("/management-api/reports/overdue-orders", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const orders = await gated(sessionId, REPORT_VIEW_PERMISSION, (tx) =>
        computeOverdueOrders(tx),
      );
      return c.json({ orders });
    }),
  );
}
