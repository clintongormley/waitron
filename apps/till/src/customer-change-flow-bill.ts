import type { TillApi } from "./api/client.js";
import type { CustomerChangeFlow } from "./customer-change-flow.js";
import { madeEarlier, type FullInvoiceReissueFlow } from "./full-invoice-reissue-flow.js";
import { readInvoiceDeliveryOptions } from "./screens/invoice-details-view.js";

/** The screen showing a reopened bill, which its Change opened from and goes back to. */
export interface BillOrigin {
  readonly backLabel: string;
  readonly billName: string;
  /** Where what Change opens stands over it. */
  panel(): { panelInset: number; overPay: boolean };
  /** Greys the bill's buttons while `run` runs and the bill is then read again. */
  hold(run: () => Promise<unknown>): Promise<void>;
  /** Hands focus back to Change, or near it once the bill has a receipt. */
  focus(): void;
}

interface Flows {
  customerChange(): CustomerChangeFlow;
  fullInvoice(): FullInvoiceReissueFlow;
}
export type OpenBillCustomer = (flows: Flows, origin: BillOrigin) => void;

/** Reads who the reopened bill's invoice is to, now or once it closes, and answers what opens it:
 * Change customer, or the full invoice waiting for its receipt. Throws the box's refusal, or
 * `bill.changed` when the bill is no longer reopened. */
export async function readBillCustomer(
  api: TillApi,
  billId: string,
  signal: AbortSignal,
): Promise<OpenBillCustomer> {
  const { saleId } = await api.getFindBill(billId, { signal });
  if (saleId === undefined) throw { code: "bill.changed" };
  let invoice = saleId;
  let view = await api.readCustomerChange(saleId, { signal });
  if (view.customer === null) {
    const receipt = await api.previewFullInvoice(saleId, { signal }).catch((error: unknown) => {
      const invoice = madeEarlier(error);
      if (invoice === undefined) throw error;
      return invoice;
    });
    if (typeof receipt !== "string") {
      if (!receipt.reopened) throw { code: "bill.changed" };
      const { reopened, waiting } = receipt;
      const options = await readInvoiceDeliveryOptions(api, billId);
      return (flows, origin) => {
        const { billName } = origin;
        flows.fullInvoice().open({ saleId, billName, options, reopened, waiting, origin });
      };
    }
    invoice = receipt;
    view = await api.readCustomerChange(invoice, { signal });
  }
  if (!view.offered) throw view.refusal ?? { code: "bill.changed" };
  if (!view.reopened) throw { code: "bill.changed" };
  return (flows, origin) => flows.customerChange().start({ saleId: invoice, view }, origin);
}
