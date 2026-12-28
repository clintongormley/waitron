import { html, nothing, type ReactiveControllerHost } from "lit";
import { CustomerChange } from "./state/customer-change.js";
import "./widgets/customer-change-screen.js";
import type { TillApi } from "./api/client.js";
import type { BillOrigin } from "./customer-change-flow-bill.js";
import type { CustomerChangeOpen } from "./screens/till-receipt-customer-change.js";
import type { CustomerChangeDocument, CustomerChangeOutcome } from "./api/customer-change-api.js";
import type { WaitingChange } from "./api/full-invoice-reissue-api.js";
import type { InvoiceDeliveryAttempt, InvoiceDeliveryStatus } from "./api/invoice-delivery-api.js";
import { customerChangeEnd, customerChangeParts } from "./state/customer-change-words.js";
import { NO_END_PARTS, type EndLineParts } from "./screens/till-receipt-screen.js";
import { DELIVERY_REREAD_MS, invoicePrintDestination } from "./screens/ticket-delivery.js";
import {
  endLineResendControls,
  resendRefusal,
  type EndLineResend,
} from "./widgets/end-line-resend.js";

export interface CustomerChangeFlowDeps {
  host: ReactiveControllerHost;
  api(): Pick<
    TillApi,
    | "changeCustomer"
    | "listApprovers"
    | "retryTransactionEmail"
    | "reprintTransaction"
    | "getTransactionDeliveries"
    | "printTransactionInvoice"
  >;
  lookupAddress: TillApi["addressLookup"];
  /** The number heading the ticket the screen goes back to. */
  invoiceNumber(): string;
  /** Opens a sale's ticket as Find a bill opens a row; whether the ticket now shows that sale,
   * read afresh. */
  openInvoice(saleId: string): Promise<boolean>;
  /** Opens the reopened bill the ticket belongs to, read afresh; whether it did. */
  openBill(): Promise<boolean>;
  /** Hands focus back to the ticket, or to the end line's `control` (the name after its
   * `data-end-line-`) once a press of it is refused. */
  focusTicket(control?: string): void;
  /** Has the ticket's Change customer offer read again. */
  readOffer(): void;
  /** The receipt the ticket shows now: a new object at each opening. */
  receipt(): object | null;
  /** Whether this till may print receipts. */
  printsReceipts(): boolean;
  /** The ticket's own latest read of `saleId`'s deliveries, undefined before its first, while the
   * ticket reads that sale's deliveries itself; null otherwise. */
  ticketDeliveries(saleId: string): { status: InvoiceDeliveryStatus | null | undefined } | null;
}

/** The end line on the ticket the change left, and what it says. */
interface Done {
  receipt: object;
  outcome: CustomerChangeOutcome;
  old: string;
  /** The document that could not be sent, offered again under the line; null when not offered. */
  resend: EndLineResend | null;
  /** Whether a failed send may be offered again under the line: on a till that prints receipts,
   * and not where the ticket shows the document. */
  offers: boolean;
  /** Whether the ticket has read a newer attempt than the undelivered one the line reported. */
  superseded?: true;
  line: string;
  parts: EndLineParts;
}

/** The document whose sending the end line reports: the corrective, or a move's new invoice. */
const sentDocument = (outcome: CustomerChangeOutcome) =>
  outcome.kind === "details" ? outcome.corrective : outcome.invoice;

function withSent(
  outcome: CustomerChangeOutcome,
  sent: InvoiceDeliveryAttempt | null,
): CustomerChangeOutcome {
  return outcome.kind === "details"
    ? { ...outcome, corrective: { ...outcome.corrective, sent } }
    : { ...outcome, invoice: { ...outcome.invoice, sent } };
}

/** Causes a resend meets again until someone changes the box's mail settings. STARTTLS is not
 * here: its code also covers the server's 454, a temporary refusal (`smtp-failure.ts`). */
const SETTINGS_FAULTS = new Set([
  "mail.not_set_up",
  "mail.no_receipt_contact",
  "email.test_login_refused",
  "email.test_login_required",
  "email.test_certificate_untrusted",
  "email.test_tls_refused",
]);

