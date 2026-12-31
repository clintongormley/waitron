import type { ReactiveControllerHost } from "lit";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import type {
  InvoiceDeliveryChoice,
  CorrectionDue,
  InvoiceDeliveryOptions,
  InvoiceDeliveryStatus,
} from "../api/invoice-delivery-api.js";
import type { RefundReceiptChoice, ZeroCloseResult } from "../api/payments-api.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import { readInvoiceDeliveryOptions } from "../screens/invoice-details-view.js";
import { receiptPrinterFault } from "../screens/receipt-printer-note.js";
import {
  deliversAsFullInvoice,
  invoiceDeliveryRefusalOf,
  originalMayHaveArrived,
} from "../screens/ticket-delivery.js";
import type { TillDocumentDelivery } from "../screens/till-document-delivery.js";
import { errorText } from "../widgets/counter-error-message.js";
import type { RefundReceiptOffer } from "../widgets/bill-refund-delivery.js";
import type { CloseBillStep } from "../widgets/close-bill-dialog.js";
import type { InvoiceEmailRefusal } from "../widgets/invoice-email-dialog.js";
import { needsReceiptChoice } from "../widgets/pay-delivery.js";
import type { CounterError } from "./counter-error.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./draft-request.js";
import { shownInvoiceOf, type HeldInvoice } from "./held-invoice.js";
import { payInvoiceDeliveryOf, payInvoiceOf, type PaidSoFar } from "./pay-invoice-choice.js";
import { payWholeAfterAnswer } from "./payment-allergy.js";
import { counterError } from "./refusal-errors.js";
import type { SettlementDocument } from "./till-app-types.js";
import { withinLimit } from "./write-answer.js";

type Undelivered = NonNullable<SettlementDocument["undelivered"]> & { reason: StringKey };
export type CloseWay = "print" | "email" | "close";

/** What closing a bill reads and changes in the till. */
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
  emptyAfterPayment?(billId: string): boolean;
  /** For a bill reopened after its receipt or invoice, what differs after every change to it or its
   * money; undefined for any other. */
  reopened?(billId: string): string | undefined;
  /** The revision of a reopened bill with money left to pay or give back, which Close closes as it
   * stands; undefined for any other. */
  unsettled?(billId: string): number | undefined;
  /** Whether the order on screen holds a change the box has not been told of. */
  unsaved?(): boolean;
  documentDelivery(): Pick<TillDocumentDelivery, "payEmail" | "printOwedReceipt">;
  shows(billId: string): boolean;
  /** Shows why the bill was refused, or that its document did not go; undefined clears it. */
  say(error: CounterError | undefined): void;
  /** Says a reopened bill still to be settled was issued, or with `lost` that the box did not answer
   * and the bill reads closed. */
  issued?(billId: string, lost?: CounterError): void;
  /** Refused, or not answered: the bill is read again, and the buttons wait for it. Resolves true
   * when that finds it closed. */
  refused(billId: string, cause: unknown): Promise<boolean>;
  /** `undelivered` is set when a till that may print could not send the document of a bill still on
   * screen. The buttons wait for the bill to be read again. */
  closed(
    billId: string,
    ticket: ZeroCloseResult | undefined,
    undelivered?: Undelivered,
  ): void | Promise<void>;
}

type Issued = { lost?: CounterError | undefined };
type PaidBillClosing =
  | { ticket: ZeroCloseResult | undefined; undelivered?: Undelivered; issued?: Issued }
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

/** What closes a reopened bill: a correction of its receipt or invoice, a new invoice for the
 * customer waiting, or, unchanged, nothing. */
export function correctionOf(
  till: PaidBillCloseTill,
  billId: string,
  options: InvoiceDeliveryOptions | null | undefined,
): "receipt" | "invoice" | "new" | "unchanged" | undefined {
  if (till.reopened?.(billId) === undefined) return undefined;
  if (options?.nothingToCorrect) return "unchanged";
  if (options?.correctionDue) return documentDue(options.correctionDue);
  return till.invoice(billId) !== null ? "invoice" : "receipt";
}

/** The document `due` files: a correction of the receipt or invoice there is, or a new invoice. */
export function documentDue({ files, fullInvoice }: CorrectionDue) {
  if (files === "new") return "new";
  return fullInvoice ? "invoice" : "receipt";
}

