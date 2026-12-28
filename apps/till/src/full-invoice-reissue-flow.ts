import { nothing, type ReactiveControllerHost } from "lit";
import type { TillApi } from "./api/client.js";
import type { BillOrigin } from "./customer-change-flow-bill.js";
import type { FullInvoiceMade, FullInvoicePreview } from "./api/full-invoice-reissue-api.js";
import type { InvoiceDeliveryChoice, InvoiceDeliveryOptions } from "./api/invoice-delivery-api.js";
import { invoiceRefusalOf, renderInvoiceDetails } from "./screens/invoice-details-view.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "./state/draft-sync.js";
import { definitelyRefused } from "./state/write-answer.js";
import type { FullInvoiceOpen } from "./screens/till-receipt-full-invoice.js";
import { NO_END_PARTS, type EndLineParts } from "./screens/till-receipt-screen.js";
import { fill, t } from "./i18n/t.js";
import type { InvoiceRecipientDetail } from "./widgets/invoice-details-screen.js";

export interface FullInvoiceFlowDeps {
  host: ReactiveControllerHost;
  api(): Pick<TillApi, "makeFullInvoice">;
  /** Null when the options could not be read in time. */
  readOptions(orderId: string): Promise<InvoiceDeliveryOptions | null>;
  lookupAddress: TillApi["addressLookup"];
  openInvoice(saleId: string): Promise<void>;
  /** Opens the reopened bill the ticket belongs to, read afresh; whether it did. */
  openBill(): Promise<boolean>;
  /** Has the ticket's offer read again. */
  readOffer(): void;
  /** Hands focus to the ticket once the details close, as the till's other overlays do. */
  focusTicket(): void;
  /** The receipt the ticket shows (a new object at each opening), the sign-in and the API. */
  ticket(): Ticket;
}

interface Ticket {
  receipt: { saleId: string } | null;
  session: number;
  api: unknown;
}

interface Open {
  saleId: string;
  billName: string;
  options: InvoiceDeliveryOptions | null;
  /** On a reopened bill, where nothing is filed before its close: who waits for it. */
  reopened?: true;
  waiting?: FullInvoicePreview["waiting"];
  /** The reopened bill's screen, when the bill opened the details. */
  origin?: BillOrigin;
  refusal: { message: string; field: string };
}

/** The full invoice an earlier press made, named by the refusal of this one. */
export function madeEarlier(error: unknown): string | undefined {
  const { code, reason, invoiceSaleId } = (error ?? {}) as Record<string, unknown>;
  return code === "sale.reissue_not_admitted" &&
    reason === "already_reissued" &&
    typeof invoiceSaleId === "string"
    ? invoiceSaleId
    : undefined;
}

/** How the answer says the full invoice went; the answer names neither the A4 printer nor the
 * address, so they come from what was offered and what was sent. */
function madeLine(
  made: FullInvoiceMade,
  name: string,
  sent: InvoiceDeliveryChoice,
  options: InvoiceDeliveryOptions | null,
): string {
  const values = { number: made.invoiceNumber, name };
  const delivery = made.delivery;
  if (delivery === null || delivery.status === "failed" || delivery.status === "unknown")
    return fill(t("full_invoice.made"), values);
  if (sent.medium === "email")
    return fill(t("full_invoice.made_emailing"), { ...values, address: sent.recipient });
  const printer =
    sent.medium === "a4"
      ? options?.printers.find((choice) => choice.id === sent.pagePrinterId)?.name
      : undefined;
  return printer === undefined
    ? fill(t("full_invoice.made_printing"), values)
    : fill(t("full_invoice.made_held"), { ...values, printer });
}

/** How staff chose to send the invoice of whoever waits; an email comes with the bill's options, for a
 * device that may see it. With no new invoice due, the address there is the last document's guest's. */
function savedDelivery(
  { delivery }: NonNullable<FullInvoicePreview["waiting"]>,
  options: InvoiceDeliveryOptions | null,
): InvoiceDeliveryChoice | undefined {
  const due = options?.correctionDue;
  const recipient = due?.files === "new" ? due.emailedTo : undefined;
  return delivery ?? (recipient === undefined ? undefined : { medium: "email", recipient });
}