/** Whether `sent` is still being sent and can be followed by its id; `#resend`'s reprint has none. */
const underWay = (sent: InvoiceDeliveryAttempt | null | undefined) =>
  sent?.id != null && (sent.status === "queued" || sent.status === "sending");

const underWayFailedOrUnknown = (sent: InvoiceDeliveryAttempt | null) =>
  sent?.status === "queued" ||
  sent?.status === "sending" ||
  sent?.status === "failed" ||
  sent?.status === "unknown";

/** Whether `sent` failed for a cause an unchanged resend cannot get past. */
const emailCannotWork = (sent: InvoiceDeliveryAttempt | null) =>
  sent?.emailFailure !== undefined && SETTINGS_FAULTS.has(sent.emailFailure);

/** Change customer over the past invoice Find a bill shows, opened by its `customer-change-open`, or
 * over a reopened bill, opened by Change or by Full invoice in its ⋮. */
export class CustomerChangeFlow {
  readonly #deps: CustomerChangeFlowDeps;
  #open: CustomerChange | null = null;
  #done: Done | null = null;
  /** The receipt the ticket showed when the screen opened. */
  #from: object | null = null;
  /** The reopened bill's screen, when the bill opened this one. */
  #origin: BillOrigin | undefined;
  /** The change waiting for the invoice to open again; dropped by a sign-out or a new opening. */
  #pending: object | null = null;
  #following: ReturnType<typeof setTimeout> | undefined;

  constructor(deps: CustomerChangeFlowDeps) {
    this.#deps = deps;
  }

  start({ saleId, view }: CustomerChangeOpen, origin?: BillOrigin): void {
    this.#open = new CustomerChange(saleId, view);
    this.#origin = origin;
    this.#from = this.#deps.receipt();
    this.#done = this.#pending = null;
    this.#deps.host.requestUpdate();
  }

  /** Drops the screen, as a sign-out must. */
  close(): void {
    this.#open = this.#from = null;
    this.#origin = undefined;
    this.#done = this.#pending = null;
    clearTimeout(this.#following);
    this.#deps.host.requestUpdate();
  }

  /** The end line for the ticket's receipt: on the opening the change made or, when that fails, on
   * the ticket it was made from; "" on any other. */
  lineFor(receipt: object | null): string {
    return this.#done !== null && this.#done.receipt === receipt ? this.#done.line : "";
  }

  /** The document numbers `lineFor` names for the same receipt, and whether it says a send failed. */
  partsFor(receipt: object | null): EndLineParts {
    return this.#done !== null && this.#done.receipt === receipt ? this.#done.parts : NO_END_PARTS;
  }

  #left(open: CustomerChange, outcome?: CustomerChangeOutcome | WaitingChange): void {
    if (this.#open !== open) return;
    const [from, origin] = [this.#from, this.#origin];
    this.close();
    // Also when left: an earlier press that got no answer may have reached the box.
    if (origin !== undefined) return void origin.hold(async () => {}).then(() => origin.focus());
    if (outcome === undefined) {
      this.#deps.readOffer();
      return this.#deps.focusTicket();
    }
    if (!("corrective" in outcome)) {
      void this.#deps.openBill().then((opened) => {
        if (opened || this.#deps.receipt() !== from) return;
        this.#deps.readOffer();
        this.#deps.focusTicket();
      });
      return;
    }
    const old = open.view.latestNumber;
    const pending = (this.#pending = {});
    const shown = outcome.kind === "reissued" ? outcome.invoice.saleId : open.saleId;
    void this.#deps.openInvoice(shown).then((opened) => {
      const receipt = this.#deps.receipt();
      // Still the ticket the change was made from, showing what the box held before it.
      const stayed = !opened && receipt !== null && receipt === from;
      if ((opened || stayed) && this.#pending === pending && receipt !== null) {
        // A ticket showing the document offers its own sending again.
        const offers =
          this.#deps.printsReceipts() && !(opened && sentDocument(outcome).saleId === shown);
        this.#show({ receipt, outcome, old, offers, resend: null, line: "", parts: NO_END_PARTS });
        this.ticketDeliveriesRead();
      }
      if (stayed) this.#deps.readOffer();
      this.#deps.focusTicket();
    });
  }