/** What says the document of a bill closed did not go. */
export const UNSENT = {
  receipt: "paid.receipt_not_sent",
  invoice: "invoice.corrective_not_delivered",
  new: "invoice.not_delivered",
} as const;

/** Why the document can go no way at all. */
export const NO_WAY = {
  receipt: "payment.receipt_no_way",
  invoice: "customer_change.correction_unsendable",
  new: "payment.invoice_no_way",
} as const;

/** The document `ticket` is, named as {@link documentDue} names it. */
export const documentOf = (ticket: ZeroCloseResult) =>
  ticket.correction
    ? documentDue(ticket.correction)
    : ticket.invoiceType === "F1"
      ? "new"
      : documentDue({ fullInvoice: deliversAsFullInvoice(ticket) });

export const unsentOf = (ticket: ZeroCloseResult) => UNSENT[documentOf(ticket)];

const emailUnderWay = ({ history }: InvoiceDeliveryStatus, to: string) =>
  history.some(
    ({ medium, designation, status, invoiceRecipientEmail = to }) =>
      medium === "email" &&
      invoiceRecipientEmail.toLowerCase() === to.toLowerCase() &&
      designation === "original" &&
      status !== "failed" &&
      status !== "unknown",
  );

/** Whether what closes the bill is a full invoice, or corrects one. */
const closesInvoice = (till: PaidBillCloseTill, { billId, options }: PaidBillView) =>
  (correctionOf(till, billId, options) ?? (till.invoice(billId) && "invoice") ?? "receipt") !==
  "receipt";

/** The window over a bill closed with its document not sent, and what prints it from there. */
function undeliveredDocument(
  api: TillApi,
  billId: string,
  ticket: ZeroCloseResult,
  closed: "unassigned" | "unsent",
  said: Undelivered,
) {
  const { correction } = ticket;
  return {
    ticket,
    undelivered: {
      ...said,
      closed,
      print: {
        send: (printerId?: string) =>
          correction
            ? api.reprintTransaction(correction.saleId, undefined, printerId)
            : said.correction
              ? api.reprint(billId)
              : api.printReceipt(billId),
      },
    },
  };
}

function noPrinterReason(till: PaidBillCloseTill, full: boolean): StringKey {
  const none: StringKey = full
    ? "document.no_receipt_printer_assigned_invoice"
    : "document.no_receipt_printer_assigned";
  const role = till.equipment()?.roles.find((each) => each.role === "receipt");
  return receiptPrinterFault(role, none)?.key ?? none;
}

/** What to say, after `closed`, of the correction the box filed and delivered itself as it closed a
 * reopened bill. */
function correctionDelivered(
  till: PaidBillCloseTill,
  api: TillApi,
  billId: string,
  ticket: ZeroCloseResult,
  way: CloseWay,
  recipient: string,
  closed: string,
): { ticket: ZeroCloseResult; undelivered?: Undelivered } {
  const { correction } = ticket;
  if (!correction) return { ticket };
  const said = (reason: StringKey) => ({
    refunded: closed,
    why: t(reason),
    reason,
    correction: true as const,
  });
  const undelivered = (kind: "unassigned" | "unsent", reason: StringKey) =>
    undeliveredDocument(api, billId, ticket, kind, said(reason));
  const reason = unsentOf(ticket);
  const { way: went, recipient: to = recipient } = correction;
  const elsewhere = went === "printed" || to.toLowerCase() !== recipient.toLowerCase();
  if (went === "emailed" && way === "print") return undelivered("unsent", "table.row_not_printed");
  if (went === "printed" || went === "emailed")
    return way === "email" && elsewhere ? { ticket, undelivered: said(reason) } : { ticket };
  return way !== "email" && !hasPrinter(till, undefined)
    ? undelivered("unassigned", noPrinterReason(till, correction.fullInvoice))
    : undelivered("unsent", reason);
}

/** Whether the original of a closed bill's document never went out, which the box prints only when
 * asked for the original. False when that cannot be read. */
async function originalOwed(api: TillApi, billId: string, ticket: ZeroCloseResult) {
  const read = <T>(work: () => Promise<T>) =>
    withinLimit(work, READ_LIMIT_MS).catch(() => undefined);
  if (deliversAsFullInvoice(ticket))
    return (await read(() => api.getInvoiceDeliveries(billId)))?.originalCompleted === false;
  // Asked for a copy of a corrected receipt that never went out, the box prints its original.
  if (ticket.corrects) return false;
  const [print, emails] = await Promise.all([
    read(() => api.getReceiptPrintStatus(billId)),
    read(() => api.getReceiptEmailDeliveries(billId)),
  ]);
  return print?.status === "not_queued" && emails !== undefined && !originalMayHaveArrived(emails);
}

