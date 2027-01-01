import "./errors.js";
import type { Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { readReceiptLanguage } from "@waitron/menu";
import { and, eq, or } from "drizzle-orm";
import {
  a4HoldCodes,
  invoiceDeliveries,
  isA4Printer,
  printers,
  printJobs,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import { AppError } from "@waitron/shared";
import {
  createErrorBoundary,
  readRawJsonBody,
  requireEnum,
  requireUuidParam,
} from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import { asObject } from "./bill-payments-api.js";
import { requireAgent } from "./print-agent-session.js";
import { expireInvoiceDeliveryClaims, type InvoiceDeliveryClaim } from "./invoice-delivery.js";
import {
  claimInvoicePagePrint,
  renewInvoicePagePrint,
  reportInvoicePagePrint,
  type A4DeliveryOutcome,
} from "./invoice-page-print.js";
import { renderInvoicePdf } from "./invoice-pdf.js";
import { renderInvoiceRaster } from "./invoice-raster.js";
import { encodeInvoiceRaster } from "./invoice-raster-encode.js";
import type { ReceiptDocumentInput } from "./receipt-document.js";
import type { ReceiptQrText } from "@waitron/fiscal";
import type { PageTestPages } from "./page-test-pages.js";
import { sampleDocument } from "./sample-receipt.js";

import { pagePrinterColumns, type PagePrinter } from "./page-printers.js";

export type PageFormat = PagePrinter["documentFormat"];

export type RenderInvoicePage = (
  document: ReceiptDocumentInput,
  format: PageFormat,
  resolutionDpi: number,
) => Promise<Buffer>;

export interface PagePrintApiDeps {
  db: Database;
  readInvoiceDocument: (tx: Transaction, saleId: string) => Promise<ReceiptDocumentInput>;
  /** Tests hold a render here; production renders with {@link renderInvoicePage}. */
  render?: RenderInvoicePage;
  /** Shared with the management route that requests them. */
  testPages: PageTestPages;
  receiptQrText?: ReceiptQrText;
  now?: () => Date;
}

const STATUS: Record<string, ContentfulStatusCode> = {
  "agent.unauthorized": 401,
  "invoice_delivery.claim_lost": 409,
  "management.request_invalid": 400,
  "shared.invalid_id": 400,
};

const run = createErrorBoundary(STATUS, "print.failed");

export const renderInvoicePage: RenderInvoicePage = async (document, format, resolutionDpi) => {
  if (format === "application/pdf") return renderInvoicePdf(document);
  if (resolutionDpi !== 300 && resolutionDpi !== 600) {
    throw new RangeError("An invoice raster is drawn at 300 or 600 dpi");
  }
  return encodeInvoiceRaster(
    await renderInvoiceRaster(document, resolutionDpi),
    format === "image/pwg-raster" ? "pwg" : "apple",
  );
};

type PageClaim = { id: string; holder: string };

function testPageClaim({ id, holder }: PageClaim): InvoiceDeliveryClaim {
  return { deliveryId: id, generation: 1, holder };
}

async function heldPage(tx: Transaction, { id, holder }: PageClaim) {
  const [job] = await tx
    .select({
      page: printJobs.pageDocument,
      status: printJobs.status,
      error: printJobs.lastError,
      failureAt: printJobs.lastDeliveryFailureAt,
      delivery: { deliveryId: invoiceDeliveries.id, generation: invoiceDeliveries.generation },
    })
    .from(printJobs)
    .leftJoin(
      invoiceDeliveries,
      and(eq(invoiceDeliveries.medium, "a4"), eq(invoiceDeliveries.printJobId, printJobs.id)),
    )
    .where(and(eq(printJobs.kind, "a4"), eq(printJobs.id, id), eq(printJobs.claimedBy, holder)));
  if (job?.page === "test_page") return { jobId: id, holder, ...job };
  if (!job?.delivery) throw new AppError("invoice_delivery.claim_lost", {});
  return { ...job.delivery, holder };
}

/** What an agent may report; `printer_disabled` and `switched` are the server's own. */
const AGENT_FAILURES = {
  failed: ["printer_refused", "printer_unreachable", "document_unavailable"],
  unknown: ["printer_aborted", "timeout"],
} as const;

function readOutcome(body: Record<string, unknown>): A4DeliveryOutcome {
  const status = requireEnum(body.status, "status", ["sent", "failed", "unknown"] as const);
  if (status === "sent") {
    if (body.failureCode !== undefined) {
      throw new AppError("management.request_invalid", { field: "failureCode" });
    }
    return { status };
  }
  return {
    status,
    failureCode: requireEnum(body.failureCode, "failureCode", AGENT_FAILURES[status]),
  };
}

function readHold(body: Record<string, unknown>) {
  return body.hold === undefined || body.hold === null
    ? null
    : requireEnum(body.hold, "hold", a4HoldCodes);
}

export function mountPagePrintApi(app: Hono, deps: PagePrintApiDeps, log: Logger): void {
  const render = deps.render ?? renderInvoicePage;
  const now = () => deps.now?.() ?? new Date();
  const claimFrom = async (c: Context) => {
    const { agentId } = await requireAgent({ db: deps.db }, c);
    const id = requireUuidParam(c.req.param("id")!, "PrintJobId");
    const body = asObject(await readRawJsonBody<unknown>(c));
    return { claim: { id, holder: agentId }, body };
  };

  app.post("/print-api/agent/page-jobs/claim", (c) =>
    run(c, log, async () => {
      const { agentId } = await requireAgent({ db: deps.db }, c);
      const at = now();
      // The test page is claimed inside the transaction too, so an overlapping claim sees it.
      const job = await withTransaction(deps.db, async (tx) => {
        const { job: invoice, busyPrinterIds } = await claimInvoicePagePrint(
          tx,
          agentId,
          { exceptPrinterIds: deps.testPages.printingOn() },
          at,
        );
        if (invoice !== undefined || !deps.testPages.anyWaiting()) return invoice;
        const offices = (await tx
          .select(pagePrinterColumns)
          .from(printers)
          .where(isA4Printer())) as PagePrinter[];
        const page = deps.testPages.claim(agentId, offices, busyPrinterIds);
        if (page === undefined) return undefined;
        return { page, printer: offices.find(({ id }) => id === page.pagePrinterId)! };
      });
      if (job === undefined) return c.body(null, 204);
      if ("page" in job) {
        const { page, printer } = job;
        return c.json({
          id: page.id,
          printer: {
            id: printer.id,
            host: printer.host,
            port: printer.port,
            resourcePath: printer.resourcePath,
            documentFormat: printer.documentFormat,
            media: printer.media,
            resolutionDpi: printer.resolutionDpi,
          },
        });
      }
      return c.json({
        id: job.jobId,
        printer: job.printer,
      });
    }),
  );

  app.post("/print-api/agent/page-jobs/:id/document", (c) =>
    run(c, log, async () => {
      const { claim } = await claimFrom(c);
      if (deps.testPages.knows(claim.id)) {
        const held = deps.testPages.printing(testPageClaim(claim));
        if (held === undefined) throw new AppError("invoice_delivery.claim_lost", {});
        const bytes = await render(
          sampleDocument(deps.receiptQrText, held.receiptLocale),
          held.format,
          held.resolutionDpi,
        );
        return c.body(new Uint8Array(bytes), 200, {
          "content-type": held.format,
          "cache-control": "no-store",
        });
      }
      const at = now();
      const read = await withTransaction(deps.db, async (tx) => {
        await expireInvoiceDeliveryClaims(tx, at);
        const [current] = await tx
          .select({
            page: printJobs.pageDocument,
            saleId: invoiceDeliveries.saleId,
            designation: invoiceDeliveries.designation,
            format: printers.documentFormat,
            resolutionDpi: printers.resolutionDpi,
          })
          .from(printJobs)
          .leftJoin(invoiceDeliveries, eq(printJobs.id, invoiceDeliveries.printJobId))
          .innerJoin(printers, and(isA4Printer(), eq(printers.id, printJobs.printerId)))
          .where(
            and(
              or(
                eq(printJobs.pageDocument, "test_page"),
                and(eq(invoiceDeliveries.medium, "a4"), eq(invoiceDeliveries.status, "sending")),
              ),
              eq(printJobs.id, claim.id),
              eq(printJobs.kind, "a4"),
              eq(printJobs.status, "printing"),
              eq(printJobs.claimedBy, claim.holder),
            ),
          );
        if (current === undefined) return undefined;
        return {
          format: current.format!,
          resolutionDpi: current.resolutionDpi!,
          document:
            current.page === "test_page"
              ? sampleDocument(deps.receiptQrText, (await readReceiptLanguage(tx)).locale)
              : {
                  ...(await deps.readInvoiceDocument(tx, current.saleId!)),
                  duplicate: current.designation === "duplicate",
                },
        };
      });
      if (read === undefined) throw new AppError("invoice_delivery.claim_lost", {});
      const bytes = await render(read.document, read.format, read.resolutionDpi);
      return c.body(new Uint8Array(bytes), 200, {
        "content-type": read.format,
        "cache-control": "no-store",
      });
    }),
  );

  app.post("/print-api/agent/page-jobs/:id/renew", (c) =>
    run(c, log, async () => {
      const { claim, body } = await claimFrom(c);
      const hold = readHold(body);
      if (deps.testPages.knows(claim.id)) {
        if (!deps.testPages.renew(testPageClaim(claim), hold)) {
          throw new AppError("invoice_delivery.claim_lost", {});
        }
        return c.body(null, 204);
      }
      const at = now();
      const renewed = await withTransaction(deps.db, async (tx) =>
        renewInvoicePagePrint(tx, await heldPage(tx, claim), hold, at),
      );
      if (renewed === "lost") throw new AppError("invoice_delivery.claim_lost", {});
      return c.body(null, 204);
    }),
  );

  app.post("/print-api/agent/page-jobs/:id/result", (c) =>
    run(c, log, async () => {
      const { claim, body } = await claimFrom(c);
      const outcome = readOutcome(body);
      if (deps.testPages.knows(claim.id)) {
        if (!deps.testPages.report(testPageClaim(claim), outcome)) {
          throw new AppError("invoice_delivery.claim_lost", {});
        }
        return c.body(null, 204);
      }
      const reported = await withTransaction(deps.db, async (tx) =>
        reportInvoicePagePrint(tx, await heldPage(tx, claim), outcome, now()),
      );
      if (!reported.updated && !reported.historical && !reported.repeated) {
        throw new AppError("invoice_delivery.claim_lost", {});
      }
      return c.body(null, 204);
    }),
  );
}
