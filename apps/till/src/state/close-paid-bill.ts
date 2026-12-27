import type { ReactiveControllerHost } from "lit";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type {
  InvoiceDeliveryChoice,
  InvoiceDeliveryOptions,
  InvoiceDeliveryStatus,
} from "../api/invoice-delivery-api.js";
import type { TillSaleResult } from "../api/payments-api.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import { readInvoiceDeliveryOptions } from "../screens/invoice-details-view.js";
import { receiptPrinterFault } from "../screens/receipt-printer-note.js";
import { deliversAsFullInvoice, invoiceDeliveryRefusalOf } from "../screens/ticket-delivery.js";
import type { TillDocumentDelivery } from "../screens/till-document-delivery.js";
import { errorText } from "../widgets/counter-error-message.js";
import type { InvoiceEmailRefusal } from "../widgets/invoice-email-dialog.js";
import { needsReceiptChoice } from "../widgets/pay-delivery.js";
import type { CounterError } from "./counter-error.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-request.js";
import type { HeldInvoice } from "./held-invoice.js";
import { payInvoiceDeliveryOf, payInvoiceOf, type PaidSoFar } from "./pay-invoice-choice.js";
import { payWholeAfterAnswer } from "./payment-allergy.js";
import { counterError } from "./refusal-errors.js";
import type { SettlementDocument } from "./till-app-types.js";
import { withinLimit } from "./write-answer.js";

type Undelivered = NonNullable<SettlementDocument["undelivered"]> & { reason: StringKey };
export type CloseWay = "print" | "email" | "close";

/** What closing a bill with nothing left to pay reads and changes in the till. */
export interface PaidBillCloseTill {
  api(): TillApi;
  operatorSession(): number;
  allergy(): Parameters<typeof payWholeAfterAnswer>[0];
  mayPrint(): boolean;
  takesOrders(): boolean;
  fullInvoices(): boolean;
  /** The most a receipt may come to; null for no limit. */
  receiptLimit(): string | null;
  equipment(): DeviceEquipment | null;
  /** The full invoice the bill is set up as; null for a receipt. */
  invoice(billId: string): HeldInvoice | null;
  printDelivery(options: InvoiceDeliveryOptions): InvoiceDeliveryChoice;
  /** Saves how the bill's full invoice goes; rejects with the box's refusal. */
  saveDelivery(billId: string, delivery: InvoiceDeliveryChoice): Promise<void>;
  /** Read after any save, so it names the bill as last saved. */
  request(billId: string): Parameters<TillApi["closeZeroBill"]>[1];
  documentDelivery(): Pick<TillDocumentDelivery, "payEmail" | "printOwedReceipt">;
  shows(billId: string): boolean;
  /** Shows why the bill was refused, or that its document did not go; undefined clears it. */
  say(error: CounterError | undefined): void;
  /** Refused, or not answered: the bill is read again, and the buttons wait for it. Resolves true
   * when that finds it closed. */
  refused(billId: string, cause: unknown): Promise<boolean>;
  /** `undelivered` is set when a till that may print could not send the document of a bill still on
   * screen. The buttons wait for the bill to be read again. */
  closed(billId: string, ticket: TillSaleResult, undelivered?: Undelivered): void | Promise<void>;
}

type PaidBillClosing =
  | { ticket: TillSaleResult; undelivered?: Undelivered }
  /** `again` sends the same close again: on a bill it had closed, the box answers with what it
   * issued. */
  | { refusal: CounterError; cause: unknown; again?: () => Promise<PaidBillClosing | undefined> };

type InvoiceSave = Parameters<TillApi["setOrderInvoiceChoice"]>[1];

/** Saves how the full invoice a bill is already set up as goes, within the till's request limit. */
export async function saveInvoiceDelivery(
  api: TillApi,
  billId: string,
  choice: Omit<InvoiceSave, "invoiceType">,
): Promise<{ revision: number }> {
  const { signal, done } = limited(TABLE_REQUEST_LIMIT_MS);
  try {
    return await api.setOrderInvoiceChoice(billId, { ...choice, invoiceType: "F1" }, { signal });
  } finally {
    done();
  }
}

export function refusalOf(cause: unknown): CounterError {
  if (isNetworkFailure(cause)) return "deferred_close.unanswered";
  const { code, field } = invoiceDeliveryRefusalOf(cause);
  if (code === "invoice_delivery.printer_invalid") return "invoice.delivery_printer_changed";
  if (code === "management.request_invalid" && field === "amount")
    return { code: "bill.allocation_changed" };
  const error = counterError(cause, "sale.error");
  return error === "sale.error" && code !== undefined ? { code } : error;
}

