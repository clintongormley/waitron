import type { Hono } from "hono";
import { previewReissue } from "@waitron/core";
import { withTransaction, type Transaction } from "@waitron/db";
import { createErrorBoundary, readRawJsonBody } from "@waitron/server-kit";
import { saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { asObject } from "./bill-payments-api.js";
import { closeReopenedBillsFirst, refuseClosingFirst } from "./bill-reopen-close.js";
import { refuseUnansweredCopiedBill } from "./copied-bill-mark.js";
import { makeFullInvoice } from "./customer-reissue.js";
import { resolveTransactionScope } from "./find-bill-transactions.js";
import { readInvoicePrinterChoices } from "./document-printer-offers.js";
import { checkedInvoiceChoiceDelivery } from "./invoice-choice-delivery.js";
import type { InvoiceDeliveryAttempt } from "./invoice-delivery-status.js";
import { checkedInvoiceRecipient } from "./invoice-selection.js";
import type { Logger } from "./logger.js";
import { requestCfg } from "./request-config.js";
import { readInvoiceNumbers } from "./stored-order-lines.js";
import { pathId } from "./tender-refund-api.js";
import { STATUS } from "./till-api-errors.js";
import { recheckFireSession } from "./till-order-commands.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { requireSession } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { saleDepsOf } from "./working-order-context.js";
import { checkZones } from "./zone-access.js";
import "./errors.js";

export interface FullInvoiceReissueAnswer {
  invoiceSaleId: string;
  invoiceNumber: string;
  creditSaleId: string;
  creditNumber: string;
  /** How the full invoice went; null when nothing was queued. */
  delivery: InvoiceDeliveryAttempt | null;
}

type Session = Awaited<ReturnType<typeof requireSession>>;

/** Make it a full invoice: its preview, which files nothing, and its write. */
export function mountFullInvoiceReissueApi(app: Hono, deps: TillApiDeps, log: Logger): void {
  const run = createErrorBoundary(
    {
      ...STATUS,
      "sale.not_found": 404,
      "sale.reissue_not_admitted": 409,
      "fiscal.credit_not_admitted": 409,
      "invoice.recipient_invalid": 400,
      "fiscal.taxpayer_domicile_missing": 409,
    },
    "full_invoice.failed",
  );

  /** The clock first, so a box waiting for its time reads no sale; then the session, read again
   * inside this transaction; then the receipt's orders, which it answers; then, writing nothing,
   * what would stop a reopened bill closing first ({@link refuseClosingFirst}). The receipt itself is
   * judged after: the write's close can change what it stands at. */
  async function admit(tx: Transaction, session: Session, id: SaleId) {
    await deps.backend.refuseUntilRecordable(tx, deps.clock.now());
    const current = await recheckFireSession(tx, session);
    const { workingOrderIds } = await resolveTransactionScope(tx, id);
    await refuseUnansweredCopiedBill(tx, workingOrderIds);
    await checkZones(
      tx,
      current,
      workingOrderIds.map((orderId) => ({ orderId })),
    );
    await refuseClosingFirst(tx, workingOrderIds, session.personId);
    return workingOrderIds;
  }

  app.post("/api/transactions/:saleId/full-invoice/preview", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const id = brandSaleId(pathId(c.req.param("saleId"), "sale"));
      const result = await withTransaction(deps.db, async (tx) => {
        await admit(tx, session, id);
        const { standing } = await previewReissue(tx, deps.backend, id);
        return {
          number: standing.number,
          total: standing.total,
          lines: standing.lines,
          operationDay: standing.operationDay,
        };
      });
      return c.json(result);
    }),
  );

  app.post("/api/transactions/:saleId/full-invoice", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const cfg = requestCfg(deps.cfg, session);
      const id = brandSaleId(pathId(c.req.param("saleId"), "sale"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const result = await withTransaction(deps.db, async (tx) => {
        const workingOrderIds = await admit(tx, session, id);
        await requireEconomicWrite(tx, cfg, deps.admission);
        const recipient = checkedInvoiceRecipient(deps.backend, body.recipient);
        const delivery = await checkedInvoiceChoiceDelivery(tx, {
          delivery: body.delivery,
          invoiceType: "F1",
          source: { kind: "sale", saleId: id },
          context: {
            personId: session.personId,
            emailAvailable: (await deps.invoiceEmailAvailable?.(tx)) === true,
          },
          printers: async () =>
            (await readInvoicePrinterChoices(tx, cfg.origin)).filter(({ kind }) => kind === "a4"),
        });
        // The credit then credits the receipt as the close leaves it standing.
        await closeReopenedBillsFirst(
          tx,
          saleDepsOf(deps, log),
          cfg,
          workingOrderIds,
          session.personId,
        );
        const { creditSaleId, invoiceSaleId, sent } = await makeFullInvoice(
          tx,
          deps,
          cfg,
          id,
          { recipient, delivery },
          session.personId,
        );
        const numbers = await readInvoiceNumbers(tx, [invoiceSaleId, creditSaleId]);
        return {
          invoiceSaleId,
          invoiceNumber: numbers.get(invoiceSaleId)!,
          creditSaleId,
          creditNumber: numbers.get(creditSaleId)!,
          delivery: sent,
        } satisfies FullInvoiceReissueAnswer;
      });
      return c.json(result);
    }),
  );
}
