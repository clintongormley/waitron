import { and, asc, eq, inArray, isNotNull, notInArray, or, sql } from "drizzle-orm";
import {
  invoiceDeliveries,
  isA4Printer,
  printers,
  printJobs,
  type A4FailureCode,
  type A4HoldCode,
  type Transaction,
} from "@waitron/db";
import {
  a4DeliveryClaim,
  claimA4Job,
  claimInvoiceDelivery,
  queuedA4Print,
  endA4PrintJobs,
  expireInvoiceDeliveryClaims,
  reportInvoiceDelivery,
  recordPrintResult,
  type InvoiceDeliveryClaim,
} from "./invoice-delivery.js";

import { pagePrinterColumns, type PagePrinter } from "./page-printers.js";

export type A4DeliveryOutcome =
  { status: "sent" } | { status: "failed" | "unknown"; failureCode: A4FailureCode };

export type PagePrintJob = {
  jobId: string;
  claim: InvoiceDeliveryClaim;
  saleId: string;
  designation: "original" | "duplicate";
  printer: {
    id: string;
    host: string;
    port: number;
    resourcePath: string;
    documentFormat: PagePrinter["documentFormat"];
    media: PagePrinter["media"];
    resolutionDpi: number;
  };
};

type SampleJob = Pick<PagePrintJob, "jobId" | "printer">;

export async function claimInvoicePagePrint(
  tx: Transaction,
  agentId: string,
  ctx: { exceptPrinterIds?: readonly string[] },
  now = new Date(),
): Promise<{ job: PagePrintJob | SampleJob | undefined; busyPrinterIds: string[] }> {
  // After the expiry, so a lapsed claim frees its printer on this same call.
  await expireInvoiceDeliveryClaims(tx, now);
  const busyPrinterIds = (
    await tx
      .selectDistinct({ id: printers.id })
      .from(printJobs)
      .innerJoin(printers, and(isA4Printer(), eq(printers.id, printJobs.printerId)))
      .where(and(eq(printJobs.kind, "a4"), eq(printJobs.status, "printing")))
  ).map(({ id }) => id);
  const skipped = [...busyPrinterIds, ...(ctx.exceptPrinterIds ?? [])];
  const queued = queuedA4Print();
  const disabled = await tx
    .select({ printJobId: printJobs.id })
    .from(printJobs)
    .innerJoin(printers, and(isA4Printer(), eq(printers.id, printJobs.printerId)))
    .where(and(queued, eq(printers.active, false)));
  if (disabled.length > 0) {
    await tx
      .update(invoiceDeliveries)
      .set({ status: "failed", failureCode: "printer_disabled" })
      .where(
        and(
          eq(invoiceDeliveries.status, "queued"),
          inArray(
            invoiceDeliveries.printJobId,
            disabled.map((job) => job.printJobId),
          ),
        ),
      );
    await endA4PrintJobs(tx, disabled, "printer_disabled");
  }
  const [next] = await tx
    .select({ jobId: printJobs.id, delivery: invoiceDeliveries, printer: pagePrinterColumns })
    .from(printJobs)
    .leftJoin(invoiceDeliveries, eq(invoiceDeliveries.printJobId, printJobs.id))
    .innerJoin(printers, and(isA4Printer(), eq(printers.id, printJobs.printerId)))
    .where(
      and(
        queued,
        or(eq(printJobs.pageDocument, "test_page"), eq(invoiceDeliveries.status, "queued")),
        eq(printers.agentId, agentId),
        eq(printers.active, true),
        skipped.length === 0 ? undefined : notInArray(printers.id, skipped),
      ),
    )
    .orderBy(
      asc(eq(printJobs.pageDocument, "test_page")),
      asc(printJobs.createdAt),
      sql`${printJobs}.rowid`,
    )
    .limit(1);
  if (next === undefined) return { job: undefined, busyPrinterIds };
  const printer = next.printer as PagePrinter;
  const job = {
    jobId: next.jobId,
    printer: {
      id: printer.id,
      host: printer.host,
      port: printer.port,
      resourcePath: printer.resourcePath,
      documentFormat: printer.documentFormat,
      media: printer.media,
      resolutionDpi: printer.resolutionDpi,
    },
  };
  if (!next.delivery) {
    await claimA4Job(tx, next.jobId, agentId, now);
    return { job, busyPrinterIds };
  }
  const claim = await claimInvoiceDelivery(tx, next.delivery.id, agentId, now);
  return {
    job: {
      ...job,
      claim: claim!,
      saleId: next.delivery.saleId,
      designation: next.delivery.designation,
    },
    busyPrinterIds,
  };
}

type HeldSample = {
  jobId: string;
  holder: string;
  status: string;
  error: string | null;
  failureAt: string | null;
};

/**
 * Moves the lease forward for the current holder of a claim still being sent, and records what the
 * printer is holding the job for, or `null` when it is not holding it.
 */
export async function renewInvoicePagePrint(
  tx: Transaction,
  claim: InvoiceDeliveryClaim | HeldSample,
  hold: A4HoldCode | null,
  now = new Date(),
): Promise<"renewed" | "lost"> {
  await expireInvoiceDeliveryClaims(tx, now);
  const activeClaim =
    "jobId" in claim
      ? eq(printJobs.id, claim.jobId)
      : inArray(
          printJobs.id,
          tx
            .select({ id: invoiceDeliveries.printJobId })
            .from(invoiceDeliveries)
            .where(and(a4DeliveryClaim(claim), eq(invoiceDeliveries.status, "sending"))),
        );
  const renewed = await tx
    .update(printJobs)
    .set({ claimedAt: now.toISOString(), printerHold: hold })
    .where(and(eq(printJobs.status, "printing"), activeClaim))
    .returning({ id: printJobs.id });
  return renewed.length === 0 ? "lost" : "renewed";
}

/**
 * `repeated`: the claim matches its row, whose report is already recorded, so this one changes
 * nothing whatever it says.
 */
export async function reportInvoicePagePrint(
  tx: Transaction,
  claim: InvoiceDeliveryClaim | HeldSample,
  outcome: A4DeliveryOutcome,
  now = new Date(),
): Promise<{ updated: boolean; historical: boolean; repeated: boolean }> {
  if ("jobId" in claim) {
    const lateSuccess =
      outcome.status === "sent" &&
      claim.failureAt === null &&
      (claim.error === "timeout" || claim.error === "restart");
    const updated = claim.status === "printing" || lateSuccess;
    if (updated) {
      await recordPrintResult(
        tx,
        claim.jobId,
        claim.holder,
        outcome.status === "sent" ? outcome : { ...outcome, status: "failed" },
        now,
        true,
      );
    }
    return { updated, historical: false, repeated: !updated };
  }
  const [delivery] = await tx
    .select({ medium: invoiceDeliveries.medium })
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.id, claim.deliveryId));
  if (delivery?.medium !== "a4") return { updated: false, historical: false, repeated: false };
  await expireInvoiceDeliveryClaims(tx, now);
  const result = await reportInvoiceDelivery(tx, claim, outcome, now);
  if (result.updated || result.historical) return { ...result, repeated: false };
  const [reported] = await tx
    .select({ id: invoiceDeliveries.id })
    .from(invoiceDeliveries)
    .where(and(a4DeliveryClaim(claim), isNotNull(invoiceDeliveries.reportedAt)));
  return { updated: false, historical: false, repeated: reported !== undefined };
}
