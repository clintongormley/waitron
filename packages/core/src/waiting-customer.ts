import "./errors.js";
import { and, eq, inArray } from "drizzle-orm";
import { sales, serviceCommands } from "@waitron/db";
import type { InvoiceCorrectionDelivery, StagedInvoiceDelivery, Transaction } from "@waitron/db";
import type { Counterparty, FiscalBackend } from "@waitron/fiscal";
import { AppError, saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { correctionTargetFor, latestVersionOf } from "./correction-target.js";
import {
  checkedCounterparty,
  customerOfVersion,
  sameStoredCustomer,
  storedCustomerOf,
} from "./counterparty.js";

export const WAITING_CUSTOMER_KIND = "waiting_customer";

/** The `submission_id` of a bill's one row, so a second change replaces the first. */
export const WAITING_CUSTOMER_KEY = "waiting-customer";

/** How staff chose to send what filing issues, as the request that changed the customer takes it:
 * making a receipt a full invoice, or changing a full invoice's customer. */
export type WaitingDelivery =
  | { by: "full_invoice"; way: StagedInvoiceDelivery }
  | { by: "customer_change"; way: InvoiceCorrectionDelivery };

/** The customer a reopened bill's invoice names once the bill closes, as `service_commands` keeps
 * it at `result.value`, under scope `bill`. */
export interface WaitingCustomer {
  /** The bill's `correctionTargetFor` when the customer was changed. */
  invoiceSaleId: SaleId;
  customer: Counterparty & { address: string };
  askedBy: string;
  /** Whoever `sale.rectify` was given by; null when the change asked for no permission. */
  approvedBy: string | null;
  delivery: WaitingDelivery | null;
  /** Whether filing issues a new invoice or corrects the one there is. */
  files: "new" | "corrected";
}

/** Files for the customer waiting on this bill, on the approval given at the change, with nobody
 * signed in. */
export type WaitingApproval = { waitingCustomerOf: string };

/** The customer waiting on each of `billIds` that has one. */
export async function readWaitingCustomers(
  tx: Transaction,
  billIds: readonly string[],
): Promise<Map<string, WaitingCustomer>> {
  if (billIds.length === 0) return new Map();
  const rows = await tx
    .select({ billId: serviceCommands.scopeId, result: serviceCommands.result })
    .from(serviceCommands)
    .where(
      and(
        eq(serviceCommands.scopeKind, "bill"),
        inArray(serviceCommands.scopeId, [...billIds]),
        eq(serviceCommands.submissionId, WAITING_CUSTOMER_KEY),
        eq(serviceCommands.kind, WAITING_CUSTOMER_KIND),
      ),
    );
  return new Map(rows.map(({ billId, result }) => [billId, result.value as WaitingCustomer]));
}

/** Whether `saleId`, filed as a bill reopened from `versionId` closed, names a customer who waited. */
export const namesWaitingCustomer = async (tx: Transaction, versionId: string, saleId: string) =>
  !sameStoredCustomer(
    await customerOfVersion(tx, brandSaleId(versionId)),
    await customerOfVersion(tx, brandSaleId(saleId)),
  );

/** Whether the latest version of `target` names `customer` already, as filing it would store them. */
export async function namesAlready(
  tx: Transaction,
  backend: FiscalBackend,
  target: SaleId,
  customer: WaitingCustomer["customer"],
): Promise<boolean> {
  return sameStoredCustomer(
    storedCustomerOf(checkedCounterparty(backend, customer), customer.address),
    await customerOfVersion(tx, await latestVersionOf(tx, target)),
  );
}

/**
 * Whoever approved the change of customer waiting on `billId`, whose permission was asked then and
 * is not asked again. Refuses `sale.waiting_customer_invalid` unless the customer waiting there is
 * `counterparty` at `address`, for `target`, and `target` is the correction target of the bill's own
 * sale; and `authorization.not_permitted` when nobody approved it.
 */
export async function authorizeWaitingCustomer(
  tx: Transaction,
  args: {
    billId: string;
    /** Already a correction target (`correctionTargetFor`). */
    target: SaleId;
    counterparty: Counterparty;
    address: string;
  },
): Promise<{ authorizedBy: string }> {
  const { billId, target, counterparty, address } = args;
  const waiting = (await readWaitingCustomers(tx, [billId])).get(billId);
  const [own] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, billId));
  if (
    waiting === undefined ||
    own === undefined ||
    (await correctionTargetFor(tx, brandSaleId(own.id))) !== target ||
    waiting.invoiceSaleId !== target ||
    !sameStoredCustomer(
      storedCustomerOf(counterparty, address),
      storedCustomerOf(waiting.customer, waiting.customer.address),
    )
  )
    throw new AppError("sale.waiting_customer_invalid", { workingOrderId: billId });
  if (waiting.approvedBy === null)
    throw new AppError("authorization.not_permitted", { permission: "sale.rectify" });
  return { authorizedBy: waiting.approvedBy };
}
