import type { TillApi } from "../api/client.js";
import type { DeviceEquipment, EquipmentRole } from "../api/device-session-api.js";
import type { PartyBill } from "../api/floor-api.js";
import type { InvoiceDeliveryChoice, InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import { t } from "../i18n/t.js";
import { invoiceRefusalOf } from "../screens/invoice-details-view.js";
import type { SheetInvoicePrinter } from "../widgets/device-sheet.js";
import type { InvoiceRecipient } from "../widgets/invoice-details-fields.js";
import type { PayInvoice } from "../widgets/pay-invoice-line.js";
import type { EquipmentCode } from "./equipment-nfc.js";
import { invoicePrinterOptions, rowDelivery, rowPrinter } from "./invoice-printer-options.js";
import type { PayInvoiceFacts } from "./pay-invoice-choice.js";
import type { BillPaying, PayingOrder } from "./table-pay-quote.js";
import { definitelyRefused } from "./write-answer.js";

/** The delivery options read for the bill Pay is open on; null options when the read failed. */
interface PayInvoiceOptions {
  billId: string;
  options: InvoiceDeliveryOptions | null;
}

/** Pay's Invoice printer row, while Pay's line names the printer its full invoice prints on. */
export function sheetInvoicePrinter(
  invoice: PayInvoice | null,
  read: InvoiceDeliveryOptions | null,
  handheld: boolean,
): SheetInvoicePrinter | null {
  const delivery = invoice?.delivery;
  if (delivery?.by !== "print" || delivery.printer === null) return null;
  return {
    name: delivery.printer,
    options: read === null ? [] : invoicePrinterOptions(read, handheld),
  };
}

/** The full invoice's customer this till holds for the bill, as the box stored it, so a new
 * printer is saved with the customer unchanged; null when it holds a receipt. */
export function payFullRecipient(
  open: PayingOrder,
  facts: Pick<PayInvoiceFacts, "bills" | "chosen" | "stored">,
): NonNullable<PartyBill["recipient"]> | null {
  const id = open.billId;
  if (facts.chosen?.orderId === id) return facts.chosen.invoice.recipient;
  const bill =
    open.surface === "table" ? facts.bills.find((row) => row.workingOrderId === id) : undefined;
  const stored = bill ?? (facts.stored?.orderId === id ? facts.stored : undefined);
  return stored?.invoiceType === "F1" ? (stored.recipient ?? null) : null;
}

/** The printer a pick of row `value` makes this device's invoice printer, unless it already is. */
export function devicePrinterPick(
  options: InvoiceDeliveryOptions | null,
  value: string,
  equipment: DeviceEquipment | null,
): string | undefined {
  const id = rowPrinter(options, value)?.id;
  const current = equipment?.roles.find((role) => role.role === "invoice")?.resolved?.id;
  return id === current ? undefined : id;
}

type Saving = { role: EquipmentRole; id: string } | null;
type FullInvoice = {
  invoiceType: "F1";
  recipient: InvoiceRecipient;
  delivery: InvoiceDeliveryChoice;
};

/** What Pay's Invoice printer row reads and changes in the till. */
export interface PayPrinterHost {
  api(): TillApi;
  paying(): BillPaying | null;
  payingNow(id: number): BillPaying | null;
  invoice(open: BillPaying): PayInvoice | null;
  facts(): Pick<PayInvoiceFacts, "bills" | "chosen" | "stored">;
  /** The revision and edit a choice for the bill is saved under; null when it cannot be saved now. */
  target(open: BillPaying): { revision: number; expectedEdit: BillEditExpected | null } | null;
  /** A saved choice the till keeps for itself: the Counter's. */
  saved(open: BillPaying, session: number, revision: number, invoice: FullInvoice): void;
  readOptions(billId: string): Promise<InvoiceDeliveryOptions | null>;
  readPay(open: BillPaying): Promise<void>;
  session(): number;
  error(message: string | null): void;
  saving(update: (saving: Saving) => Saving): void;
  equipment(): DeviceEquipment | null;
  pickDevice(id: string): Promise<void>;
  pickUpSticker(code: EquipmentCode): Promise<void>;
  changed(): void;
}

/**
 * Pay's Invoice printer row: a pick, or a printer's scanned sticker, moves this bill's invoice with
 * its customer unchanged; a pick then makes the printer this device's invoice printer, as the
 * Receipt printer row does, and a sticker is then picked up as any sticker is.
 */
export class PayInvoicePrinter {
  #read: PayInvoiceOptions | null = null;

  constructor(private readonly host: PayPrinterHost) {}

  sheet(open: BillPaying, handheld: boolean): SheetInvoicePrinter | null {
    return sheetInvoicePrinter(this.host.invoice(open), this.#optionsOf(open.billId), handheld);
  }

  #optionsOf(billId: string): InvoiceDeliveryOptions | null {
    return this.#read?.billId === billId ? this.#read.options : null;
  }

  #shown(open: BillPaying | null): open is BillPaying {
    return open !== null && sheetInvoicePrinter(this.host.invoice(open), null, false) !== null;
  }

  /** Reads the rows when the sheet opens over a printed full invoice, and after a refusal. */
  async read(billId: string): Promise<void> {
    if (!this.#shown(this.host.paying())) return;
    const options = await this.host.readOptions(billId);
    if (this.host.paying()?.billId !== billId) return;
    this.#read = { billId, options };
    this.host.changed();
  }

  async pick(value: string): Promise<void> {
    const options = this.#read?.options ?? null;
    if (!(await this.#move(value))) return;
    const id = devicePrinterPick(options, value, this.host.equipment());
    if (id !== undefined) await this.host.pickDevice(id);
  }

  async sticker(code: EquipmentCode): Promise<void> {
    const open = this.host.paying();
    const listed =
      code.kind === "printer" &&
      this.#shown(open) &&
      rowDelivery(this.#optionsOf(open.billId), code.id) !== undefined;
    if (listed) await this.#move(code.id);
    await this.host.pickUpSticker(code);
  }

  /** True once the bill's choice is saved. */
  async #move(value: string): Promise<boolean> {
    const { host } = this;
    const open = host.paying();
    if (open === null || open.busy) return false;
    const delivery = rowDelivery(this.#optionsOf(open.billId), value);
    const recipient = payFullRecipient(open, host.facts());
    if (delivery === undefined || recipient === null) return false;
    const target = host.target(open);
    if (target === null) return false;
    const session = host.session();
    const invoice = { invoiceType: "F1" as const, recipient, delivery };
    host.error(null);
    host.saving(() => ({ role: "invoice", id: value }));
    let moved = true;
    try {
      const saved = await host.api().setOrderInvoiceChoice(open.billId, { ...target, ...invoice });
      host.saved(open, session, saved.revision, invoice);
    } catch (error) {
      moved = false;
      const refusal = invoiceRefusalOf(error);
      const refused = definitelyRefused(error);
      const gone = refusal.code === "invoice_delivery.printer_invalid";
      if (session === host.session())
        host.error(
          !refused
            ? t("bill_pay.invoice_unanswered")
            : gone
              ? t("invoice.printer_gone")
              : refusal.message,
        );
      if (gone) await this.read(open.billId);
      if (refused) return false;
    } finally {
      host.saving((saving) => (saving?.role === "invoice" ? null : saving));
    }
    const now = host.payingNow(open.id);
    if (now !== null) await host.readPay(now);
    return moved;
  }
}
