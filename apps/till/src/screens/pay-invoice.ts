import { nothing, type ReactiveControllerHost } from "lit";
import type { TillApi } from "../api/client.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type { PartyBill } from "../api/floor-api.js";
import { quietPayOf } from "../state/table-pay-quote.js";
import type { InvoiceDeliveryChoice, InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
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
import { payBillName } from "../state/bill-state.js";
import { readInvoiceDeliveryOptions, renderInvoiceDetails } from "./invoice-details-view.js";
import type { InvoiceRecipientDetail } from "../widgets/invoice-details-screen.js";

type InvoiceRecipient = InvoiceRecipientDetail["recipient"];

export interface PayInvoiceDeps {
  host: ReactiveControllerHost;
  paying(): BillPaying | null;
  setPaying(open: BillPaying): void;
  bills(): readonly PartyBill[];
  equipment(): DeviceEquipment | null;
  printsReceipts(): boolean;
  /** Null when the options could not be read in time. */
  readOptions(orderId: string): Promise<InvoiceDeliveryOptions | null>;
  lookupAddress: TillApi["addressLookup"];
  deviceId(): string | undefined;
  panelInset(open: BillPaying): number;
  /** The bill's name as Pay shows it; null once the bill is gone. */
  billName(open: BillPaying): string | null;
  focusPay(): void;
}

/** What the till hands Pay's two invoice flows. */
export interface PayInvoiceSources extends Omit<PayInvoiceDeps, "readOptions" | "billName"> {
  api(): TillApi;
  /** The Counter's bill name on its Pay panel. */
  counterName(): string;
  /** The bill's choice a part payer's own receipt starts from, null for a receipt. */
  payerStart(open: BillPaying): HeldInvoice | null;
}

/** Pay for items' invoice flow and a part payer's own receipt's, sharing one set of sources. */
export function payInvoiceFlows(sources: PayInvoiceSources): {
  items: PayInvoiceFlow;
  own: PayInvoiceFlow;
} {
  const deps: PayInvoiceDeps = {
    ...sources,
    readOptions: (orderId) => readInvoiceDeliveryOptions(sources.api(), orderId),
    billName: (open) => payBillName(open, sources.bills(), sources.counterName),
  };
  return {
    items: new PayInvoiceFlow(deps, itemsMode(deps)),
    own: new PayInvoiceFlow(deps, payerMode(sources.payerStart)),
  };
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

/** Which payment's invoice a flow chooses: the field on the Pay window that carries it, and the
 * bill's choice it starts from (null for a receipt). */
interface FlowMode {
  field: "itemsInvoice" | "ownInvoice";
  start(open: BillPaying): HeldInvoice | null;
  line(
    open: BillPaying,
    chosen: ItemsInvoice | undefined,
    equipment: DeviceEquipment | null,
    printsReceipts: boolean,
  ): PayItemsInvoice | null;
  /** `chosen`, or undefined when the box would copy it from the bill anyway. */
  kept(open: BillPaying, chosen: ItemsInvoice): ItemsInvoice | undefined;
}

function tableBill(deps: PayInvoiceDeps, open: BillPaying): PartyBill | undefined {
  if (open.surface !== "table") return undefined;
  return deps.bills().find((row) => row.workingOrderId === open.billId);
}

/** Pay for items': the box starts the items as the table's bill's full invoice. */
function itemsMode(deps: PayInvoiceDeps): FlowMode {
  return {
    field: "itemsInvoice",
    start: (open) => {
      const bill = tableBill(deps, open);
      return bill?.recipient == null
        ? null
        : { recipient: bill.recipient, delivery: bill.invoiceDelivery };
    },
    line: (open, ...rest) => payItemsInvoiceOf(tableBill(deps, open), ...rest),
    kept: (open, chosen) => itemsInvoiceChosen(tableBill(deps, open), chosen),
  };
}

/** A part payer's own receipt, which starts from the bill's choice `payer` reads. */
function payerMode(payer: (open: BillPaying) => HeldInvoice | null): FlowMode {
  return {
    field: "ownInvoice",
    start: payer,
    line: (open, chosen, ...rest) => {
      const own = payerInvoiceOf(payer(open), chosen, ...rest);
      if (chosen?.invoiceType !== "F2") return own;
      return { ...own, overLimit: payerInvoiceOf(payer(open), undefined, ...rest) };
    },
    kept: (open, chosen) => payerInvoiceChosen(payer(open), chosen),
  };
}

/**
 * One payment's own invoice, chosen on the Pay window: Pay for items' or a part payer's own
 * receipt's, as its mode says. Change opens the full invoice's screen for this payment only, and
 * neither it nor Receipt instead writes to the bill; the choice rides on the Pay window and goes
 * with the payment.
 */
export class PayInvoiceFlow {
  readonly #deps: PayInvoiceDeps;
  readonly #mode: FlowMode;
  #open: Open | null = null;
  /** The latest Change's options read, while its answer may still open the screen. */
  #asking: Asked | null = null;

  constructor(deps: PayInvoiceDeps, mode: FlowMode) {
    this.#deps = deps;
    this.#mode = mode;
  }

  #chosen(open: BillPaying): ItemsInvoice | undefined {
    return open[this.#mode.field];
  }

  /** The customer the printed bill's full invoice names, as Pay for items' warning words it. */
  printedCustomer(open: BillPaying): string | null {
    const bill = tableBill(this.#deps, open);
    if (bill?.status !== "placed" || bill.invoiceType !== "F1") return null;
    return bill.recipient?.legalName ?? null;
  }

  /** The bill's name as Pay shows it; null once the bill is gone. */
  billName(open: BillPaying): string | null {
    return this.#deps.billName(open);
  }

  lineFor(open: BillPaying): PayItemsInvoice | null {
    const { equipment, printsReceipts } = this.#deps;
    return this.#mode.line(open, this.#chosen(open), equipment(), printsReceipts());
  }

  /** The Pay window now, while it is still the one `asked` names and on the same bill. */
  #still(asked: Asked): BillPaying | null {
    const now = this.#deps.paying();
    return now?.id === asked.payId && now.billId === asked.billId ? now : null;
  }

  #choose(asked: Asked, chosen: ItemsInvoice): void {
    const now = this.#still(asked);
    if (now === null) return;
    const { field } = this.#mode;
    const next = { ...now };
    const kept = this.#mode.kept(now, chosen);
    if (kept === undefined) delete next[field];
    else next[field] = kept;
    this.#deps.setPaying(next);
  }

  /** Forgets the choice and drops an options read still out, as a payer's answer that leaves Yes
   * must. */
  forget(): void {
    this.#asking = null;
    const open = this.#deps.paying();
    if (open === null || this.#chosen(open) === undefined) return;
    const next = { ...open };
    delete next[this.#mode.field];
    this.#deps.setPaying(next);
  }

  chooseDelivery(open: BillPaying, delivery: InvoiceDeliveryChoice): boolean {
    const chosen = this.#chosen(open);
    const full = chosen?.invoiceType === "F1" ? chosen : this.#mode.start(open);
    if (!full || !withAddress(full.recipient)) return false;
    this.#choose(
      { payId: open.id, billId: open.billId },
      { invoiceType: "F1", recipient: full.recipient, delivery },
    );
    return true;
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

  /** Drops an options read still out; a screen already open stays for its own Back. */
  cancelRead(): void {
    this.#asking = null;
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
    const full = chosen?.invoiceType === "F1" ? chosen : (this.#mode.start(paying) ?? undefined);
    // Over the limit a held receipt gives way to the bill's choice, as the payer's line shows.
    const receipt = chosen?.invoiceType === "F2" && open.receiptAllowed;
    return renderInvoiceDetails({
      backLabel: t("bill_pay.title"),
      billName: open.billName,
      panelInset: this.#deps.panelInset(paying),
      overPay: true,
      deliveryOnPay:
        this.#mode.field === "ownInvoice" &&
        quietPayOf(paying) &&
        open.options?.emailAvailable === true,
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
