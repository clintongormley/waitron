import { eq } from "drizzle-orm";
import { recordCustomerReissue } from "@waitron/core";
import { readLiveSeriesIdTx, sales, type Transaction } from "@waitron/db";
import { prepareIssueClock } from "@waitron/fiscal";
import type { AuthzInput } from "@waitron/identity";
import { seriesId as brandSeriesId, type SaleId } from "@waitron/shared";
import {
  offeredInvoicePrinter,
  readShownCorrectiveDelivery,
  sendFiledCorrective,
  storedCorrectiveDelivery,
  type CorrectiveDelivery,
} from "./corrective-delivery.js";
import type {
  CustomerChangeDeps,
  CustomerChangeFiled,
  CustomerChangeIds,
} from "./customer-change.js";
import { requestEmailDelivery, requestPrintDelivery } from "./invoice-delivery-actions.js";
import type { InvoiceRecipient } from "./invoice-selection.js";
import { optionalDocument } from "./optional-document.js";
import { filedOrCurrentOperationDescription } from "./sale-operation-description.js";
import type { DeviceRequestConfig } from "./trading-context.js";

/**
 * Moves the full invoice `ids.saleId` to `ask.recipient` (`recordCustomerReissue`): the credit goes
 * the way the give-back form would show (`readShownCorrectiveDelivery`), and the new invoice the
 * way `ask.delivery` names, else that same way.
 */
export async function moveToCustomer(
  tx: Transaction,
  deps: CustomerChangeDeps,
  cfg: DeviceRequestConfig,
  ids: CustomerChangeIds,
  ask: { recipient: InvoiceRecipient; delivery?: CorrectiveDelivery },
  actor: { personId: string; authz: AuthzInput },
): Promise<CustomerChangeFiled> {
  const shown = await readShownCorrectiveDelivery(tx, deps, cfg, ids.contactId);
  const delivery = await storedCorrectiveDelivery(tx, cfg, ids.contactId, shown);
  const [original] = await tx
    .select({ locale: sales.locale, invoiceLocales: sales.invoiceLocales })
    .from(sales)
    .where(eq(sales.id, ids.saleId));
  const { address, ...counterparty } = ask.recipient;
  const { creditSaleId, invoiceSaleId } = await recordCustomerReissue(tx, deps.backend, {
    origin: cfg.origin,
    nodeId: cfg.nodeId,
    originalSaleId: ids.saleId,
    counterparty,
    recipientAddress: address,
    fullSeriesId: brandSeriesId(await readLiveSeriesIdTx(tx, cfg.nodeId, "full")),
    correctiveSeriesId: brandSeriesId(await readLiveSeriesIdTx(tx, cfg.nodeId, "full_corrective")),
    authz: actor.authz,
    clock: await prepareIssueClock(tx, cfg, deps.clock),
    operatorId: actor.personId,
    locale: original!.locale,
    invoiceLocales: original!.invoiceLocales,
    operationDescription: await filedOrCurrentOperationDescription(
      tx,
      deps.backend,
      cfg,
      ids.saleId,
    ),
  });
  await sendFiledCorrective(
    tx,
    deps,
    cfg,
    { id: creditSaleId, requestedBy: actor.personId },
    creditSaleId,
    delivery ?? undefined,
  );
  await sendMovedInvoice(tx, deps, cfg, actor.personId, invoiceSaleId, ask.delivery ?? shown);
  return { correctiveSaleId: creditSaleId, delivery, invoiceSaleId };
}

/** Sends the new invoice as Find a bill's delivery would, under request key `reissue:<its id>`; a
 * send that fails leaves the invoice filed and unsent. */
async function sendMovedInvoice(
  tx: Transaction,
  deps: CustomerChangeDeps,
  cfg: DeviceRequestConfig,
  personId: string,
  invoiceSaleId: SaleId,
  delivery: CorrectiveDelivery | null,
): Promise<void> {
  if (delivery === null) return;
  const request = { requestKey: `reissue:${invoiceSaleId}`, personId };
  await optionalDocument(tx, "deliverReissue", invoiceSaleId, () =>
    delivery.medium === "email"
      ? requestEmailDelivery(tx, invoiceSaleId, {
          ...request,
          recipient: delivery.recipient,
          transport: async () => (await deps.invoiceEmailAvailable?.(tx)) === true,
        })
      : requestPrintDelivery(
          tx,
          { backend: deps.backend, cfg },
          { id: invoiceSaleId, workingOrderId: null },
          async () => {
            const printer = await offeredInvoicePrinter(tx, cfg, delivery.printerId);
            return printer === undefined ? [] : [printer];
          },
          { ...request, printerId: delivery.printerId },
        ),
  );
}
