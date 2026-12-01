import type { ReactiveController, ReactiveControllerHost } from "lit";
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
import type { WorkingOrderStore } from "./working-order.js";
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
type Host = ReactiveControllerHost & HTMLElement & { api: TillApi };

/** What Pay's Invoice printer row reads and changes in the till. */
export interface PayPrinterTill {
  paying(): BillPaying | null;
  facts(): Pick<PayInvoiceFacts, "bills" | "chosen" | "stored">;
  /** The edit a choice for bill `id` is saved under; null when it cannot be saved now. */
  edit(id: string, table: boolean): BillEditExpected | null;
  /** Keeps the Counter's saved choice as this till's own. */
  choose(choice: { orderId: string; invoice: FullInvoice; saved: true }): void;
  readOptions(billId: string): Promise<InvoiceDeliveryOptions | null>;
  readPay(open: BillPaying): Promise<unknown>;
  error(message: string | null): void;
  saving(update: (saving: Saving) => Saving): void;
  equipment(): DeviceEquipment | null;
  pickDevice(id: string): Promise<void>;
  pickUpSticker(code: EquipmentCode): Promise<void>;
}

/**
 * Pay's Invoice printer row: a pick, or a printer's scanned sticker, moves this bill's invoice with
 * its customer unchanged; a pick then makes the printer this device's invoice printer, as the
 * Receipt printer row does, and a sticker is then picked up as any sticker is. Listens on the app
 * for the sheet's `pay-device-sheet-open` and `pay-invoice-printer`.
 */
export class PayInvoicePrinter implements ReactiveController {
  #read: PayInvoiceOptions | null = null;
  /** Pay's line as last drawn, for the Pay window it was drawn in. */
  #drawn: { id: number; invoice: PayInvoice | null } | null = null;
  readonly #opened = (event: Event) => {
    const open = this.till.paying();
    if (open !== null) void this.read(open.billId);
    event.stopPropagation();
  };
  readonly #picked = (event: Event) => {
    event.stopPropagation();
    void this.pick((event as CustomEvent<{ value: string }>).detail.value);
  };

  constructor(
    private readonly host: Host,
    private readonly store: WorkingOrderStore,
    private readonly till: PayPrinterTill,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    this.host.addEventListener("pay-device-sheet-open", this.#opened);
    this.host.addEventListener("pay-invoice-printer", this.#picked);
  }

  hostDisconnected(): void {
    this.host.removeEventListener("pay-device-sheet-open", this.#opened);
    this.host.removeEventListener("pay-invoice-printer", this.#picked);
  }

  /** The row for Pay window `open`, whose line shows `invoice`. */
  sheet(
    open: BillPaying,
    invoice: PayInvoice | null,
    handheld: boolean,
  ): SheetInvoicePrinter | null {
    this.#drawn = { id: open.id, invoice };
    return sheetInvoicePrinter(invoice, this.#optionsOf(open.billId), handheld);
  }

  #optionsOf(billId: string): InvoiceDeliveryOptions | null {
    return this.#read?.billId === billId ? this.#read.options : null;
  }

  #shown(open: BillPaying | null): open is BillPaying {
    const invoice = this.#drawn?.id === open?.id ? this.#drawn!.invoice : null;
    return open !== null && sheetInvoicePrinter(invoice, null, false) !== null;
  }

  /** Reads the rows when the sheet opens over a printed full invoice, and after a refusal. */
  async read(billId: string): Promise<void> {
    if (!this.#shown(this.till.paying())) return;
    const options = await this.till.readOptions(billId);
    if (this.till.paying()?.billId !== billId) return;
    this.#read = { billId, options };
    this.host.requestUpdate();
  }

  async pick(value: string): Promise<void> {
    const options = this.#read?.options ?? null;
    if (!(await this.#move(value))) return;
    const id = devicePrinterPick(options, value, this.till.equipment());
    if (id !== undefined) await this.till.pickDevice(id);
  }

  async sticker(code: EquipmentCode): Promise<void> {
    const open = this.till.paying();
    const listed =
      code.kind === "printer" &&
      this.#shown(open) &&
      rowDelivery(this.#optionsOf(open.billId), code.id) !== undefined;
    if (listed) await this.#move(code.id);
    await this.till.pickUpSticker(code);
  }

  /** True once the bill's choice is saved. */
  async #move(value: string): Promise<boolean> {
    const { till, store } = this;
    const open = till.paying();
    if (open === null || open.busy) return false;
    const { billId } = open;
    const table = open.surface === "table";
    const delivery = rowDelivery(this.#optionsOf(billId), value);
    const recipient = payFullRecipient(open, till.facts());
    const bill = till.facts().bills.find((row) => row.workingOrderId === billId);
    const revision = table ? bill?.revision : store.revision;
    if (delivery === undefined || recipient === null || revision === undefined) return false;
    const expectedEdit = till.edit(billId, table);
    if (table && expectedEdit === null) return false;
    const still = () => till.paying()?.id === open.id;
    const invoice = { invoiceType: "F1" as const, recipient, delivery };
    till.error(null);
    till.saving(() => ({ role: "invoice", id: value }));
    let moved = true;
    try {
      const body = { revision, ...invoice, expectedEdit };
      const saved = await this.host.api.setOrderInvoiceChoice(billId, body);
      if (!table && store.id === billId && still()) {
        store.markChoiceSaved(saved.revision);
        till.choose({ orderId: billId, invoice, saved: true });
      }
    } catch (error) {
      moved = false;
      const refusal = invoiceRefusalOf(error);
      const refused = definitelyRefused(error);
      const gone = refusal.code === "invoice_delivery.printer_invalid";
      if (still())
        till.error(
          !refused
            ? t("bill_pay.invoice_unanswered")
            : gone
              ? t("invoice.printer_gone")
              : refusal.message,
        );
      if (gone) await this.read(billId);
      if (refused) return false;
    } finally {
      till.saving((saving) => (saving?.role === "invoice" ? null : saving));
    }
    if (still()) await till.readPay(till.paying()!);
    return moved;
  }
}