/** The box makes this invoice on A4, by email or on the till's own receipt paper, and refuses a named
 * receipt printer. */
function deliverable(options: InvoiceDeliveryOptions | null): InvoiceDeliveryOptions | null {
  return options && { ...options, printers: options.printers.filter(({ kind }) => kind === "a4") };
}

/** Make it a full invoice's details over a past receipt, its write, and the line on the full
 * invoice it opens. */
export class FullInvoiceReissueFlow {
  readonly #deps: FullInvoiceFlowDeps;
  #open: Open | null = null;
  #asking: Ticket | null = null;
  #writing = false;
  #made: { receipt: object; line: string; parts: EndLineParts } | null = null;
  #reissued: { saleId: string; invoiceSaleId: string } | null = null;

  constructor(deps: FullInvoiceFlowDeps) {
    this.#deps = deps;
  }

  async start(
    { saleId, ...bill }: FullInvoiceOpen,
    billName: string,
    workingOrderId: string | null,
  ): Promise<void> {
    const asked = (this.#asking = this.#deps.ticket());
    if (asked.receipt?.saleId !== saleId) return;
    const options =
      workingOrderId === null ? null : deliverable(await this.#deps.readOptions(workingOrderId));
    const now = this.#deps.ticket();
    if (
      this.#asking !== asked ||
      now.receipt !== asked.receipt ||
      now.session !== asked.session ||
      now.api !== asked.api
    )
      return;
    this.#asking = null;
    this.#open = { saleId, billName, options, ...bill, refusal: { message: "", field: "" } };
    this.#deps.host.requestUpdate();
  }

  /** Opens the details over the reopened bill's own screen. */
  startOnBill(
    { saleId, ...bill }: FullInvoiceOpen,
    options: InvoiceDeliveryOptions | null,
    origin: BillOrigin,
  ): void {
    this.#asking = null;
    const refusal = { message: "", field: "" };
    this.#open = {
      saleId,
      billName: origin.billName,
      options: deliverable(options),
      ...bill,
      origin,
      refusal,
    };
    this.#deps.host.requestUpdate();
  }

  /** Drops the details, an options read still out and the line, as a sign-out must. */
  close(): void {
    this.#open = null;
    this.#asking = null;
    this.#made = null;
    this.#reissued = null;
    this.#deps.host.requestUpdate();
  }

  /** A full invoice made from `saleId` during this sign-in when the till did not open it, so its
   * receipt offers it without asking the box again; "" when none is kept. */
  madeFrom(saleId: string | undefined): string {
    return this.#reissued !== null && this.#reissued.saleId === saleId
      ? this.#reissued.invoiceSaleId
      : "";
  }

  /** The line for the ticket's receipt: only on the opening the write made, "" on any other. */
  lineFor(receipt: object | null): string {
    return this.#made !== null && this.#made.receipt === receipt ? this.#made.line : "";
  }

  /** The document numbers `lineFor` names for the same receipt. */
  partsFor(receipt: object | null): EndLineParts {
    return this.#made !== null && this.#made.receipt === receipt ? this.#made.parts : NO_END_PARTS;
  }

  /** A sign-out cleared the pair, so an answer to a write sent before it must not bring it back. */
  #madeAfterBack(asked: Ticket, saleId: string, invoiceSaleId: string): void {
    const now = this.#deps.ticket();
    if (now.session !== asked.session || now.api !== asked.api) return;
    this.#reissued = { saleId, invoiceSaleId };
    this.#deps.host.requestUpdate();
  }