function emailRefusalOf({ refusal, cause }: { refusal: CounterError; cause: unknown }) {
  const { code, field } = invoiceDeliveryRefusalOf(cause);
  if (field === "delivery.recipient") return { code, field: "recipient" };
  const text = errorText(refusal, [], []);
  return { code, text: typeof text === "string" ? text : codeMessage(code ?? "") };
}

/** Whether this device has a printer for the bill's document, delivered as `delivery` says. */
function hasPrinter(till: PaidBillCloseTill, delivery: InvoiceDeliveryChoice | undefined) {
  return delivery === undefined
    ? !needsReceiptChoice(till.mayPrint(), till.equipment())
    : payInvoiceDeliveryOf(delivery, till.equipment(), till.mayPrint())?.by === "print";
}

const deliveryOf = (held: HeldInvoice | null): InvoiceDeliveryChoice | undefined =>
  held === null ? undefined : (held.delivery ?? { medium: "receipt" });

function mayGoToPrinter(
  till: PaidBillCloseTill,
  billId: string,
  options: InvoiceDeliveryOptions | null | undefined,
): boolean {
  if (till.mayPrint()) return true;
  const delivery = deliveryOf(till.invoice(billId));
  if (delivery?.medium === "email") return !!options?.printers.length;
  return hasPrinter(till, delivery);
}

/** Whether the bill's document, sent as the bill says, is one this device has printed; on a device
 * that may print, also with no printer assigned. */
export function documentToPrinter(till: PaidBillCloseTill, billId: string): boolean {
  const delivery = deliveryOf(till.invoice(billId));
  return delivery?.medium !== "email" && (till.mayPrint() || hasPrinter(till, delivery));
}

const emailUnderWay = ({ history }: InvoiceDeliveryStatus, to: string) =>
  history.some(
    ({ medium, designation, status, invoiceRecipientEmail = to }) =>
      medium === "email" &&
      invoiceRecipientEmail.toLowerCase() === to.toLowerCase() &&
      designation === "original" &&
      status !== "failed" &&
      status !== "unknown",
  );

/**
 * Closes a bill with nothing left to pay, once its full invoice's choice names the way pressed, and
 * sends its document. Undefined once the person who pressed has signed out: a receipt the box
 * answers with after that is printed, by a till that may, and never emailed; after a lost answer
 * nothing is sent.
 */
async function closePaidBill(
  till: PaidBillCloseTill,
  { billId, options }: PaidBillView,
  way: CloseWay,
  recipient: string,
): Promise<PaidBillClosing | undefined> {
  const [api, session, held] = [till.api(), till.operatorSession(), till.invoice(billId)];
  const live = () => till.operatorSession() === session;
  let delivery = deliveryOf(held);
  const saved = delivery?.medium === "email" ? delivery.recipient : undefined;
  const wanted = way === "email" ? recipient : undefined;
  const changed = delivery !== undefined && way !== "close" && saved !== wanted;
  let request: ReturnType<PaidBillCloseTill["request"]>;
  try {
    if (changed) {
      delivery =
        way === "email"
          ? { medium: "email", recipient }
          : options
            ? till.printDelivery(options)
            : { medium: "receipt" };
      await till.saveDelivery(billId, delivery);
      if (!live()) return undefined;
    }
    request = till.request(billId);
  } catch (cause) {
    return live() ? { refusal: refusalOf(cause), cause } : undefined;
  }
  const send = async (): Promise<PaidBillClosing | undefined> => {
    let ticket: TillSaleResult | null;
    const close = () => api.closeZeroBill(billId, request);
    try {
      ticket = await payWholeAfterAnswer(till.allergy(), billId, live, close);
      if (ticket === null) return undefined;
    } catch (cause) {
      return live() ? { refusal: refusalOf(cause), cause, again: send } : undefined;
    }
    const full = deliversAsFullInvoice(ticket);
    const documents = till.documentDelivery();
    const undelivered = (closed: "unassigned" | "unsent", reason: StringKey) => ({
      ticket,
      undelivered: {
        refunded: t("close_paid.closed"),
        why: t(reason),
        reason,
        closed,
        print: { send: () => api.printReceipt(billId) },
      },
    });
    if (way === "email") {
      let sent: boolean | void;
      if (full) {
        // The box emails a full invoice itself as it issues it.
        const read = await withinLimit(() => api.getInvoiceDeliveries(billId), READ_LIMIT_MS).catch(
          () => undefined,
        );
        sent = !read || emailUnderWay(read, recipient);
      } else {
        documents.payEmail.set(billId, recipient, session);
        sent = await withinLimit(
          async () => documents.printOwedReceipt(billId, live()),
          READ_LIMIT_MS,
        );
      }
      if (!live()) return undefined;
      return sent
        ? { ticket }
        : undelivered("unsent", full ? "invoice.not_delivered" : "paid.receipt_not_sent");
    }
    if (way === "print") {
      if (live() && !hasPrinter(till, delivery)) {
        const unassigned: StringKey = full
          ? "document.no_receipt_printer_assigned_invoice"
          : "document.no_receipt_printer_assigned";
        const role = till.equipment()?.roles.find((each) => each.role === "receipt");
        return undelivered("unassigned", receiptPrinterFault(role, unassigned)?.key ?? unassigned);
      }
      void documents.printOwedReceipt(billId, live());
    }
    return live() ? { ticket } : undefined;
  };
  return send();
}

