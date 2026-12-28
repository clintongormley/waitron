import type { TillApi } from "./api/client.js";
import type { FullInvoicePreview } from "./api/full-invoice-reissue-api.js";
import type { InvoiceDeliveryOptions } from "./api/invoice-delivery-api.js";
import type { CustomerChangeFlow } from "./customer-change-flow.js";
import { madeEarlier, type FullInvoiceReissueFlow } from "./full-invoice-reissue-flow.js";
import { readInvoiceDeliveryOptions } from "./screens/invoice-details-view.js";
import type { CustomerChangeOpen } from "./screens/till-receipt-customer-change.js";
import type { FullInvoiceOpen } from "./screens/till-receipt-full-invoice.js";

/** The screen showing a reopened bill, which its Change opened from and goes back to. */
export interface BillOrigin {
  readonly backLabel: string;
  readonly billName: string;
  /** Where the full invoice's details stand over it. */
  panel(): { panelInset: number; overPay: boolean };
  /** Greys the bill's buttons while `run` runs and the bill is then read again. */
  hold(run: () => Promise<unknown>): Promise<void>;
  /** Hands focus back to Change, or near it once the bill has a receipt. */
  focus(): void;
}

/** What Change opens on a reopened bill: its invoice's customer, or the full invoice waiting for its
 * receipt. */
export type BillCustomer =
  | { kind: "change"; open: CustomerChangeOpen }
  | { kind: "full"; open: FullInvoiceOpen; options: InvoiceDeliveryOptions | null };

/** Reads who the reopened bill's invoice is to, now or once it closes. Throws the box's refusal, or
 * `bill.changed` when the bill is no longer reopened. */
export async function readBillCustomer(
  api: TillApi,
  billId: string,
  signal: AbortSignal,
): Promise<BillCustomer> {
  const { saleId } = await api.getFindBill(billId, { signal });
  if (saleId === undefined) throw { code: "bill.changed" };
  let invoice = saleId;
  let view = await api.readCustomerChange(saleId, { signal });
  if (view.customer === null) {
    const receipt = await previewOrInvoice(api, saleId, signal);
    if (typeof receipt !== "string") {
      if (!receipt.reopened) throw { code: "bill.changed" };
      const { reopened, waiting } = receipt;
      const options = await readInvoiceDeliveryOptions(api, billId);
      return { kind: "full", open: { saleId, reopened, waiting }, options };
    }
    invoice = receipt;
    view = await api.readCustomerChange(invoice, { signal });
  }
  if (!view.offered) throw view.refusal ?? { code: "bill.changed" };
  if (!view.reopened) throw { code: "bill.changed" };
  return { kind: "change", open: { saleId: invoice, view } };
}

/** The receipt's preview, or the full invoice an earlier close made from it. */
async function previewOrInvoice(
  api: TillApi,
  saleId: string,
  signal: AbortSignal,
): Promise<FullInvoicePreview | string> {
  try {
    return await api.previewFullInvoice(saleId, { signal });
  } catch (error) {
    const invoice = madeEarlier(error);
    if (invoice === undefined) throw error;
    return invoice;
  }
}

export function openBillCustomer(
  flows: { customerChange(): CustomerChangeFlow; fullInvoice(): FullInvoiceReissueFlow },
  found: BillCustomer,
  origin: BillOrigin,
): void {
  if (found.kind === "change") flows.customerChange().start(found.open, origin);
  else flows.fullInvoice().startOnBill(found.open, found.options, origin);
}