/** What to say, after `closed`, of the paper asked for of a reopened bill that filed nothing. The box
 * leaves it to the till to know that no printer took it. */
async function alreadyIssued(
  till: PaidBillCloseTill,
  api: TillApi,
  billId: string,
  ticket: ZeroCloseResult,
  closed: string,
): Promise<{ ticket: ZeroCloseResult; undelivered?: Undelivered }> {
  if (hasPrinter(till, undefined)) return { ticket };
  const reason = noPrinterReason(till, deliversAsFullInvoice(ticket));
  const said = {
    refunded: closed,
    why: t(reason),
    reason,
    ...(!(await originalOwed(api, billId, ticket)) && { correction: true as const }),
  };
  return undeliveredDocument(api, billId, ticket, "unassigned", said);
}

/** Closes a reopened bill with money left to pay or give back: printed, emailed, or as it was. Sent
 * once: a second send would find the bill closed. */
async function closeUnsettledBill(
  till: PaidBillCloseTill,
  view: PaidBillView,
  expectedRevision: number,
  close: { how: "email"; recipient: string; requestKey: string } | { how: "print" | "unchanged" },
): Promise<PaidBillClosing | undefined> {
  const [api, session] = [till.api(), till.operatorSession()];
  const { billId } = view;
  const said = t("bill.issued");
  const issued = (lost?: CounterError) => close.how !== "unchanged" && { issued: { lost } };
  const { signal, done } = limited(TABLE_REQUEST_LIMIT_MS);
  let answer: PaidBillClosing;
  try {
    if (till.unsaved?.()) throw { code: "draft.out_of_date" };
    const sent = { ...close, expectedRevision };
    const { invoice, correction } = await api.closeReopenedBill(billId, sent, { signal });
    const ticket = close.how === "print" ? invoice : undefined;
    if (ticket && till.mayPrint())
      answer = {
        ...(correction
          ? correctionDelivered(till, api, billId, { ...ticket, correction }, "print", "", said)
          : await alreadyIssued(till, api, billId, ticket, said)),
        ...issued(),
      };
    // A till that may not print has nothing to offer for a document listed under Alerts, and where
    // nothing was filed, nothing was issued either.
    else answer = { ticket: undefined, ...((!ticket || correction) && issued()) };
  } catch (cause) {
    const { code } = invoiceDeliveryRefusalOf(cause);
    // The shared words for this code speak of a payment, and none is taken here.
    const refusal =
      code !== "invoice_delivery.email_unavailable"
        ? refusalOf(cause)
        : closesInvoice(till, view)
          ? { code }
          : "paid.receipt_unavailable";
    answer = { refusal, cause, again: async () => ({ ticket: undefined, ...issued(refusal) }) };
  } finally {
    done();
  }
  return till.operatorSession() === session ? answer : undefined;
}

/**
 * Closes a bill with nothing left to pay, once its full invoice's choice names the way pressed, and
 * sends its document. Undefined once the person who pressed has signed out: a receipt the box
 * answers with after that is printed, by a till that may, and never emailed; after a lost answer
 * nothing is sent.
 */