interface PaidBillView {
  billId: string;
  session: number;
  /** Undefined while they are read; null when the read failed. */
  options?: InvoiceDeliveryOptions | null;
  busy: boolean;
  /** Another change to the bill is being saved, or read back. */
  changing?: boolean;
  emailing: boolean;
  refusal?: InvoiceEmailRefusal | undefined;
}

/** The buttons that close a bill with nothing left to pay, and the email window one of them opens. */
export class PaidBillClose {
  #view?: PaidBillView;
  /** Every bill's view with a close or a save out, kept while staff look at another bill. */
  readonly #busy = new Set<PaidBillView>();

  constructor(
    private readonly host: Pick<ReactiveControllerHost, "requestUpdate">,
    readonly till: PaidBillCloseTill,
  ) {}

  #current(billId: string): PaidBillView | undefined {
    return [this.#view, ...this.#busy].find(
      (view) => view?.billId === billId && view.session === this.till.operatorSession(),
    );
  }

  #open(billId: string): PaidBillView {
    const current = this.#current(billId);
    if (current) return current;
    const session = this.till.operatorSession();
    const view: PaidBillView = { billId, session, busy: false, emailing: false };
    this.#view = view;
    void readInvoiceDeliveryOptions(this.till.api(), billId).then((options) =>
      this.#update(view, { options }),
    );
    return view;
  }

  #update(view: PaidBillView, changes: Partial<PaidBillView>): void {
    Object.assign(view, changes);
    this.#busy[view.busy ? "add" : "delete"](view);
    this.host.requestUpdate();
  }

  /** The ways offered, neither when the document can go no way, and whether they are greyed. */
  buttons(billId: string): { print: boolean; email: boolean; waiting: boolean } {
    const { options, busy } = this.#open(billId);
    return {
      print: mayGoToPrinter(this.till, billId, options),
      email: options?.emailAvailable ?? true,
      waiting: busy || options === undefined,
    };
  }

  /** The buttons and the full invoice the bill closes as. `paid` is null while its payments are not
   * known; `held` is null for a bill that closes with a receipt whatever it is set up as. */
  closes(
    billId: string,
    paid: PaidSoFar | null,
    choices: { onChange(line?: HTMLElement): void; onReceipt(): void },
    held = this.till.invoice(billId),
  ) {
    const buttons = this.buttons(billId);
    const takesOrders = this.till.takesOrders();
    // The box saves another way for a full invoice only from a till that takes orders.
    const only = held && !takesOrders && (held.delivery?.medium === "email" ? "email" : "print");
    const delivery = only === "email" && buttons.email ? held?.delivery : undefined;
    const invoice = held && { ...held.recipient, delivery };
    const shown = payInvoiceOf(invoice, null, paid, this.till.receiptLimit());
    return {
      print: buttons.print && only !== "email",
      email: buttons.email && only !== "print",
      waiting: buttons.waiting,
      invoice: shown && {
        ...shown,
        ...choices,
        readOnly: !takesOrders || !this.till.fullInvoices(),
      },
    };
  }

  /** "email" only opens its window, but a till that takes no orders cannot save another address, so
   * its full invoice goes to the one saved; "close" is the lone Close bill. */
  async press(billId: string, way: CloseWay): Promise<void> {
    const view = this.#open(billId);
    if (view.busy || view.options === undefined) return;
    const saved = this.till.takesOrders() ? undefined : this.till.invoice(billId)?.delivery;
    const to = saved?.medium === "email" ? saved.recipient : undefined;
    this.till.say(undefined);
    if (way === "email" && !to) this.#update(view, { emailing: true, refusal: undefined });
    else await this.#close(view, way, to);
  }

  /** Makes another change to the bill, within the till's request limit, while its buttons are greyed.
   * A change that fails is said, then with `rereads` the bill is read again. */
  async save(
    billId: string,
    change: (signal: AbortSignal) => Promise<void>,
    rereads: boolean,
  ): Promise<void> {
    const view = this.#open(billId);
    if (view.busy || view.options === undefined) return;
    this.till.say(undefined);
    const { signal, done } = limited(TABLE_REQUEST_LIMIT_MS);
    const failed = async (cause: unknown) => {
      if (view.session === this.till.operatorSession()) {
        if (this.till.shows(billId)) this.till.say(refusalOf(cause));
        if (rereads) await this.till.refused(billId, cause);
      }
    };
    await this.hold(billId, () => change(signal).finally(done).catch(failed));
  }

  /** Greys the bill's buttons, if they have been drawn, while `run` changes the bill and reads it
   * again; runs nothing while a close or another change is out. */
  async hold(billId: string, run: () => Promise<void>): Promise<void> {
    const view = this.#current(billId);
    if (!view) return run();
    if (view.busy) return;
    this.#update(view, { busy: true, changing: true });
    try {
      await run();
    } finally {
      this.#update(view, { busy: false, changing: false });
    }
  }

  changing(billId: string): boolean {
    return this.#current(billId)?.changing === true;
  }

  /** Closes a bill whose own buttons were not pressed: its document goes as the bill says. */
  async closeAsSaved(billId: string): Promise<void> {
    const delivery = deliveryOf(this.till.invoice(billId));
    const session = this.till.operatorSession();
    const view: PaidBillView = { billId, session, options: null, busy: false, emailing: false };
    if (delivery?.medium === "email") await this.#close(view, "email", delivery.recipient);
    else await this.#close(view, "print");
  }

  emailStep(billId: string) {
    const view = this.#current(billId);
    if (!view?.emailing) return null;
    return {
      busy: view.busy,
      refusal: view.refusal,
      full: this.till.invoice(billId) !== null,
      send: (recipient: string) => this.#close(view, "email", recipient),
      cancel: () => this.#update(view, { emailing: false }),
    };
  }

  /** The person left the bill, so coming back does not find its email window open. */
  leave(): void {
    if (this.#view?.busy) this.#update(this.#view, { emailing: false });
    else this.#view = undefined;
  }

  async #close(view: PaidBillView, way: CloseWay, recipient = ""): Promise<void> {
    if (view.busy) return;
    this.#update(view, { busy: true, refusal: undefined });
    const closing = await closePaidBill(this.till, view, way, recipient);
    if (closing) await this.#answered(view, closing);
    this.#update(view, { busy: false });
  }

  async #answered(view: PaidBillView, closing: PaidBillClosing): Promise<void> {
    const { billId } = view;
    const shown = this.till.shows(billId);
    if ("refusal" in closing) {
      if (view.emailing) this.#update(view, { refusal: emailRefusalOf(closing) });
      else if (shown) this.till.say(closing.refusal);
      const { again, cause } = closing;
      let closed = await this.till.refused(billId, cause);
      if (!isNetworkFailure(cause)) return;
      if (!closed && !this.till.shows(billId)) {
        const read = (signal: AbortSignal) => this.till.api().getBillBalance(billId, { signal });
        const balance = await withinLimit(read, READ_LIMIT_MS).catch(() => undefined);
        // A settled bill answers a second close with its receipt; an open one would be closed by it.
        closed = balance?.status === "settled";
      }
      if (!closed || view.session !== this.till.operatorSession()) return;
      const answer = await again?.();
      if (answer === undefined || "refusal" in answer) return;
      if (this.till.shows(billId)) this.till.say(undefined);
      return this.#answered(view, answer);
    }
    this.#update(view, { emailing: false });
    const { ticket, undelivered } = closing;
    const opens = shown && this.till.mayPrint();
    if (undelivered && shown && !opens)
      this.till.say(
        deliversAsFullInvoice(ticket) ? "invoice.not_delivered" : "paid.receipt_not_sent",
      );
    await this.till.closed(billId, ticket, opens ? undelivered : undefined);
  }
}

export interface PaidBillButtons extends Pick<
  PaidBillClose,
  "press" | "emailStep" | "leave" | "changing"
> {
  closes(billId: string): ReturnType<PaidBillClose["closes"]>;
  /** Whether the customer page may offer a receipt: with nothing left to pay, only where the invoice
   * line above the closing buttons does. */
  receiptAllowed(billId: string): boolean;
  /** Runs a save, true if it may have reached the box, and greys drawn closing buttons until the bill
   * is then read again; runs nothing while a close or another change to the bill is out. */
  hold(billId: string, run: () => Promise<boolean>): Promise<void>;
}