  /** A bill the details opened from is read again after every press, focus going back to it once
   * they close. */
  async #press(open: Open, detail: InvoiceRecipientDetail | null, complete: () => boolean) {
    const press = () => this.#confirm(open, detail, complete);
    if (open.origin === undefined) return press();
    let closed = false;
    await open.origin.hold(async () => {
      await press();
      closed = this.#open === null;
    });
    if (closed) open.origin.focus();
  }

  /** Null takes back the full invoice waiting for the bill to close. */
  async #confirm(open: Open, detail: InvoiceRecipientDetail | null, complete: () => boolean) {
    if (this.#writing) return;
    this.#writing = true;
    const asked = this.#deps.ticket();
    const recipient = detail?.recipient ?? null;
    const delivery: InvoiceDeliveryChoice = detail?.delivery ?? { medium: "receipt" };
    let opened: string;
    let line: string | undefined;
    let number = "";
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const made = await this.#deps
        .api()
        .makeFullInvoice(
          open.saleId,
          recipient === null
            ? { recipient, reopened: true }
            : { recipient, delivery, ...(open.reopened && { reopened: true }) },
          { signal: limit.signal },
        );
      if ("kind" in made) {
        if (this.#open !== open) return this.#deps.readOffer();
        return await this.#toBill(asked, complete);
      }
      if (this.#open !== open) return this.#madeAfterBack(asked, open.saleId, made.invoiceSaleId);
      opened = made.invoiceSaleId;
      number = made.invoiceNumber;
      line = madeLine(made, recipient?.legalName ?? "", delivery, open.options);
    } catch (error) {
      const earlier = madeEarlier(error);
      if (this.#open !== open) {
        if (earlier !== undefined) this.#madeAfterBack(asked, open.saleId, earlier);
        return;
      }
      if (earlier === undefined) {
        open.refusal = !definitelyRefused(error)
          ? {
              message: t(open.reopened ? "bill_pay.invoice_unanswered" : "full_invoice.no_answer"),
              field: "",
            }
          : invoiceRefusalOf(error);
        this.#deps.host.requestUpdate();
        return;
      }
      if (open.origin !== undefined) return await this.#toBill(asked, complete);
      opened = earlier;
    } finally {
      limit.done();
      this.#writing = false;
    }
    complete();
    this.#open = null;
    this.#made = null;
    this.#deps.host.requestUpdate();
    await this.#deps.openInvoice(opened);
    const shown = this.#deps.ticket().receipt;
    if (shown?.saleId === open.saleId) {
      this.#reissued = { saleId: open.saleId, invoiceSaleId: opened };
      this.#deps.host.requestUpdate();
      this.#deps.focusTicket();
    }
    if (shown?.saleId !== opened) return;
    if (line !== undefined) {
      this.#made = { receipt: shown, line, parts: { numbers: [number] } };
      this.#deps.host.requestUpdate();
    }
    this.#deps.focusTicket();
  }

  /** Closes the details over the reopened bill, whose customer changed. */
  async #toBill({ receipt }: Ticket, complete: () => boolean): Promise<void> {
    const origin = this.#open?.origin;
    complete();
    this.#open = null;
    this.#deps.host.requestUpdate();
    if (origin !== undefined) return;
    if ((await this.#deps.openBill()) || this.#deps.ticket().receipt !== receipt) return;
    this.#deps.readOffer();
    this.#deps.focusTicket();
  }

  render() {
    const open = this.#open;
    if (open === null) return nothing;
    return renderInvoiceDetails({
      backLabel: open.origin?.backLabel ?? t("document.receipt"),
      billName: open.billName,
      panelInset: 0,
      ...open.origin?.panel(),
      deliveryOptions: open.options,
      savedDelivery: open.waiting && savedDelivery(open.waiting, open.options),
      staged: open.waiting !== undefined,
      savedRecipient: open.waiting?.customer,
      rememberedAddress: undefined,
      lookupAddress: this.#deps.lookupAddress,
      refusal: open.refusal.message,
      refusalField: open.refusal.field,
      offerSimplified: open.waiting !== undefined,
      saveLabel: t(open.reopened ? "invoice.save_choice" : "full_invoice.make"),
      simplified: (screen) => void this.#press(open, null, screen.writeCompletion()),
      edited: (field) => {
        if (field !== open.refusal.field) return;
        open.refusal = { message: "", field: "" };
        this.#deps.host.requestUpdate();
      },
      confirmed: (detail, screen) => void this.#press(open, detail, screen.writeCompletion()),
      left: () => {
        this.#open = null;
        this.#deps.host.requestUpdate();
        if (open.origin !== undefined) open.origin.focus();
        else this.#deps.focusTicket();
      },
    });
  }
}
