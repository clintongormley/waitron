import { nothing, type ReactiveControllerHost } from "lit";
import type { TillApi } from "../api/client.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type { PartyBill } from "../api/floor-api.js";
import type { InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import type { ItemsInvoice } from "../api/item-payment-types.js";
import {
  itemsInvoiceChosen,
  payerInvoiceChosen,
  payerInvoiceOf,
  payItemsInvoiceOf,
  type PayItemsInvoice,
} from "../state/pay-for-items.js";
import type { HeldInvoice } from "../state/held-invoice.js";
import type { BillPaying } from "../state/table-pay-quote.js";
import { t } from "../i18n/t.js";
import { renderInvoiceDetails } from "./invoice-details-view.js";
import type { InvoiceRecipientDetail } from "../widgets/invoice-details-screen.js";

type InvoiceRecipient = InvoiceRecipientDetail["recipient"];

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
  /** The bill's name as Pay shows it; null once the bill is gone. */
  billName(open: BillPaying): string | null;
  focusPay(): void;
}

/** Find bill's rows carry a customer without an address (`find-bill-types.ts`). */
function withAddress(recipient: HeldInvoice["recipient"]): recipient is InvoiceRecipient {
  return "address" in recipient && "countryCode" in recipient;
}

/** The Pay window and the bill it was on when Change was pressed. */
interface Asked {
  payId: number;
  billId: string;
}

interface Open extends Asked {
  billName: string;
  /** False where the box would refuse this payment a receipt. */
  receiptAllowed: boolean;
  options: InvoiceDeliveryOptions | null;
}

/**
 * One payment's own invoice, chosen on the Pay window: Pay for items' where the box starts the items
 * as the bill's full invoice, or, given `payer`, a part payer's own receipt, which starts from the
 * bill's choice `payer` reads. Change opens the full invoice's screen for this payment only, and
 * neither it nor Receipt instead writes to the bill; the choice rides on the Pay window and goes
 * with the payment.
 */
export class PayInvoiceFlow {
  readonly #deps: PayItemsInvoiceDeps;
  readonly #payer: ((open: BillPaying) => HeldInvoice | null) | undefined;
  #open: Open | null = null;
  /** The latest Change's options read, while its answer may still open the screen. */
  #asking: Asked | null = null;

  constructor(deps: PayItemsInvoiceDeps, payer?: (open: BillPaying) => HeldInvoice | null) {
    this.#deps = deps;
    this.#payer = payer;
  }

  #chosen(open: BillPaying) {
    return this.#payer === undefined ? open.itemsInvoice : open.ownInvoice;
  }

  #bill(open: BillPaying): PartyBill | undefined {
    if (open.surface !== "table") return undefined;
    return this.#deps.bills().find((row) => row.workingOrderId === open.billId);
  }

  /** The customer the table's bill names, as Pay for items' screen starts from. */
  #billInvoice(open: BillPaying): HeldInvoice | null {
    const bill = this.#bill(open);
    return bill?.recipient == null
      ? null
      : { recipient: bill.recipient, delivery: bill.invoiceDelivery };
  }

  /** The customer the printed bill's full invoice names, as Pay for items' warning words it. */
  printedCustomer(open: BillPaying): string | null {
    const bill = this.#bill(open);
    if (bill?.status !== "placed" || bill.invoiceType !== "F1") return null;
    return bill.recipient?.legalName ?? null;
  }

  lineFor(open: BillPaying): PayItemsInvoice | null {
    const facts = [this.#deps.equipment(), this.#deps.printsReceipts()] as const;
    const chosen = this.#chosen(open);
    if (this.#payer === undefined) return payItemsInvoiceOf(this.#bill(open), chosen, ...facts);
    return payerInvoiceOf(this.#payer(open), chosen, ...facts);
  }

  /** The Pay window now, while it is still the one `asked` names and on the same bill. */
  #still(asked: Asked): BillPaying | null {
    const now = this.#deps.paying();
    return now?.id === asked.payId && now.billId === asked.billId ? now : null;
  }

  #choose(asked: Asked, chosen: ItemsInvoice): void {
    const now = this.#still(asked);
    if (now === null) return;
    const field = this.#payer === undefined ? "itemsInvoice" : "ownInvoice";
    const next = { ...now };
    const kept =
      this.#payer === undefined
        ? itemsInvoiceChosen(this.#bill(now), chosen)
        : payerInvoiceChosen(this.#payer(now), chosen);
    if (kept === undefined) delete next[field];
    else next[field] = kept;
    this.#deps.setPaying(next);
  }

  /** Forgets the choice, as a payer's answer that leaves Yes must. */
  forget(): void {
    const open = this.#deps.paying();
    if (open === null || this.#chosen(open) === undefined) return;
    const next = { ...open };
    delete next[this.#payer === undefined ? "itemsInvoice" : "ownInvoice"];
    this.#deps.setPaying(next);
  }

  receiptInstead(open: BillPaying): void {
    if (open.busy || this.lineFor(open) === null) return;
    this.#asking = null;
    this.#choose({ payId: open.id, billId: open.billId }, { invoiceType: "F2" });
    this.#deps.focusPay();
  }

  async change(open: BillPaying, receiptAllowed = true): Promise<void> {
    if (open.busy || this.lineFor(open) === null) return;
    const asked = { payId: open.id, billId: open.billId };
    this.#asking = asked;
    const options = await this.#deps.readOptions(open.billId);
    const now = this.#still(asked);
    const billName = now === null || this.lineFor(now) === null ? null : this.#deps.billName(now);
    if (this.#asking !== asked || billName === null) return;
    this.#asking = null;
    this.#open = { ...asked, billName, receiptAllowed, options };
    this.#deps.host.requestUpdate();
  }

  /** Drops the screen and an options read still out, as a sign-out or the start of a payment must;
   * a closed or replaced Pay window, or one moved to another bill, hides the screen because
   * `render` matches its id and bill. */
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
    const paying = open === null ? null : this.#still(open);
    if (open === null || paying === null) return nothing;
    const chosen = this.#chosen(paying);
    const full =
      chosen?.invoiceType === "F1"
        ? chosen
        : ((this.#payer === undefined ? this.#billInvoice(paying) : this.#payer(paying)) ??
          undefined);
    const receipt = chosen?.invoiceType === "F2";
    return renderInvoiceDetails({
      backLabel: t("bill_pay.title"),
      billName: open.billName,
      panelInset: this.#deps.panelInset(paying),
      overPay: true,
      deliveryOptions: open.options,
      savedDelivery: full?.delivery,
      staged: full !== undefined,
      savedRecipient:
        full !== undefined && withAddress(full.recipient) ? full.recipient : undefined,
      openedChanged: receipt,
      rememberedAddress: undefined,
      lookupAddress: this.#deps.lookupAddress,
      refusal: "",
      refusalField: "",
      offerSimplified: full !== undefined && !receipt && open.receiptAllowed,
      handheld: this.#deps.handheld(),
      deviceId: this.#deps.deviceId(),
      saveLabel: t("bill_pay.items_invoice_save"),
      simplified: () => {
        this.#choose(open, { invoiceType: "F2" });
        this.#leave();
      },
      edited: () => undefined,
      confirmed: (detail, screen) => {
        const complete = screen.writeCompletion();
        this.#choose(open, {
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