async function closePaidBill(
  till: PaidBillCloseTill,
  view: PaidBillView,
  way: CloseWay,
  recipient: string,
): Promise<PaidBillClosing | undefined> {
  const { billId, options } = view;
  const unsettled = till.unsettled?.(billId);
  if (unsettled !== undefined) {
    const requestKey = crypto.randomUUID();
    return closeUnsettledBill(
      till,
      view,
      unsettled,
      way === "email"
        ? { how: way, recipient, requestKey }
        : { how: way === "close" ? "unchanged" : way },
    );
  }
  const [api, session] = [till.api(), till.operatorSession()];
  const reopened = till.reopened?.(billId) !== undefined;
  const held = reopened ? null : till.invoice(billId);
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
    if (till.emptyAfterPayment?.(billId)) request = { ...request, emptyAfterPayment: true };
    if (reopened && way !== "close") {
      const receipt: RefundReceiptChoice =
        way === "email" ? { medium: "email", recipient } : { medium: "print" };
      request = { ...request, receipt };
    }
  } catch (cause) {
    return live() ? { refusal: refusalOf(cause), cause } : undefined;
  }
  const send = async (): Promise<PaidBillClosing | undefined> => {
    let ticket: ZeroCloseResult | null | undefined;
    const close = () => api.closeZeroBill(billId, request);
    try {
      ticket = await payWholeAfterAnswer(till.allergy(), billId, live, close);
      if (ticket === null) {
        if (changed && live()) await till.refused(billId, null);
        return undefined;
      }
    } catch (cause) {
      return live() ? { refusal: refusalOf(cause), cause, again: send } : undefined;
    }
    if (!ticket) return live() ? { ticket } : undefined;
    const { correction } = ticket;
    const full = correction?.fullInvoice ?? deliversAsFullInvoice(ticket);
    const documents = till.documentDelivery();
    const closed = t("close_paid.closed");
    if (reopened)
      return live()
        ? correctionDelivered(till, api, billId, ticket, way, recipient, closed)
        : undefined;
    const undelivered = (kind: "unassigned" | "unsent", reason: StringKey) =>
      undeliveredDocument(api, billId, ticket, kind, {
        refunded: closed,
        why: t(reason),
        reason,
        ...(correction && { correction: true as const }),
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
      return sent ? { ticket } : undelivered("unsent", unsentOf(ticket));
    }
    if (way === "print") {
      documents.payEmail.clear(billId);
      if (live() && !hasPrinter(till, delivery))
        return undelivered("unassigned", noPrinterReason(till, full));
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
  /** Ends once `options` were read, or a newer read replaced this one. */
  read?: Promise<void>;
  /** What `till.reopened` said when they were asked for. */
  reopened: string | undefined;
  busy: boolean;
  /** Another change to the bill is being saved, or read back. */
  changing?: boolean;
  /** A close of a reopened bill still to be settled is out. */
  closing?: boolean;
  /** What is open over the bill: the window an email's address is typed in, or Close's page. */
  window?: "email" | "close" | undefined;
  refusal?: InvoiceEmailRefusal | undefined;
}

/** What closes a bill, and the email window or the page one way opens. */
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
    const reopened = this.till.reopened?.(billId);
    let view = this.#current(billId);
    if (view && (view.busy || view.reopened === reopened)) return view;
    if (view) Object.assign(view, { reopened, options: undefined });
    else {
      const session = this.till.operatorSession();
      this.#view = view = { billId, session, reopened, busy: false };
    }
    const asked = view;
    view.read = readInvoiceDeliveryOptions(this.till.api(), billId).then((options) => {
      if (asked.reopened === reopened) this.#update(asked, { options });
    });
    return view;
  }

  #update(view: PaidBillView, changes: Partial<PaidBillView>): void {
    Object.assign(view, changes);
    this.#busy[view.busy ? "add" : "delete"](view);
    this.host.requestUpdate();
  }

  /** The ways offered, neither when the document can go no way, and whether they are greyed. */
  buttons(billId: string) {
    const { options, busy } = this.#open(billId);
    const waiting = busy || options === undefined;
    const correction = correctionOf(this.till, billId, options);
    if (correction === "unchanged") return { print: false, email: false, waiting, correction };
    return {
      print: correction ? this.till.mayPrint() : mayGoToPrinter(this.till, billId, options),
      email: options?.emailAvailable ?? true,
      waiting,
      ...(correction && { correction }),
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
    if (this.till.emptyAfterPayment?.(billId))
      return { ...buttons, print: false, email: false, emptyAfterPayment: true, invoice: null };
    if (buttons.correction) return { ...buttons, invoice: null };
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
   * its full invoice goes to the one saved; "close" is the lone Close bill, or Close, which opens its
   * page once a reopened bill still to be settled has changed. */
  async press(billId: string, way: CloseWay): Promise<void> {
    const view = this.#open(billId);
    if (view.busy || view.options === undefined) return;
    const mayChoose = this.till.takesOrders() || view.reopened !== undefined;
    const saved = mayChoose ? undefined : this.till.invoice(billId)?.delivery;
    const to = saved?.medium === "email" ? saved.recipient : undefined;
    this.till.say(undefined);
    const asks =
      way === "close" &&
      this.till.unsettled?.(billId) !== undefined &&
      !view.options?.nothingToCorrect;
    if (asks) this.#update(view, { window: "close", refusal: undefined });
    else if (way === "email" && !to) this.#update(view, { window: "email", refusal: undefined });
    else await this.#close(view, way, to);
  }

  /** Presses Close on a bill just shown, once what it would file is read. */
  async closeOnceRead(billId: string): Promise<void> {
    let view = this.#open(billId);
    while (view.options === undefined) {
      await view.read;
      if (!this.till.shows(billId) || view.session !== this.till.operatorSession()) return;
      view = this.#open(billId);
    }
    await this.press(billId, "close");
  }

  /** Makes another change to the bill, within the till's request limit, while its buttons are greyed.
   * A change that fails is said, then with `rereads` the bill is read again. */
  async save(
    billId: string,
    change: (signal: AbortSignal) => Promise<void>,
    rereads: boolean,
    words: (cause: unknown) => CounterError = refusalOf,
  ): Promise<void> {
    const view = this.#open(billId);
    if (view.busy) return;
    this.till.say(undefined);
    view.refusal = undefined;
    const { signal, done } = limited(TABLE_REQUEST_LIMIT_MS);
    const failed = async (cause: unknown) => {
      if (view.session === this.till.operatorSession()) {
        const refusal = words(cause);
        if (view.window === "close")
          this.#update(view, { refusal: emailRefusalOf({ refusal, cause }) });
        else if (this.till.shows(billId)) this.till.say(refusal);
        if (rereads) await this.till.refused(billId, cause);
      }
    };
    await this.hold(billId, () => change(signal).finally(done).catch(failed));
  }

  /** Greys the bill's buttons while `run` changes the bill and reads it again; runs nothing
   * while a close or another change is out. A bill with no buttons read yet just runs it. */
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

  /** A close of the bill, or another change to it, is out. */
  busy(billId: string): boolean {
    return this.#current(billId)?.busy === true;
  }

  changing(billId: string): boolean {
    return this.#current(billId)?.changing === true;
  }

  /** The bill this sign-in's Close is out for, until it is read again. */
  closing(): string | null {
    const session = this.till.operatorSession();
    const out = [...this.#busy].find((view) => view.closing && view.session === session);
    return out?.billId ?? null;
  }

  /** Closes a bill whose own buttons were not pressed: its document goes as the bill says. */
  async closeAsSaved(billId: string): Promise<void> {
    const delivery = deliveryOf(this.till.invoice(billId));
    const session = this.till.operatorSession();
    const reopened = this.till.reopened?.(billId);
    const step = { options: null, busy: false };
    const view: PaidBillView = { billId, session, reopened, ...step };
    if (reopened !== undefined) await this.#close(view, "close");
    else if (delivery?.medium === "email") await this.#close(view, "email", delivery.recipient);
    else await this.#close(view, "print");
  }

  emailStep(billId: string) {
    const view = this.#current(billId);
    if (view?.window !== "email") return null;
    const correction = correctionOf(this.till, billId, view.options);
    const address = correction && view.options?.correctionDue?.emailedTo;
    return {
      busy: view.busy,
      refusal: view.refusal,
      full: closesInvoice(this.till, view),
      ...(correction && { correction }),
      ...(address && { address }),
      send: (recipient: string) => this.#close(view, "email", recipient),
      cancel: () => this.#update(view, { window: undefined }),
    };
  }

  /** Close's page; null while it is not open. */
  closeStep(billId: string) {
    const view = this.#current(billId);
    if (view?.window !== "close") return null;
    // Paid, or closed at another till, under the page.
    if (this.till.unsettled?.(billId) === undefined && !view.busy) {
      view.window = undefined;
      return null;
    }
    const { options } = this.#open(billId);
    const nothing = options?.nothingToCorrect === true;
    const offer = options === undefined || nothing ? null : this.#offer(billId, options);
    const goes = !offer || offer.mayPrint || offer.emailAvailable;
    return {
      busy: view.busy && !view.changing,
      waiting: view.changing === true || options === undefined,
      refusal: view.refusal?.text,
      offer,
      customer: shownInvoiceOf(this.till.invoice(billId)),
      invoiceOffered: this.till.fullInvoices() && this.till.takesOrders() && goes,
      send: (recipient: string) =>
        void this.#close(view, nothing ? "close" : recipient ? "email" : "print", recipient),
      cancel: () => this.#update(view, { window: undefined }),
    };
  }

  #offer(billId: string, options: InvoiceDeliveryOptions | null): RefundReceiptOffer {
    const fullInvoice = this.till.invoice(billId) !== null;
    const correctionDue = options?.correctionDue ?? { fullInvoice };
    // An office printer takes a full invoice on a till with no receipt printer of its own.
    const office = documentDue(correctionDue) !== "receipt" && !!options?.printers.length;
    return {
      extra: "0.00",
      mayPrint: this.till.mayPrint(),
      equipment: office ? null : this.till.equipment(),
      emailAvailable: options?.emailAvailable ?? true,
      correctionDue,
    };
  }

  /** The person left the bill, so coming back does not find its window open. */
  leave(): void {
    if (this.#view?.busy) this.#update(this.#view, { window: undefined });
    else this.#view = undefined;
  }

  async #close(view: PaidBillView, way: CloseWay, recipient = ""): Promise<void> {
    if (view.busy) return;
    const closing = this.till.unsettled?.(view.billId) !== undefined;
    this.#update(view, { busy: true, closing, refusal: undefined });
    const closed = await closePaidBill(this.till, view, way, recipient);
    if (closed) await this.#answered(view, closed);
    this.#update(view, { busy: false, closing: false });
  }

  async #answered(view: PaidBillView, closing: PaidBillClosing): Promise<void> {
    const { billId } = view;
    const shown = this.till.shows(billId);
    if ("refusal" in closing) {
      // The till asks about a copied bill in a window of its own.
      if (invoiceDeliveryRefusalOf(closing.cause).code === "copied_bill.unanswered")
        this.#update(view, { window: undefined });
      else if (view.window) this.#update(view, { refusal: emailRefusalOf(closing) });
      else if (shown) this.till.say(closing.refusal);
      const { again, cause } = closing;
      // Read again at the same revision, the bill would still say nothing changed.
      if (
        invoiceDeliveryRefusalOf(cause).code === "bill.changed_since_last_close" &&
        view.options
      ) {
        const options = { ...view.options };
        delete options.nothingToCorrect;
        view.options = options;
      }
      let closed = await this.till.refused(billId, cause);
      if (!isNetworkFailure(cause)) {
        if (closed && view.window && view.session === this.till.operatorSession()) {
          this.#update(view, { window: undefined });
          if (this.till.shows(billId)) this.till.say(closing.refusal);
        }
        return;
      }
      if (!closed && !this.till.shows(billId)) {
        const read = (signal: AbortSignal) => this.till.api().getBillBalance(billId, { signal });
        const balance = await withinLimit(read, READ_LIMIT_MS).catch(() => undefined);
        // Repeating the request on an open bill would close it.
        closed = balance?.status === "settled";
      }
      if (!closed || view.session !== this.till.operatorSession()) return;
      const answer = await again?.();
      if (answer === undefined || "refusal" in answer) return;
      if (this.till.shows(billId)) this.till.say(undefined);
      return this.#answered(view, answer);
    }
    this.#update(view, { window: undefined });
    const { ticket, undelivered, issued } = closing;
    if (issued) this.till.issued?.(billId, issued.lost);
    const opens = shown && this.till.mayPrint();
    if (ticket && undelivered && shown && !opens) this.till.say(unsentOf(ticket));
    await this.till.closed(billId, ticket, opens ? undelivered : undefined);
  }
}

export interface PaidBillButtons extends Pick<
  PaidBillClose,
  "buttons" | "press" | "emailStep" | "leave" | "changing" | "closing"
> {
  closes(billId: string): ReturnType<PaidBillClose["closes"]>;
  closeStep(billId: string): CloseBillStep | null;
  /** Shows the bill, then presses its Close. */
  closeShowing(billId: string): Promise<void>;
  /** Opens a reopened bill's customer, or its receipt to be made a full invoice. */
  changeCustomer(billId: string): void;
  /** Whether the customer page may offer a receipt: with nothing left to pay, only where the invoice
   * line above the closing buttons does. */
  receiptAllowed(billId: string): boolean;
  /** Runs a save, true if it may have reached the box, and greys drawn closing buttons until the bill
   * is then read again; runs nothing while a close or another change to the bill is out. */
  hold(billId: string, run: () => Promise<boolean>): Promise<void>;
}
