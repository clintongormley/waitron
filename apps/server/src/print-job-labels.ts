import { eq, inArray, sql } from "drizzle-orm";
import {
  invoiceSeries,
  kitchenPrintJobs,
  printJobs,
  readPlacedOrders,
  sales,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { formatInvoiceNumber } from "@waitron/core";
import { partyTablesName } from "@waitron/shared";
import { cancellingIds } from "./corrective-to-zero.js";
import { receiptCreditSql } from "./find-bill-transactions.js";
import { invoiceTypeSql } from "./invoice-typing.js";

type Job = Pick<
  typeof printJobs.$inferSelect,
  "id" | "kind" | "pageDocument" | "saleId" | "tenderRefundId" | "resendOf" | "printoutKind"
>;

async function kitchenLabels(tx: Transaction, jobIds: readonly string[]) {
  const grouped = new Map<
    string,
    { kind: "kitchen_notice" | "kitchen_ticket"; names: Set<string> }
  >();
  if (jobIds.length === 0) return grouped;
  const links = await tx
    .select({
      jobId: kitchenPrintJobs.printJobId,
      orderId: kitchenPrintJobs.workingOrderId,
      correction: kitchenPrintJobs.correctionSlip,
      savedLabel: workingOrders.label,
    })
    .from(kitchenPrintJobs)
    .innerJoin(workingOrders, eq(workingOrders.id, kitchenPrintJobs.workingOrderId))
    .where(
      inArray(
        kitchenPrintJobs.printJobId,
        sql`(select value from json_each(${JSON.stringify(jobIds)}))`,
      ),
    )
    .orderBy(workingOrders.orderNumber, workingOrders.id);
  const placed = await readPlacedOrders(tx, [...new Set(links.map((link) => link.orderId))]);
  for (const link of links) {
    const label = grouped.get(link.jobId) ?? {
      kind: link.correction ? "kitchen_notice" : "kitchen_ticket",
      names: new Set<string>(),
    };
    const place = placed.get(link.orderId)!.places;
    for (const name of place.names.length > 0
      ? place.names
      : [link.savedLabel ?? `#${place.orderNumber}`]) {
      label.names.add(name);
    }
    grouped.set(link.jobId, label);
  }
  return grouped;
}

export async function readPrintJobLabels(tx: Transaction, jobs: readonly Job[]) {
  const saleIds = new Set<string>();
  const kitchenIds = new Set<string>();
  for (const job of jobs) {
    if (job.saleId !== null) saleIds.add(job.saleId);
    else if (job.kind === "document" && job.tenderRefundId === null && job.printoutKind === null)
      kitchenIds.add(job.resendOf ?? job.id);
  }
  const documents =
    saleIds.size === 0
      ? []
      : await tx
          .select({
            id: sales.id,
            type: invoiceTypeSql(),
            replacesOriginal: sales.replacesOriginal,
            receiptCredit: sql<boolean>`${receiptCreditSql(sql`${sales}`)}`.mapWith(Boolean),
            number: sales.invoiceNumber,
            series: invoiceSeries.code,
            place: workingOrders.label,
          })
          .from(sales)
          .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
          .leftJoin(workingOrders, eq(workingOrders.id, sales.workingOrderId))
          .where(
            inArray(sales.id, sql`(select value from json_each(${JSON.stringify([...saleIds])}))`),
          );
  const bySale = new Map(documents.map((document) => [document.id, document]));
  const cancellations = await cancellingIds(
    tx,
    documents.filter((document) => document.type.startsWith("R")).map((document) => document.id),
  );
  const kitchen = await kitchenLabels(tx, [...kitchenIds]);
  return (job: Job) => {
    if (job.kind === "drawer") return { kind: "cash_drawer" };
    if (job.tenderRefundId !== null) return { kind: "refund_receipt" };
    const document = job.saleId === null ? undefined : bySale.get(job.saleId);
    if (document !== undefined) {
      if (job.pageDocument !== "receipt" && document.receiptCredit)
        return {
          kind: "receipt_credit",
          detail: formatInvoiceNumber(document.series, document.number),
        };
      if (job.pageDocument === "receipt" || document.type === "F2") {
        return {
          kind: job.pageDocument === "receipt" ? "a4_receipt" : "receipt",
          detail: document.place ?? undefined,
        };
      }
      const kind =
        document.type === "F1"
          ? "full_invoice"
          : `${document.replacesOriginal ? "replacement" : cancellations.has(document.id) ? "cancellation" : "corrective"}_${document.type === "R5" ? "receipt" : "invoice"}`;
      return { kind, detail: formatInvoiceNumber(document.series, document.number) };
    }
    const ticket = kitchen.get(job.resendOf ?? job.id);
    if (ticket !== undefined)
      return { kind: ticket.kind, detail: partyTablesName([...ticket.names]) };
    return job.printoutKind === null ? undefined : { kind: job.printoutKind };
  };
}
