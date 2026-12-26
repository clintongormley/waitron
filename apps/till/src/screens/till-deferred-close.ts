import type { DeviceSheetSource } from "../widgets/pay-device-sheet.js";
import type { InvoiceDeliveryChoice, InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { definitelyRefused } from "../state/write-answer.js";
import { invoiceRefusalOf, readInvoiceDeliveryOptions } from "./invoice-details-view.js";
import type { TillDeferredCloseDialog } from "../widgets/deferred-close-dialog.js";
import type { InvoiceRecipientDetail } from "../widgets/invoice-details-screen.js";
import { owedReader } from "../state/counter-owed.js";
import { html, nothing, type TemplateResult } from "lit";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { CloseDeferredRequest, CloseDeferredResult } from "../api/deferred-close-types.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import type { BillBalance, TillSaleResult } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import type { CapabilityFlag } from "../layout.js";
import type { BillDiscountsController } from "../state/bill-discounts-controller.js";
import { billLabel } from "../state/bill-state.js";
import { billUnsentText } from "../state/bill-unsent.js";
import type { PartyComposition, Sent } from "../state/bill-windows.js";
import type { CopiedBillQuestion } from "../state/copied-bill-question.js";
import type { CounterError } from "../state/counter-error.js";
import {
  counterDeferredOffered,
  deferredCloseRequest,
  deferredGoneReason,
  deferredOffered,
  deferredRefusal,
  deferredView,
  openedDeferred,
  sentClosure,
  type DeferredClosing,
  type DeferredOffer,
} from "../state/deferred-close.js";
import { FoundDeferredClose } from "../state/found-deferred-close.js";
import type { HeldInvoice } from "../state/held-invoice.js";
import { quietPayOf, type BillPaying, type PayingOrder } from "../state/table-pay-quote.js";
import type {
  DeferredSend,
  Drill,
  PresentedPaying,
  RefreshList,
  Reread,
  SettlementDocument,
} from "../state/till-app-types.js";
import type { ReadBills } from "../till-app-helpers.js";
import type { PayLine, PayRefusal, PayWay } from "../widgets/bill-pay-dialog.js";
import "../widgets/deferred-close-dialog.js";
import type { HistoricalReceiptOpening } from "./till-document-delivery.js";

interface DeferredCloseOptions extends DeviceSheetSource {
  invoicePrinter(options: InvoiceDeliveryOptions): InvoiceDeliveryChoice;
  print(): { mayPrint: boolean; missing: boolean };
  email(id: string, address: string, session: number): void;
  saved(id: string, revision: number, invoice: InvoiceRecipientDetail): void;
  api(): TillApi;
  session(): number;
  connected(): boolean;
  drill(): Drill | undefined;
  capabilities(): readonly CapabilityFlag[];
  billPaying(): BillPaying | null;
  presentedNow(): PresentedPaying | null;
  orderParty(): TableParty | null;
  partyBills(): readonly PartyBill[];
  counterWaiting(): readonly CounterWaitingOrder[];
  counterRevision(): number;
  receiptLanguages(): readonly string[];

  /** The full invoice Pay holds for the Counter bill (`counterHeldInvoice`); null for a simplified one. */
  counterInvoice(billId: string): HeldInvoice<NonNullable<PartyBill["recipient"]>> | null;
  counterBillName(): string | undefined;
  chosenReceiptLanguage(billId: string): string | undefined;
  paymentBillLabel(billId: string): string | undefined;
  presentedHeld(open: PresentedPaying): boolean;
  unsentOnScreen(billId: string): boolean;
  hasLeftOrder(billId: string, visit: number): boolean;
  hasLeftCounterOrder(billId: string, visit: number): boolean;
  sentNow(): Sent;
  partyComposition(billIds: string[]): PartyComposition | null;
  expectedEditFor(billId: string): BillEditExpected | null | undefined;
  counterExpectedEdit(billId: string): BillEditExpected | null;
  counterPayLines(): PayLine[];
  payLinesOnScreen(): PayLine[];
  goOn(id: string, here: () => boolean): boolean | Promise<boolean>;
  saidInDialog(): PayRefusal | null;
  paymentUnconfirmed(billId: string): boolean;
  panelInset(open: DeferredClosing): number;

  say(error: CounterError | undefined): void;
  setResult(ticket: TillSaleResult): void;
  redraw(): void;
  openBillPaying(
    way: PayWay,
    lines: PayLine[],
    amount: string | undefined,
    order: PayingOrder,
  ): Promise<BillPaying | null>;
  closeBillPaying(): void;
  openPresented(billId: string): Promise<void>;
  closePresented(id: number): void;
  reopenFound(billId: string): Promise<void>;
  /** Says `error` on Find a bill's window when it shows the bill, otherwise on the page. */
  sayFound(billId: string, error: StringKey): void;
  flushDraft(): Promise<boolean>;
  loadPartyBills(): Promise<ReadBills>;
  onTableClosed(partyId: string, visit: number, sent: Sent): Promise<void>;
  releaseCounterOrder(billId: string): void;
  releaseFoundCounterBill(open: PayingOrder): void;
  reloadCounterOrder(billId: string, visit: number): Promise<Reread>;
  refreshAfterWrite(list: RefreshList, message: StringKey): Promise<void>;
  askDiscount: BillDiscountsController["ask"];
  refuseCopiedBill: CopiedBillQuestion["refused"];
  openHistoricalReceipt(row: HistoricalReceiptOpening, current: () => boolean): Promise<void>;
  showTicket(billId: string, issued: boolean, settlement: SettlementDocument): void;
}

export class TillDeferredClose {
  constructor(private readonly options: DeferredCloseOptions) {}

  #window: DeferredClosing | null = null;
  #deferredCloses = 0;
  readonly #foundDeferred = new FoundDeferredClose({
    open: (open) => this.#openDeferred(open),
    session: () => this.options.session(),
    show: (ticket, open) => this.#showDeferredTicket(ticket, open),
    reopen: (billId) => this.options.reopenFound(billId),
    say: (error) => this.options.say(error),
  });

  get #closing(): DeferredClosing | null {
    return this.#window;
  }

  set #closing(open: DeferredClosing | null) {
    if (this.#window === open) return;
    this.#window = open;
    this.options.redraw();
  }

  get sheetKey() {
    return this.#closing ? `deferred:${this.#closing.id}` : undefined;
  }

  get isOpen(): boolean {
    return this.#closing !== null;
  }

  clear(): void {
    this.#closing = null;
  }

  openFound(bill: BillLookupRow | null): void {
    this.#foundDeferred.open(bill);
  }

  foundSelectionChanged(): void {
    this.#foundDeferred.selected();
  }

  offerFor(open: BillPaying): DeferredOffer {
    // Find a bill can open Pay directly on a handheld with no Counter menu.
    if (open.surface === "counter" && open.way === "whole" && !quietPayOf(open))
      return this.#counterOffer(open.billId, open.balance);
    const bill = this.options.partyBills().find((row) => row.workingOrderId === open.billId);
    if (open.surface !== "table" || bill === undefined) return { state: "hidden" };
    return this.offerOn(bill);
  }

  offerOn(bill: PartyBill): DeferredOffer {
    return deferredOffered({
      capabilities: this.options.capabilities(),
      bill,
      paymentUnconfirmed: this.options.paymentUnconfirmed(bill.workingOrderId),
    });
  }

  #deliveryState: TillDeferredCloseDialog["deliveryState"];
  #offer?: TillDeferredCloseDialog["offer"] & { printer: InvoiceDeliveryChoice };

  render(): TemplateResult | typeof nothing {
    const open = this.#closing;
    if (open === null) return nothing;
    const inset = this.options.panelInset(open);
    return html`<till-deferred-close-dialog
      .panelInset=${inset}
      .devices=${this.options.devices(inset)}
      @pay-equipment-pick=${this.options.pick}
      @pay-equipment-sticker=${this.options.sticker}
      @pay-equipment-nfc=${this.options.askNfc}
      .open=${true}
      .bill=${deferredView(open)}
      .deliveryState=${this.#deliveryState}
      .offer=${this.#offer}
      .busy=${open.busy}
      .refusal=${open.refusal}
      @deferred-close-confirm=${(event: Event) => void this.#onDeferredConfirm(event)}
      @deferred-close-cancel=${() => this.#onDeferredCancel()}
    ></till-deferred-close-dialog>`;
  }

  /** After a close with an unclear outcome, Cancel rereads the bill before Pay can reopen. */
  #onDeferredCancel(): void {
    const open = this.#closing;
    if (open === null || open.busy) return;
    this.#closing = null;
    if (open.from === "counter") {
      if (this.options.hasLeftCounterOrder(open.billId, open.visit)) return;
      if (open.reread) void this.#rereadCounterDeferred(open, this.#deferredSend(open));
      else if (open.returnToCounterPay)
        void this.options.openBillPaying("whole", this.options.counterPayLines(), undefined, {
          surface: "counter",
          billId: open.billId,
          visit: open.visit,
        });
      return;
    }
    if (open.from === "found")
      return void this.#foundDeferred.cancel(open, this.#deferredSend(open));
    if (this.options.hasLeftOrder(open.billId, open.visit)) return;
    if (open.reread) void this.options.loadPartyBills();
    else if (open.from === "presented") void this.options.openPresented(open.billId);
    else
      void this.options.openBillPaying("whole", this.options.payLinesOnScreen(), undefined, {
        surface: "table",
        billId: open.billId,
        visit: open.visit,
        guestHandedBack: true,
      });
  }

  async openCounter(billId: string, visit: number): Promise<void> {
    const here = () => !this.options.hasLeftCounterOrder(billId, visit);
    if (!here() || !(await this.options.goOn(billId, here)) || !here()) return;
    const balance = await owedReader(this.options.api())(billId).catch(() => null);
    if (!here()) return;
    if (!balance || balance.workingOrderId !== billId)
      return this.options.say("tender.owed_read_failed");
    const offer = this.#counterOffer(billId, balance);
    if (offer.state !== "offered")
      return this.options.say(offer.state === "off" ? offer.reason : "tender.nothing_owed");
    this.#showCounter(billId, visit, balance, false);
  }

  #counterOffer(billId: string, balance: BillBalance | null): DeferredOffer {
    return counterDeferredOffered({
      capabilities: this.options.capabilities(),
      billId,
      balance,
      paymentUnconfirmed: this.options.paymentUnconfirmed(billId),
    });
  }

  #showCounter(
    billId: string,
    visit: number,
    balance: BillBalance,
    returnToCounterPay: boolean,
    onReceipt?: () => void,
  ): void {
    const invoice = this.options.counterInvoice(billId);
    const waiting = this.options.counterWaiting().find((row) => row.id === billId);
    this.#openDeferred({
      from: "counter",
      returnToCounterPay,
      onReceipt,
      bill: {
        workingOrderId: billId,
        revision: this.options.counterRevision(),
        total: balance.total,
        outstanding: balance.outstanding,
        invoiceType: invoice === null ? "F2" : "F1",
        recipient: invoice?.recipient ?? null,
        ...(invoice?.delivery === undefined ? {} : { invoiceDelivery: invoice.delivery }),
        invoiceNumber: waiting?.invoiceNumber,
        // An issued invoice's language is frozen, even one the venue no longer offers.
        receiptLanguage:
          waiting?.invoiceNumber === undefined
            ? this.options.chosenReceiptLanguage(billId)
            : waiting.invoiceLanguage,
      },
      visit,
      label: this.options.counterBillName() ?? t("tab.counter"),
    });
  }

  openFromBillPay(onReceipt: () => void): void {
    const open = this.options.billPaying();
    if (open === null || open.busy || this.offerFor(open).state !== "offered") return;
    if (open.surface === "counter" && open.balance) {
      this.options.closeBillPaying();
      return this.#showCounter(open.billId, open.visit, open.balance, true, onReceipt);
    }
    const bill = this.options.partyBills().find((row) => row.workingOrderId === open.billId);
    if (bill === undefined) return;
    this.options.closeBillPaying();
    this.#openDeferred({
      onReceipt,
      from: "bill",
      bill,
      visit: open.visit,
      label: this.#deferredLabel(bill),
    });
  }

  openFromPresentedPay(): void {
    const open = this.options.presentedNow();
    const bill = this.options.partyBills().find((row) => row.workingOrderId === open?.billId);
    if (
      open === null ||
      bill === undefined ||
      this.offerOn(bill).state !== "offered" ||
      this.options.presentedHeld(open)
    )
      return;
    this.options.closePresented(open.id);
    this.#openDeferred({
      from: "presented",
      bill,
      visit: open.visit,
      label: this.#deferredLabel(bill),
    });
  }

  #deferredLabel(bill: PartyBill): string {
    return this.options.paymentBillLabel(bill.workingOrderId) ?? billLabel(bill);
  }

  #openDeferred(open: Omit<Parameters<typeof openedDeferred>[0], "id">): void {
    this.#deliveryState = undefined;
    this.#offer = undefined;
    const id = ++this.#deferredCloses;
    this.#closing = openedDeferred({ ...open, id });
    const { bill } = open;
    if (open.onReceipt || bill.invoiceNumber !== undefined) return;
    const print = this.options.print();
    if (
      bill.invoiceType === "F2"
        ? !print.missing
        : !this.options.capabilities().includes("take-orders") || open.from === "presented"
    )
      return;
    this.#deliveryState = "reading";
    void readInvoiceDeliveryOptions(this.options.api(), bill.workingOrderId).then((options) => {
      if (!this.#deferredNow(id)) return;
      this.#deliveryState = undefined;
      if (!options?.emailAvailable) {
        if (options && bill.invoiceType === "F2") this.#deliveryState = "unavailable";
        return this.options.redraw();
      }
      const saved = bill.invoiceDelivery;
      const printer = this.options.invoicePrinter(options);
      const assigned =
        bill.invoiceType === "F1" &&
        (printer.medium === "a4" ||
          saved?.medium === "a4" ||
          (printer.medium === "receipt" && !!printer.printerId));
      this.#offer = {
        printer,
        mayPrint: print.mayPrint || assigned,
        saved: saved?.medium === "email" ? saved.recipient : undefined,
      };
      this.options.redraw();
    });
  }

  #deferredNow(id: number): DeferredClosing | null {
    const open = this.#closing;
    return open?.id === id ? open : null;
  }

  #setDeferred(id: number, fields: Partial<DeferredClosing>): void {
    const now = this.#deferredNow(id);
    if (now !== null) this.#closing = { ...now, ...fields };
  }

  #dropDeferred(id: number): void {
    if (this.#deferredNow(id) !== null) this.#closing = null;
  }

  /**
   * Closes the bill as a deferred payment. Every confirm builds a new request from the bill the
   * window shows. After a send that got no answer, a table or presented bill is read first: closed
   * as a deferred payment, it is not sent again ({@link #onDeferredFound}). Once a request is sent,
   * its answer settles the window even when the till has since left the bill; a refusal is then
   * shown without reading the bill again. A confirm from a window whose bill the till has left
   * sends nothing and closes it. Only a confirm refused at once for unsent dishes, before the window
   * goes busy, cancels `event`, so the window takes the next one; any later answer re-arms it
   * through `busy` or `refusal`.
   */
  async #onDeferredConfirm(event: Event): Promise<void> {
    const asked = this.#closing;
    if (asked === null || asked.busy) return;
    let open: DeferredClosing = asked;
    const { id, billId } = asked;
    const counter = asked.from === "counter";
    const send = this.#deferredSend(asked);
    const { live } = send;
    if (!live()) {
      this.#closing = null;
      return;
    }
    const email = (event.currentTarget as TillDeferredCloseDialog).deliveryEmail || undefined;
    if (this.#offer && asked.bill.invoiceType === "F2") {
      const session = this.options.session();
      open = {
        ...asked,
        onReceipt: email ? () => this.options.email(billId, email, session) : undefined,
      };
      this.#closing = open;
    }
    if (counter || asked.from === "found") {
      const { recipient, invoiceDelivery, revision } = open.bill;
      if (
        this.#offer &&
        recipient &&
        email !== (invoiceDelivery?.medium === "email" ? invoiceDelivery.recipient : undefined)
      ) {
        const delivery = email
          ? { medium: "email" as const, recipient: email }
          : this.#offer.printer;
        const invoice = { invoiceType: "F1" as const, recipient, delivery };
        this.#closing = { ...open, busy: true, refusal: "" };
        const limit = limited(TABLE_REQUEST_LIMIT_MS);
        try {
          const { expectedEdit } = this.#counterDeferredRequest(open);
          const saved = await send.api.setOrderInvoiceChoice(
            billId,
            {
              ...invoice,
              revision,
              expectedEdit,
            },
            { signal: limit.signal },
          );
          if (!send.live() || !this.#deferredNow(id)) return this.#dropDeferred(id);
          if (counter) this.options.saved(billId, saved.revision, invoice);
          open = {
            ...open,
            bill: { ...open.bill, revision: saved.revision, invoiceDelivery: delivery },
          };
          this.#closing = open;
        } catch (error) {
          if (!definitelyRefused(error)) {
            this.#dropDeferred(id);
            if (!send.live()) return;
            if (counter) await this.#rereadCounterDeferred(open, send);
            else await this.options.reopenFound(billId);
            if (!send.same()) return;
            if (counter) this.options.say("bill_pay.invoice_unanswered");
            else this.options.sayFound(billId, "bill_pay.invoice_unanswered");
            return;
          }
          this.#setDeferred(id, { busy: false, refusal: invoiceRefusalOf(error).message });
          return;
        } finally {
          limit.done();
        }
      }
      return await this.#sendDeferred(id, this.#counterDeferredRequest(open), send);
    }
    if (this.options.unsentOnScreen(billId)) {
      event.preventDefault();
      this.#closing = { ...open, refusal: billUnsentText() };
      return;
    }
    this.#closing = { ...open, busy: true, refusal: "" };
    let request;
    try {
      if (open.reread) {
        const shown = await this.#rereadDeferred(id, null);
        if (shown === "deferred") return await this.#onDeferredFound(id, send);
        if (shown === null || shown === undefined) return;
        if (!live()) return this.#dropDeferred(id);
        open = shown;
      }
      if (!(await this.options.flushDraft())) {
        this.#setDeferred(id, { busy: false, refusal: this.#deferredSaid() });
        return;
      }
      if (!live()) return this.#dropDeferred(id);
      const expectedEdit = this.options.expectedEditFor(billId);
      const composition = this.options.partyComposition(
        this.options.partyBills().map((bill) => bill.workingOrderId),
      );
      const { party } = send;
      if (expectedEdit == null || composition === null || party === null)
        throw { code: "draft.out_of_date" };
      request = deferredCloseRequest({
        bill: open.bill,
        offeredLanguages: this.options.receiptLanguages(),
        expectedEdit,
        party: {
          id: party.id,
          revision: this.options.orderParty()?.revision ?? party.revision,
          expectedEdits: composition.expectedEdits,
        },
      });
    } catch (error) {
      if (live()) await this.#onDeferredRefused(id, error, send);
      else this.#dropDeferred(id);
      return;
    }
    await this.#sendDeferred(id, request, send);
  }

  /** What a confirm or Cancel of window `open` acts with, and whether the till is still there. */
  #deferredSend(open: DeferredClosing): DeferredSend {
    const { billId, visit } = open;
    const api = this.options.api();
    const session = this.options.session();
    const same = () =>
      this.options.connected() && this.options.api() === api && this.options.session() === session;
    const counter = open.from === "counter";
    const found = open.from === "found";
    return {
      api,
      party: counter ? null : this.options.orderParty(),
      sent: this.options.sentNow(),
      same,
      live: () =>
        same() &&
        (found
          ? this.options.drill()?.kind === "find-bill"
          : !(counter
              ? this.options.hasLeftCounterOrder(billId, visit)
              : this.options.hasLeftOrder(billId, visit))),
    };
  }

  /** The Counter's close (the basket's own expected edit) or Find a bill's
   * (the read's expected edit), with no party. A send with no answer is not read back first: the
   * next confirm sends the same content under a new id, which the server answers with the close
   * it already made. */
  #counterDeferredRequest(open: DeferredClosing): CloseDeferredRequest {
    return deferredCloseRequest({
      bill: open.bill,
      offeredLanguages: this.options.receiptLanguages(),
      expectedEdit:
        open.from === "found"
          ? (open.expectedEdit ?? null)
          : this.options.counterExpectedEdit(open.billId),
      party: null,
    });
  }

  async #sendDeferred(id: number, request: CloseDeferredRequest, send: DeferredSend) {
    const now = this.#deferredNow(id);
    if (now === null) return;
    const { billId } = now;
    this.#closing = {
      ...now,
      busy: true,
      refusal: "",
      sent: [...now.sent, request.submissionId],
    };
    let result;
    try {
      result = await send.api.closeDeferred(billId, request);
    } catch (error) {
      if (isNetworkFailure(error))
        this.#setDeferred(id, {
          busy: false,
          refusal: t("deferred_close.unanswered"),
          reread: true,
        });
      else if (send.live()) await this.#onDeferredRefused(id, error, send);
      else this.#setDeferred(id, { busy: false, refusal: deferredRefusal(error).said });
      return;
    }
    await this.#onDeferredClosed(id, result, send);
  }

  /**
   * The bill is closed as a deferred payment, as `result` says: the window closes and, as after a
   * bill payment, the documents window opens on the closed bill, or on its invoice's newest
   * version. Back on the bill's screen, a party the close finished leaves the screen as Finish
   * table does, and the bills are read again.
   */
  async #onDeferredClosed(id: number, result: CloseDeferredResult, send: DeferredSend) {
    const open = this.#deferredNow(id);
    if (open === null) return;
    this.#closing = null;
    const { api, party, live } = send;
    const { billId, visit } = open;
    if (open.from === "counter") return await this.#onCounterDeferredClosed(open, send);
    if (open.from === "found") return await this.#foundDeferred.closed(open, send);
    let unread = false;
    let ticket: TillSaleResult | undefined;
    try {
      ticket = await api.getFiledTicket(billId);
      if (send.same() && !ticket.newestVersion) await this.#showDeferredTicket(ticket, open);
    } catch {
      // The bill is closed: nothing is sent again.
      unread = live();
      if (unread) this.options.say("deferred_close.ticket_unread");
    }
    if (result.party.state === "closed" && party !== null) {
      await this.options.onTableClosed(party.id, visit, send.sent);
      // Returning to the floor can clear the screen's error.
      if (unread && send.same()) this.options.say("deferred_close.ticket_unread");
    } else if (live()) await this.options.loadPartyBills();
    // Opened on the screen the close leaves, which a finished table's return to the floor replaces.
    if (ticket?.newestVersion && send.same()) await this.#showDeferredTicket(ticket, open);
  }

  /** As after a Counter bill payment: the documents window opens on the closed order, and the
   * held orders are read again. */
  async #onCounterDeferredClosed(open: DeferredClosing, send: DeferredSend): Promise<void> {
    const { billId, visit } = open;
    let ticket;
    try {
      ticket = await send.api.getFiledTicket(billId);
    } catch {
      // The bill is closed: nothing is sent again, and the basket lets it go.
      if (!send.live()) return;
      this.options.releaseCounterOrder(billId);
      this.options.say("deferred_close.ticket_unread");
      await this.options.refreshAfterWrite("held", "refresh.held_after_sale");
      return;
    }
    if (!send.same()) return;
    this.options.releaseFoundCounterBill({ surface: "counter", billId, visit });
    await this.#showDeferredTicket(ticket, open);
    await this.options.refreshAfterWrite("held", "refresh.held_after_sale");
  }

  /** The closed bill's documents window; the invoice's newest version instead when there is one,
   * since that is the paper that asks for the transfer, its Back returning where staff were. */
  async #showDeferredTicket(ticket: TillSaleResult, open: DeferredClosing): Promise<void> {
    const [saleId, origin] = [ticket.newestVersion?.saleId, this.options.drill()];
    if (saleId !== undefined)
      return this.options.openHistoricalReceipt(
        { saleId, workingOrderId: null, refundId: null, returnTo: "origin", giveBack: false },
        () => this.options.drill() === origin,
      );
    open.onReceipt?.();
    this.options.setResult(ticket);
    const surface = open.from === "counter" || open.from === "found" ? "counter" : "table";
    this.options.showTicket(open.billId, open.bill.invoiceNumber === undefined, {
      surface,
      cashChange: null,
    });
  }

  /**
   * Reads window `open`'s Counter order again. When it is gone, its closure is read: a close this
   * window sent is taken as the answer it never got; otherwise the basket lets the order go, the
   * screen saying it is no longer available.
   */
  async #rereadCounterDeferred(open: DeferredClosing, send: DeferredSend): Promise<void> {
    if ((await this.options.reloadCounterOrder(open.billId, open.visit)) !== "gone" || !send.live())
      return;
    const closure = await sentClosure(send.api, open.billId, () => open.sent);
    if (!send.live()) return;
    if (closure !== null) {
      this.options.say(undefined);
      return await this.#onCounterDeferredClosed(open, send);
    }
    this.options.releaseCounterOrder(open.billId);
  }

  /**
   * The bill re-read for window `id` is closed as a deferred payment. Its closure is read: a close
   * this window sent is taken as the answer it never got; any other, or a closure that cannot be
   * read, closes the window saying the bill is already closed. Nothing is sent again.
   */
  async #onDeferredFound(id: number, send: DeferredSend): Promise<void> {
    const open = this.#deferredNow(id);
    if (open === null) return;
    const closure = await sentClosure(
      send.api,
      open.billId,
      () => this.#deferredNow(id)?.sent ?? [],
    );
    if (this.#deferredNow(id) === null) return;
    if (closure !== null) return await this.#onDeferredClosed(id, closure, send);
    this.#closing = null;
    if (send.live()) this.options.say("deferred_close.already_closed");
  }

  #deferredSaid(): string {
    const said = this.options.saidInDialog();
    return said?.text ?? codeMessage("draft.out_of_date");
  }

  /** A coded refusal. A Counter or Find a bill window closes and the screen says why, the
   * Counter's order then read again. Otherwise the bill is read again: the window stays open,
   * showing why, while the bill can still be closed this way, is blocked only for now, or could not
   * be read; closed as a deferred payment, the closure is read; otherwise the window closes and the
   * screen says why. */
  async #onDeferredRefused(id: number, error: unknown, send: DeferredSend): Promise<void> {
    const { code, words, said } = deferredRefusal(error);
    const open = this.#deferredNow(id);
    const checking =
      open !== null &&
      open.from !== "found" &&
      this.options.askDiscount(error, {
        counter: open.from === "counter",
        close: () => (this.#closing = null),
        reread: () =>
          open.from === "counter"
            ? this.#rereadCounterDeferred(open, send)
            : this.options.loadPartyBills(),
      });
    if (checking) return void (await checking);
    if (
      open &&
      this.options.refuseCopiedBill(
        error,
        open.billId,
        open.from === "counter" || open.from === "found" ? open.from : "table",
      )
    )
      return void (this.#closing = null);
    if (open?.from === "counter" || open?.from === "found") {
      this.#closing = null;
      this.options.say({ code, ...words });
      if (open.from === "counter") await this.#rereadCounterDeferred(open, send);
      return;
    }
    const shown = await this.#rereadDeferred(id, said);
    if (shown === "deferred") await this.#onDeferredFound(id, send);
    else if (shown === undefined) this.options.say({ code, ...words });
  }

  /**
   * Reads the party's bills again for window `id`. Returns the window on the re-read bill when it
   * can still be closed this way, `said` is null and nothing the request carries changed;
   * `"deferred"`, with the window untouched, when the bill is closed as a deferred payment; null
   * when window `id` had closed or been replaced, or when the window stays open showing why: `said`
   * or a conflict on the re-read bill, the read failing, or something on the till blocking the
   * close for now (its reason, on the bill last shown); after the last two the next confirm reads
   * the bill again. Undefined when the window closed, the screen saying why when `said` is null.
   */
  async #rereadDeferred(
    id: number,
    said: string | null,
  ): Promise<DeferredClosing | "deferred" | null | undefined> {
    const before = this.#deferredNow(id);
    if (before === null) return null;
    const { bills } = await this.options.loadPartyBills();
    const now = this.#deferredNow(id);
    if (now === null) return null;
    if (bills === null) {
      this.#closing = {
        ...now,
        busy: false,
        refusal: said ?? t("deferred_close.unanswered"),
        reread: true,
      };
      return null;
    }
    const bill = bills.find((row) => row.workingOrderId === now.billId);
    if (bill?.deferred === true) return "deferred";
    const offer = bill === undefined ? undefined : this.offerOn(bill);
    if (bill === undefined || offer?.state !== "offered") {
      if (offer?.state === "off") {
        // The bill stays as the window last showed it, so the next confirm's re-read still
        // compares against it.
        this.#closing = {
          ...now,
          busy: false,
          refusal: t(offer.reason),
          reread: true,
        };
        return null;
      }
      this.#closing = null;
      if (said === null) {
        const reason = deferredGoneReason(bill);
        this.options.say(
          reason === undefined
            ? { code: "deferred_close.ineligible" }
            : { code: "deferred_close.ineligible", reason },
        );
      }
      return undefined;
    }
    const changed =
      bill.revision !== now.bill.revision ||
      bill.total !== now.bill.total ||
      bill.outstanding !== now.bill.outstanding ||
      bill.invoiceType !== now.bill.invoiceType ||
      bill.invoiceNumber !== now.bill.invoiceNumber;
    if (said !== null || changed) {
      this.#closing = {
        ...now,
        bill,
        busy: false,
        refusal: said ?? codeMessage("deferred_close.conflict"),
        reread: false,
      };
      return null;
    }
    const shown = { ...now, bill, reread: false };
    this.#closing = shown;
    return shown;
  }
}
