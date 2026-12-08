import { eq } from "drizzle-orm";
import { recordCustomerReissue } from "@waitron/core";
import { readLiveSeriesIdTx, sales, type Transaction } from "@waitron/db";
import { prepareIssueClock } from "@waitron/fiscal";
import type { AuthzInput } from "@waitron/identity";
import { seriesId as brandSeriesId } from "@waitron/shared";
import {
  readShownCorrectiveDelivery,
  reissueRequestKey,
  sendFiledCorrective,
  sendFiledInvoice,
  storedCorrectiveDelivery,
  type CorrectiveDelivery,
} from "./corrective-delivery.js";
import type {
  CustomerChangeDeps,
  CustomerChangeFiled,
  CustomerChangeIds,
} from "./customer-change.js";
import type { InvoiceRecipient } from "./invoice-selection.js";
import { filedOrCurrentOperationDescription } from "./sale-operation-description.js";
import type { DeviceRequestConfig } from "./trading-context.js";

/**
 * Moves the full invoice `ids.saleId` to `ask.recipient` (`recordCustomerReissue`): the credit goes
 * the way the give-back form would show (`readShownCorrectiveDelivery`); the new invoice the way
 * staff chose in `ask.delivery`, else the way the form would show for the credit when that way
 * prints, else the way the form would show with no email, since the address the original went to is the old customer's. A way marked
 * `byDefault` is no choice of staff's, as it may be the old customer's address. Each document that
 * does not go out is recorded unsent (`sendFiledInvoice`).
 */
export async function moveToCustomer(
  tx: Transaction,
  deps: CustomerChangeDeps,
  cfg: DeviceRequestConfig,
  ids: CustomerChangeIds,
  ask: { recipient: InvoiceRecipient; delivery?: CorrectiveDelivery },
  actor: { personId: string; authz: AuthzInput },
): Promise<CustomerChangeFiled> {
  // Read before the move, which makes the new invoice the target these reads follow.
  const shown = await readShownCorrectiveDelivery(tx, deps, cfg, ids.contactId);
  const delivery = await storedCorrectiveDelivery(tx, cfg, ids.contactId, shown);
  const invoiceWay = await storedCorrectiveDelivery(
    tx,
    cfg,
    ids.contactId,
    (ask.delivery?.byDefault === true ? undefined : ask.delivery) ??
      (shown?.medium === "email"
        ? await readShownCorrectiveDelivery(
            tx,
            { invoiceEmailAvailable: () => Promise.resolve(false) },
            cfg,
            ids.contactId,
          )
        : shown),
  );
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
  await sendFiledInvoice(
    tx,
    deps,
    cfg,
    {
      operation: "deliverReissue",
      requestKey: reissueRequestKey(invoiceSaleId),
      personId: actor.personId,
    },
    invoiceSaleId,
    invoiceWay ?? undefined,
  );
  return { correctiveSaleId: creditSaleId, delivery, invoiceSaleId };
}
