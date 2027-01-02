import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { TillApi } from "../api/client.js";
import type { DeviceEquipment, EquipmentRole } from "../api/device-session-api.js";
import type { PartyBill } from "../api/floor-api.js";
import type { InvoiceDeliveryChoice, InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import { t } from "../i18n/t.js";
import { invoiceRefusalOf } from "../screens/invoice-details-view.js";
import type { TillBillPayDialog } from "../widgets/bill-pay-dialog.js";
import type { SheetInvoicePrinter } from "../widgets/device-sheet.js";
import type { InvoiceRecipient } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import type { PayInvoice } from "../widgets/pay-invoice-line.js";
import type { EquipmentCode } from "./equipment-nfc.js";
import {
  invoicePrinterOptions,
  printerRow,
  printerRowOf,
  rowDelivery,
  rowPrinter,
} from "./invoice-printer-options.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "./draft-sync.js";
import { stickerName, offersRole, type EquipmentFlags } from "./pay-equipment.js";
import { refusalOf } from "./bill-payment.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import type { PayInvoiceFacts } from "./pay-invoice-choice.js";
import type { BillPaying, PayingOrder } from "./table-pay-quote.js";
import type { WorkingOrderStore } from "./working-order.js";
import { definitelyRefused } from "./write-answer.js";

/** The delivery options read for the bill Pay is open on; null options when the read failed. */
interface PayInvoiceOptions {
  dialogId: number | undefined;
  billId: string;
  options: InvoiceDeliveryOptions | null;
}

/** Pay's Invoice printer row, for a full invoice saved for printing. */
export function sheetInvoicePrinter(
  invoice: PayInvoice | null,
  read: InvoiceDeliveryOptions | null,
): SheetInvoicePrinter | null {
  const delivery = invoice?.delivery;
  if (delivery?.by !== "print" || delivery.printer === null) return null;
  const id = delivery.printerId;
  return {
    name: delivery.printer,
    ...(id === undefined ? {} : { row: printerRowOf(read, id) ?? null }),
    options: read === null ? [] : invoicePrinterOptions(read),
  };
}

/** The full invoice's customer this till holds for the bill, as the box stored it, so a new
 * printer is saved with the customer unchanged; null when it holds a receipt. */
export function payFullRecipient(
  open: PayingOrder,
  facts: Pick<PayInvoiceFacts, "bills" | "chosen" | "stored">,
): NonNullable<PartyBill["recipient"]> | null {
  const id = open.billId;
  if (open.found?.payInvoice) return open.found.payInvoice.recipient ?? null;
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
  equipmentFlags(): EquipmentFlags;
  equipment(): DeviceEquipment | null;
  pickDevice(id: string): Promise<void>;
  pickUpSticker(code: EquipmentCode): Promise<void>;
}

/**
 * Pay's Invoice printer row: a pick, or a printer's scanned sticker while the sheet is open over
 * the row, moves this bill's invoice with its customer unchanged; a pick then makes the printer
 * this device's invoice printer, as the Receipt printer row does, and a sticker is then picked up,
 * unless this device can use that printer only for invoices. One pick or sticker moves the invoice
 * at a time, and Pay holds payment while it is out, Pay's refresh included. Listens on the app for
 * the sheet's `pay-device-sheet-open`, `pay-device-sheet-close` and `pay-invoice-printer-pick`.
 */
export class PayInvoicePrinter implements ReactiveController {
  #read: PayInvoiceOptions | null = null;
  #reads = 0;
  /** The latest read sent, so a sticker can wait for its answer. */
  #reading: { billId: string; answered: Promise<void> } | null = null;
  /** The Pay window whose sheet is open over the row. */
  #openOn: number | null = null;
  #held = false;
  /** The saving note the latest move set; a device pick that follows sets its own. */
  #note: Saving = null;
  readonly #opened = (event: Event) => {
    event.stopPropagation();
    const open = this.till.paying();
    this.#openOn = open?.id ?? null;
    if (open !== null) void this.read(open.billId);
  };
  readonly #closed = (event: Event) => {
    event.stopPropagation();
    this.#openOn = null;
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
    this.host.addEventListener("pay-device-sheet-close", this.#closed);
    this.host.addEventListener("pay-invoice-printer-pick", this.#picked);
  }

  hostDisconnected(): void {
    this.host.removeEventListener("pay-device-sheet-open", this.#opened);
    this.host.removeEventListener("pay-device-sheet-close", this.#closed);
    this.host.removeEventListener("pay-invoice-printer-pick", this.#picked);
  }

  /** A pick or sticker is moving this invoice: from its save to Pay's refresh, and for a pick to
   * the device's answer. */
  get busy(): boolean {
    return this.#held;
  }

  /** The row for Pay window `open`, whose line shows `invoice`. */
  sheet(open: BillPaying, invoice: PayInvoice | null): SheetInvoicePrinter | null {
    return sheetInvoicePrinter(invoice, this.#optionsOf(open.billId));
  }

  #optionsOf(billId: string): InvoiceDeliveryOptions | null {
    return this.#read?.billId === billId ? this.#read.options : null;
  }

  /** Reads the rows when the sheet opens over a printed full invoice, and after the box says the
   * chosen printer is no longer offered; only the latest read's answer is kept. */
  async read(billId: string): Promise<void> {
    const dialogId = this.till.paying()?.id;
    const read = ++this.#reads;
    const answered = this.till.readOptions(billId).then((options) => {
      if (read !== this.#reads || this.till.paying()?.billId !== billId) return;
      this.#read = { dialogId, billId, options };
      this.host.requestUpdate();
    });
    this.#reading = { billId, answered };
    await answered;
  }

  async pick(value: string): Promise<void> {
    if (this.#held) return;
    const options = this.#read?.options ?? null;
    await this.#hold(async () => {
      if (!(await this.#move(value))) return;
      const id = devicePrinterPick(options, value, this.till.equipment());
      if (id !== undefined && offersRole(this.till.equipmentFlags(), "invoice"))
        await this.till.pickDevice(id);
    });
  }

  /** A printer sticker that arrives while the sheet is open over the row waits for the row's list,
   * then moves the invoice when the list offers it. */
  async sticker(code: EquipmentCode): Promise<void> {
    const open = this.till.paying();
    const pay = this.host.shadowRoot?.querySelector<TillBillPayDialog>("till-bill-pay-dialog");
    const shown =
      code.kind === "printer" &&
      open !== null &&
      this.#openOn === open.id &&
      (pay?.invoicePrinter ?? null) !== null;
    let offered = false;
    if (shown) {
      const reading = this.#reading;
      if (reading?.billId === open.billId) await reading.answered;
      const row = printerRowOf(this.#optionsOf(open.billId), code.id);
      offered = row !== undefined;
      if (row !== undefined && !this.#held) await this.#hold(() => this.#move(row));
    }
    if (offered && stickerName(code, this.till.equipment(), this.till.equipmentFlags()) === null)
      return;
    await this.till.pickUpSticker(code);
  }

  /** The row's saving note stays until the hold ends, so a sticker it drops lands beside it. */
  async #hold<T>(work: () => Promise<T>): Promise<T> {
    this.#held = true;
    this.host.requestUpdate();
    try {
      return await work();
    } finally {
      this.#held = false;
      const note = this.#note;
      this.till.saving((saving) => (saving === note ? null : saving));
      this.host.requestUpdate();
    }
  }

  printDelivery(open: BillPaying | null, initial: InvoiceDeliveryOptions): InvoiceDeliveryChoice {
    const options =
      (open && this.#read?.dialogId === open.id && this.#optionsOf(open.billId)) || initial;
    const picked = this.till.equipment()?.roles.find((role) => role.role === "invoice")
      ?.resolved?.id;
    const printer =
      options.printers.find((p) => p.id === picked) ??
      options.printers.find((p) => p.own === "invoice") ??
      options.printers.find((p) => p.own === "receipt");
    return (printer && rowDelivery(options, printerRow(printer))) ?? { medium: "receipt" };
  }

  async saveDelivery(delivery: InvoiceDeliveryChoice, refuse: (error: PayRefusal) => void) {
    if (this.#held) return false;
    return this.#hold(() => this.#move(delivery, refuse));
  }

  /** True once the bill's choice is saved; Pay is read again whatever the answer. */
  async #move(
    value: string | InvoiceDeliveryChoice,
    refuse?: (error: PayRefusal) => void,
  ): Promise<boolean> {
    const { till, store } = this;
    const open = till.paying();
    if (open === null || open.busy) return false;
    const { billId } = open;
    const table = open.surface === "table";
    const delivery =
      typeof value === "string" ? rowDelivery(this.#optionsOf(billId), value) : value;
    const recipient = payFullRecipient(open, till.facts());
    const bill = till.facts().bills.find((row) => row.workingOrderId === billId);
    const found = open.found?.payInvoice;
    const revision = found ? found.revision : table ? bill?.revision : store.revision;
    if (delivery === undefined || recipient === null || revision === undefined) return false;
    const expectedEdit = found ? (open.found?.expectedEdit ?? null) : till.edit(billId, table);
    if (table && expectedEdit === null) return false;
    const still = () => till.paying()?.id === open.id;
    const invoice = { invoiceType: "F1" as const, recipient, delivery };
    till.error(null);
    if (typeof value === "string") {
      const note = { role: "invoice" as const, id: value };
      this.#note = note;
      till.saving(() => note);
    }
    let moved = true;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const body = { revision, ...invoice, expectedEdit };
      const { signal } = limit;
      const saved = await this.host.api.setOrderInvoiceChoice(billId, body, { signal });
      if (!found && !table && store.id === billId && still()) {
        store.markChoiceSaved(saved.revision);
        till.choose({ orderId: billId, invoice, saved: true });
      }
    } catch (error) {
      moved = false;
      const refusal = invoiceRefusalOf(error);
      const gone = refusal.code === "invoice_delivery.printer_invalid";
      if (still() && refuse)
        refuse(
          definitelyRefused(error)
            ? refusalOf(error)
            : { code: "network", text: t("bill_pay.invoice_unanswered") },
        );
      else if (still())
        till.error(
          !definitelyRefused(error)
            ? t("bill_pay.invoice_unanswered")
            : gone
              ? t("invoice.delivery_printer_changed")
              : refusal.message,
        );
      if (gone) await this.read(billId);
    } finally {
      limit.done();
    }
    if (still()) await till.readPay(till.paying()!);
    return moved;
  }
}