  #show(done: Done): void {
    const document = sentDocument(done.outcome);
    const offered = done.offers && customerChangeParts(done.outcome).failed;
    const print = done.outcome.kind === "details" ? ("reprint" as const) : null;
    const resend = offered ? { document, sendAgain: null, print, busy: false, refusal: "" } : null;
    this.#draw({ ...done, resend });
    if (offered) void this.#offerWays(done.receipt, document);
  }

  #follow(receipt: object, document: CustomerChangeDocument): void {
    clearTimeout(this.#following);
    this.#following = setTimeout(() => void this.#reread(receipt, document), DELIVERY_REREAD_MS);
  }

  /** Rereads the document's deliveries while the line still says it is being sent, and redraws the
   * line from the attempt once that is no longer being sent. */
  async #reread(receipt: object, document: CustomerChangeDocument): Promise<void> {
    const onLine = () =>
      this.#done?.receipt === receipt &&
      sentDocument(this.#done.outcome) === document &&
      this.#deps.receipt() === receipt;
    if (!onLine()) return;
    let current;
    try {
      current = (await this.#deps.api().getTransactionDeliveries(document.saleId)).current;
    } catch {
      current = undefined;
    }
    if (!onLine()) return;
    if (!this.#settle(document, current)) this.#follow(receipt, document);
  }

  /** Has the line take the ticket's latest delivery read: the end of the send it says is under way
   * or, once a newer attempt follows one under way, failed or unknown, only that the document was
   * issued. The ticket reports that attempt itself, but not why an email failed, so the line still
   * gives the cause while no original has been delivered. */
  ticketDeliveriesRead(): void {
    const done = this.#done;
    if (done === null || this.#deps.receipt() !== done.receipt) return;
    const document = sentDocument(done.outcome);
    const { sent } = document;
    const status = this.#deps.ticketDeliveries(document.saleId)?.status;
    const current = status?.current;
    if (status == null || current == null) return;
    if (!done.superseded && (current.id === sent?.id || !underWayFailedOrUnknown(sent))) {
      if (underWay(sent)) this.#settle(document, current);
      return;
    }
    const failed =
      current.medium === "email" && current.status === "failed" && !status.originalCompleted
        ? current
        : null;
    if (failed?.id === sent?.id) return;
    this.#show({ ...done, superseded: true, outcome: withSent(done.outcome, failed) });
  }

  /** Redraws the line from `current` once that is no longer being sent; whether it did. */
  #settle(
    document: CustomerChangeDocument,
    current: InvoiceDeliveryAttempt | null | undefined,
  ): boolean {
    if (current == null || underWay(current)) return false;
    // The read names the address only to a till that may deliver invoices; the answer named it, for
    // its own attempt.
    const known = current.id === document.sent?.id ? document.sent : undefined;
    const email = current.invoiceRecipientEmail ?? known?.invoiceRecipientEmail;
    const sent =
      current.medium === "email" && email !== undefined
        ? { ...current, invoiceRecipientEmail: email }
        : current;
    this.#show({ ...this.#done!, outcome: withSent(this.#done!.outcome, sent) });
    return true;
  }

  /** Adds what Find a bill's delivery read of the document offers: Send again where the box offers
   * the failed email again, which it does only while it can email the document, and Print for a
   * move's new invoice on the printer it offers. Neither is added while the read fails. */
  async #offerWays(receipt: object, document: CustomerChangeDocument): Promise<void> {
    let status;
    try {
      status = await this.#deps.api().getTransactionDeliveries(document.saleId);
    } catch {
      return;
    }
    const now = this.#done;
    if (now?.receipt !== receipt || now.resend?.document !== document) return;
    const failed = status.current?.id ?? null;
    const sendAgain =
      status.actions.retryOriginal?.medium === "email" && !emailCannotWork(document.sent)
        ? failed
        : null;
    const printer = now.resend.print === null ? invoicePrintDestination(status, false) : undefined;
    this.#draw({
      ...now,
      resend: {
        ...now.resend,
        sendAgain,
        ...(printer !== undefined && { print: { printerId: printer.id } }),
      },
    });
  }

  #draw(done: Done): void {
    const { outcome, old, resend } = done;
    const { line, failure } = customerChangeEnd(outcome, old, resend?.refusal);
    this.#done = {
      ...done,
      line,
      parts: {
        numbers: customerChangeParts(outcome, old).numbers,
        failure,
        ...(resend !== null && {
          controls: endLineResendControls(resend, {
            sendAgain: (deliveryId) => void this.#resend(done.receipt, deliveryId),
            print: () => void this.#resend(done.receipt, null),
          }),
        }),
      },
    };
    const document = sentDocument(outcome);
    // A ticket that reads the document's deliveries itself feeds the line (`ticketDeliveriesRead`).
    if (underWay(document.sent) && this.#deps.ticketDeliveries(document.saleId) === null)
      this.#follow(done.receipt, document);
    this.#deps.host.requestUpdate();
  }

  /** Sends the offered document again by its failed email `deliveryId`, else prints it, through
   * Find a bill's routes; the end line then says where it went, or keeps its controls under the
   * box's refusal. */
  async #resend(receipt: object, deliveryId: string | null): Promise<void> {
    const current = () => (this.#done?.receipt === receipt ? this.#done : null);
    const before = current();
    if (before?.resend == null || before.resend.busy) return;
    const { document, print } = before.resend;
    this.#draw({ ...before, resend: { ...before.resend, busy: true, refusal: "" } });
    const failed = document.sent!;
    let sent: InvoiceDeliveryAttempt;
    try {
      if (deliveryId === null && print !== null && print !== "reprint") {
        sent = await this.#deps
          .api()
          .printTransactionInvoice(document.saleId, print.printerId, crypto.randomUUID());
      } else if (deliveryId === null) {
        await this.#deps.api().reprintTransaction(document.saleId);
        const printing = {
          id: null,
          medium: "receipt",
          status: "queued",
          printerHold: null,
        } as const;
        sent = { ...failed, ...printing, failureCode: null };
      } else {
        const attempt = await this.#deps
          .api()
          .retryTransactionEmail(document.saleId, deliveryId, crypto.randomUUID());
        // The box sends it again to the address that failed.
        const email = attempt.invoiceRecipientEmail ?? failed.invoiceRecipientEmail;
        sent = email === undefined ? attempt : { ...attempt, invoiceRecipientEmail: email };
      }
    } catch (error) {
      const now = current();
      if (now?.resend == null) return;
      // This box cannot email the document, so no email is left to offer.
      const noEmail =
        (error as { code?: unknown } | null)?.code === "invoice_delivery.email_unavailable";
      this.#draw({
        ...now,
        resend: {
          ...now.resend,
          busy: false,
          refusal: resendRefusal(error, deliveryId === null),
          ...(noEmail && { sendAgain: null }),
        },
      });
      this.#deps.focusTicket(deliveryId === null ? "print" : "send-again");
      return;
    }
    const now = current();
    if (now === null) return;
    this.#draw({ ...now, outcome: withSent(now.outcome, sent), resend: null });
    this.#deps.focusTicket();
  }

  render() {
    const [open, origin] = [this.#open, this.#origin];
    if (open === null) return nothing;
    const { panelInset = 0, overPay = false } = origin?.panel() ?? {};
    return html`<till-customer-change-screen
      .change=${open}
      .api=${this.#deps.api()}
      .lookupAddress=${this.#deps.lookupAddress}
      .backLabel=${origin?.backLabel ?? this.#deps.invoiceNumber()}
      .billName=${origin?.billName ?? ""}
      .panelInset=${panelInset}
      .overPay=${overPay}
      @customer-change-done=${(event: CustomEvent<CustomerChangeOutcome | WaitingChange>) =>
        this.#left(open, event.detail)}
      @customer-change-cancel=${() => this.#left(open)}
    ></till-customer-change-screen>`;
  }
}
