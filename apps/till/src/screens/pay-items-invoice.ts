import { nothing, type ReactiveControllerHost } from "lit";
import type { TillApi } from "../api/client.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type { PartyBill } from "../api/floor-api.js";
import type { InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import type { ItemsInvoice } from "../api/item-payment-types.js";
import {
  itemsInvoiceChosen,
  payItemsInvoiceOf,
  type PayItemsInvoice,
} from "../state/pay-for-items.js";
import type { BillPaying } from "../state/table-pay-quote.js";
import { t } from "../i18n/t.js";
import { renderInvoiceDetails } from "./invoice-details-view.js";

export interface PayItemsInvoiceDeps {
  host: ReactiveControllerHost;
  paying(): BillPaying | null;
  setPaying(open: BillPaying): void;
  bills(): readonly PartyBill[];
  equipment(): DeviceEquipment | null;
  printsReceipts(): boolean;
  /** Null when the options could not be read in time. */
  readOptions(orderId: string): Promise<InvoiceDeliveryOptions | null>;
  lookupAddress: TillApi["addressLookup"];
  handheld(): boolean;
  deviceId(): string | undefined;
  panelInset(open: BillPaying): number;
  billName(open: BillPaying): string;
  focusPay(): void;
}

interface Open {
  payId: number;
  billId: string;
  billName: string;
  options: InvoiceDeliveryOptions | null;
}

/**
 * Pay for items' invoice where the box starts the items as the bill's full invoice: Change opens the
 * full invoice's screen for this payment only, and neither it nor Receipt instead writes to the
 * bill; the choice rides on the Pay window and goes with the items' preview and payment.
 */
export class PayItemsInvoiceFlow {
  readonly #deps: PayItemsInvoiceDeps;
  #open: Open | null = null;
  #asking: number | null = null;

  constructor(deps: PayItemsInvoiceDeps) {
    this.#deps = deps;
  }

  #bill(open: BillPaying): PartyBill | undefined {
    if (open.surface !== "table") return undefined;
    return this.#deps.bills().find((row) => row.workingOrderId === open.billId);
  }

  /** The customer the printed bill's full invoice names, as Pay for items' warning words it. */
  printedCustomer(open: BillPaying): string | null {
    const bill = this.#bill(open);
    if (bill?.status !== "placed" || bill.invoiceType !== "F1") return null;
    return bill.recipient?.legalName ?? null;
  }

  lineFor(open: BillPaying): PayItemsInvoice | null {
    return payItemsInvoiceOf(
      this.#bill(open),
      open.itemsInvoice,
      this.#deps.equipment(),
      this.#deps.printsReceipts(),
    );
  }

  #choose(payId: number, chosen: ItemsInvoice): void {
    const now = this.#deps.paying();
    if (now?.id !== payId) return;
    const next = { ...now };
    const kept = itemsInvoiceChosen(this.#bill(now), chosen);
    if (kept === undefined) delete next.itemsInvoice;
    else next.itemsInvoice = kept;
    this.#deps.setPaying(next);
  }

  receiptInstead(open: BillPaying): void {
    if (open.busy || this.lineFor(open) === null) return;
    this.#choose(open.id, { invoiceType: "F2" });
    this.#deps.focusPay();
  }

  async change(open: BillPaying): Promise<void> {
    if (open.busy || this.lineFor(open) === null) return;
    this.#asking = open.id;
    const options = await this.#deps.readOptions(open.billId);
    if (this.#asking !== open.id || this.#deps.paying()?.id !== open.id) return;
    this.#asking = null;
    this.#open = {
      payId: open.id,
      billId: open.billId,
      billName: this.#deps.billName(open),
      options,
    };
    this.#deps.host.requestUpdate();
  }

  /** Drops the screen and an options read still out, as closing Pay or a sign-out must. */
  close(): void {
    this.#open = null;
    this.#asking = null;
    this.#deps.host.requestUpdate();
  }

  #leave(): void {
    this.close();
    this.#deps.focusPay();
  }

  render() {
    const open = this.#open;
    const paying = this.#deps.paying();
    if (open === null || paying?.id !== open.payId) return nothing;
    const shown = this.#bill(paying);
    const chosen = paying.itemsInvoice;
    const full =
      chosen?.invoiceType === "F1"
        ? chosen
        : shown?.recipient == null
          ? undefined
          : { recipient: shown.recipient, delivery: shown.invoiceDelivery };
    const receipt = chosen?.invoiceType === "F2";
    return renderInvoiceDetails({
      backLabel: t("bill_pay.title"),
      billName: open.billName,
      panelInset: this.#deps.panelInset(paying),
      overPay: true,
      deliveryOptions: open.options,
      savedDelivery: full?.delivery,
      staged: full !== undefined,
      savedRecipient: full?.recipient,
      openedChanged: receipt,
      rememberedAddress: undefined,
      lookupAddress: this.#deps.lookupAddress,
      refusal: "",
      refusalField: "",
      offerSimplified: full !== undefined && !receipt,
      handheld: this.#deps.handheld(),
      deviceId: this.#deps.deviceId(),
      saveLabel: t("bill_pay.items_invoice_save"),
      simplified: () => {
        this.#choose(open.payId, { invoiceType: "F2" });
        this.#leave();
      },
      edited: () => undefined,
      confirmed: (detail, screen) => {
        const complete = screen.writeCompletion();
        this.#choose(open.payId, {
          invoiceType: "F1",
          recipient: detail.recipient,
          ...(detail.delivery === undefined ? {} : { delivery: detail.delivery }),
        });
        if (complete()) this.#leave();
      },
      left: () => this.#leave(),
    });
  }
}
