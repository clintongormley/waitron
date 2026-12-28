import type { RememberedAddress } from "@waitron/ui/src/components/wt-invoice-recipient-fields.js";
import { nothing, type LitElement } from "lit";
import type { TillApi } from "../api/client.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { InvoiceDeliveryChoice, InvoiceDeliveryOptions } from "../api/invoice-delivery-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import { t } from "../i18n/t.js";
import { readBillCustomer, type OpenBillCustomer } from "../customer-change-flow-bill.js";
import { refusalOf } from "../state/bill-payment.js";
import { billLabel, type storedInvoiceOf } from "../state/bill-state.js";
import type { CounterError } from "../state/counter-error.js";
import { customerReadRefusal } from "../state/customer-change-words.js";
import * as parkInvoice from "../state/park-invoice-choice.js";
import * as payInvoice from "../state/pay-invoice-choice.js";
import { TABLE_REQUEST_LIMIT_MS, limited } from "../state/draft-request.js";
import type { BillPaying } from "../state/table-pay-quote.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import { definitelyRefused } from "../state/write-answer.js";
import type { ReadBills } from "../till-app-helpers.js";
import type {
  InvoiceRecipientDetail,
  TillInvoiceDetailsScreen,
} from "../widgets/invoice-details-screen.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import {
  invoiceRefusalOf,
  readInvoiceDeliveryOptions,
  renderInvoiceDetails,
} from "./invoice-details-view.js";
import type { TillTableOrderScreen } from "./till-table-order-screen.js";

type InvoiceBill = (
  { partyId: string; expectedEdit: BillEditExpected } | { partyId: null; expectedEdit: null }
) & {
  api: TillApi;
  orderId: string;
  revision: number;
  session: number;
  /** The bill's choice, as this screen read it on opening or last saved it, is a full invoice. */
  full: boolean;
  name: string;
  /** What opened the screen. */
  opener?: HTMLElement | undefined;
  screen?: TillTableOrderScreen | undefined;
};

type BillChoice =
  InvoiceRecipientDetail | { invoiceType: "F2"; recipient: null; delivery?: undefined };

interface InvoiceRecipientOptions {
  api(): TillApi;
  readonly store: WorkingOrderStore;
  operatorSession(): number;
  orderVisit(): number;
  fullInvoices(): boolean;
  deviceId(): string | undefined;
  counterBillName(): string | undefined;
  lookupAddress: TillApi["addressLookup"];
  invoiceChoice(): parkInvoice.HeldInvoiceChoice | undefined;
  setInvoiceChoice(value: parkInvoice.HeldInvoiceChoice | undefined): void;
  counterStoredInvoice(): ReturnType<typeof storedInvoiceOf> | undefined;
  setCounterStoredInvoice(value: ReturnType<typeof storedInvoiceOf> | undefined): void;
  storedFullInvoice(
    orderId: string,
  ):
    | { delivery?: InvoiceDeliveryChoice; recipient: InvoiceRecipientDetail["recipient"] | null }
    | undefined;
  choiceCarried(choice: parkInvoice.HeldInvoiceChoice): boolean;
  dropCounterChoice(orderId: string): void;
  hasLeftCounterOrder(orderId: string, session: number): boolean;
  counterExpectedEdit(orderId: string): BillEditExpected | null;
  partyBills(): readonly PartyBill[];
  orderParty(): TableParty | null;
  partyBillsRead(): number;
  loadPartyBills(): Promise<ReadBills>;
  billSaved(orderId: string, from: number, saved: Partial<PartyBill> & { revision: number }): void;
  billChoiceEdit(orderId: string): BillEditExpected | null;
  billChoiceCurrent(expected: BillEditExpected): boolean;
  billChoiceMatches(expected: BillEditExpected): boolean;
  billPaying(): BillPaying | null;
  setBillPaying(value: BillPaying | null): void;
  billPayingNow(id: number): BillPaying | null;
  readPayInvoiceOrder(open: BillPaying): Promise<void>;
  receiptAllowed(open: BillPaying): boolean | undefined;
  payPanelInset(open: BillPaying | null): number;
  focusPay(): void;
  errorKey(): CounterError | undefined;
  setErrorKey(value: CounterError | undefined): void;
}

export class TillInvoiceRecipient {
  #open = false;
  #refusal = "";
  #refusalField = "";
  #orderId?: string;
  #bill?: InvoiceBill;
  #saving = false;
  #lifetime = {};
  #ask = {};
  #counterInvoiceOpener?: { menu: HTMLElement; session: number };
  /** The Pay window whose invoice choice opened the screen. */
  #payInvoiceFrom?: number;
  #deliveryOnPay = false;
  /** Null after a failed or timed-out read. */
  #deliveryOptions: InvoiceDeliveryOptions | null = null;
  #savedDelivery?: InvoiceDeliveryChoice;
  #savedRecipient?: InvoiceRecipientDetail["recipient"];
  #savedAddress?: RememberedAddress;
  #rememberedAddress?: { orderId: string; address: RememberedAddress };
  #reading = false;

  constructor(
    private readonly host: LitElement,
    private readonly options: InvoiceRecipientOptions,
  ) {}

  get reading(): boolean {
    return this.#reading;
  }

  #setReading(reading: boolean): void {
    if (this.#reading === reading) return;
    this.#reading = reading;
    this.host.requestUpdate();
  }

  #setOpen(open: boolean): void {
    if (this.#open === open) return;
    this.#open = open;
    this.host.requestUpdate();
  }

  #setRefusal(message = "", field = ""): void {
    if (message === this.#refusal && field === this.#refusalField) return;
    this.#refusal = message;
    this.#refusalField = field;
    this.host.requestUpdate();
  }

  #setDeliveryOptions(options: InvoiceDeliveryOptions | null): void {
    if (options === this.#deliveryOptions) return;
    this.#deliveryOptions = options;
    this.host.requestUpdate();
  }

  disconnect(): void {
    this.#lifetime = {};
    this.#ask = {};
    this.#setReading(false);
    this.#saving = false;
  }

  newSale(): void {
    this.#setOpen(false);
    this.#orderId = undefined;
  }

  signOut(): void {
    this.#bill = undefined;
    this.#setOpen(false);
    this.#setRefusal();
    this.#ask = {};
    this.#setReading(false);
  }

  chooseFromPay(open: BillPaying, whole = false): void {
    this.#deliveryOnPay = whole;
    const bill = this.options.partyBills().find((row) => row.workingOrderId === open.billId);
    this.#payInvoiceFrom = open.id;
    if (open.found?.payInvoice) {
      const placed = open.found.payInvoice;
      const target: InvoiceBill = {
        api: this.options.api(),
        orderId: open.billId,
        revision: placed.revision,
        expectedEdit: null,
        session: this.options.operatorSession(),
        partyId: null,
        full: placed.invoiceType === "F1",
        name: open.found.label ?? "",
      };
      this.#bill = target;
      this.#orderId = undefined;
      this.#setRefusal();
      void this.#openInvoiceRecipient(
        open.billId,
        () => this.#bill === target && this.options.operatorSession() === target.session,
        { delivery: placed.invoiceDelivery, recipient: placed.recipient ?? null },
      );
    } else if (open.surface === "counter") this.chooseCounter();
    else if (bill !== undefined) this.chooseBillInvoice(bill.workingOrderId, bill.revision);
  }

  /** Pay's choice on a reopened bill, whose customer is its invoice's: the order's own choice no
   * longer changes it, and the box refuses that. */
  async changeReopened(
    open: BillPaying,
    bill: PartyBill,
    flows: Parameters<OpenBillCustomer>[0],
  ): Promise<void> {
    if (open.busy) return;
    const [api, session] = [this.options.api(), this.options.operatorSession()];
    this.options.setBillPaying({ ...open, refusal: null, busy: true });
    const { signal, done } = limited(TABLE_REQUEST_LIMIT_MS);
    let found: OpenBillCustomer | null = null;
    let refusal: PayRefusal | null = null;
    try {
      found = await readBillCustomer(api, open.billId, signal);
    } catch (error) {
      refusal = customerReadRefusal(error);
    } finally {
      done();
    }
    if (session !== this.options.operatorSession() || this.options.billPayingNow(open.id) === null)
      return;
    if (found === null) await this.#readPayInvoiceAfterSave(open.id, open.billId);
    const now = this.options.billPayingNow(open.id);
    if (now === null) return;
    this.options.setBillPaying({ ...now, busy: false, ...(refusal === null ? {} : { refusal }) });
    if (api !== this.options.api() || !this.host.isConnected) return;
    if (found === null) return this.options.focusPay();
    found(flows, {
      backLabel: t("bill_pay.title"),
      billName: billLabel(bill),
      panel: () => ({
        panelInset: this.options.payPanelInset(this.options.billPaying()),
        overPay: true,
      }),
      hold: async (run) => {
        await run();
        await this.#readPayInvoiceAfterSave(open.id, open.billId);
      },
      focus: () => this.options.focusPay(),
    });
  }

  chooseTable(event: Event): void {
    const { workingOrderId, revision } = (
      event as CustomEvent<{
        workingOrderId: string;
        revision: number;
      }>
    ).detail;
    const screen = event
      .composedPath()
      .find(
        (node): node is TillTableOrderScreen =>
          node instanceof HTMLElement && node.localName === "till-table-order-screen",
      );
    this.chooseBillInvoice(workingOrderId, revision, screen);
  }

  chooseBillInvoice(
    workingOrderId: string,
    revision: number,
    screen?: TillTableOrderScreen,
    opener?: HTMLElement,
  ): void {
    if (!this.options.fullInvoices()) return;
    const bill = this.options.partyBills().find((row) => row.workingOrderId === workingOrderId);
    const partyId = this.options.orderParty()?.id;
    if (bill?.revision !== revision || partyId === undefined) return;
    const expectedEdit = this.options.billChoiceEdit(workingOrderId);
    if (expectedEdit === null) return;
    // Without `opener`, the control is taken from the screen's focus where the tap put it there;
    // otherwise focus goes back to the ⋮ (#returnInvoiceFocus).
    const tapped = screen?.shadowRoot?.activeElement;
    const target = {
      orderId: workingOrderId,
      revision,
      partyId,
      session: this.options.operatorSession(),
      full: bill.invoiceType === "F1",
      name: billLabel(bill),
      expectedEdit,
      api: this.options.api(),
      opener: opener ?? tapped?.closest<HTMLElement>("[data-table-menu]") ?? undefined,
      screen,
    };
    this.#bill = target;
    this.#orderId = undefined;
    this.#setRefusal();
    const visit = this.options.orderVisit();
    void this.#openInvoiceRecipient(
      workingOrderId,
      () =>
        this.#bill === target &&
        this.options.operatorSession() === target.session &&
        this.options.orderVisit() === visit,
      { delivery: bill.invoiceDelivery, recipient: bill.recipient },
    );
  }

  chooseCounter(menu?: HTMLElement): void {
    if (!this.options.fullInvoices()) return;
    const orderId = this.options.store.id;
    const session = this.options.operatorSession();
    this.#counterInvoiceOpener = menu === undefined ? undefined : { menu, session };
    this.#orderId = orderId;
    this.#bill = undefined;
    const choice = this.options.invoiceChoice();
    void this.#openInvoiceRecipient(
      orderId,
      () =>
        this.#orderId === orderId &&
        this.options.store.id === orderId &&
        this.options.operatorSession() === session,
      choice?.orderId === orderId ? choice.invoice : this.options.storedFullInvoice(orderId),
    );
  }

  /** A failed or timed-out read reaches the screen as null options, and the screen then keeps
   * `saved.delivery` unless the person changes how the invoice is sent. */
  async #openInvoiceRecipient(
    orderId: string,
    stillAsked: () => boolean,
    saved?: {
      delivery?: InvoiceDeliveryChoice;
      recipient: InvoiceRecipientDetail["recipient"] | null;
    },
  ): Promise<void> {
    const ask = {};
    const pay = this.#fromPay() ? this.#payInvoiceFrom : undefined;
    this.#ask = ask;
    this.#setReading(true);
    const options = await readInvoiceDeliveryOptions(this.options.api(), orderId);
    if (this.#ask !== ask) return;
    this.#setReading(false);
    if (!this.host.isConnected || !stillAsked()) return;
    if (pay !== undefined && this.options.billPaying()?.id !== pay) return;
    if (pay === undefined) this.#deliveryOnPay = this.#bill === undefined;
    this.#setDeliveryOptions(options);
    this.#savedDelivery = saved?.delivery;
    this.#savedRecipient = saved?.recipient ?? undefined;
    this.#savedAddress =
      this.#rememberedAddress?.orderId === orderId ? this.#rememberedAddress.address : undefined;
    this.#setOpen(true);
  }

  #rememberAddress(orderId: string, address: RememberedAddress | undefined): void {
    this.#rememberedAddress = address === undefined ? undefined : { orderId, address };
  }

  /** Saves this till's invoice choice for the order once the basket is saved; answers the revision
   * reached, or undefined when it holds none for the order or the park or early save sent it. */
  async saveChoice(
    id: string,
    expectedEdit: BillEditExpected | null,
    api = this.options.api(),
  ): Promise<number | undefined> {
    const choice = this.options.invoiceChoice();
    if (choice?.orderId !== id || this.options.choiceCarried(choice)) return undefined;
    const saved = await api.setOrderInvoiceChoice(id, {
      revision: this.options.store.revision,
      ...choice.invoice,
      expectedEdit,
    });
    choice.saved = true;
    return saved.revision;
  }

  async #saveCounterPayInvoice(detail: InvoiceRecipientDetail, form: TillInvoiceDetailsScreen) {
    const id = this.options.store.id;
    const session = this.options.operatorSession();
    if (this.#orderId !== id || this.#saving) return;
    const lifetime = this.#lifetime;
    const before = this.options.invoiceChoice();
    const complete = form.writeCompletion();
    this.options.setInvoiceChoice({ orderId: id, invoice: detail });
    this.#saving = true;
    const pay = this.options.billPaying()?.id;
    let reached = true;
    try {
      const revision = await this.saveChoice(id, this.options.counterExpectedEdit(id));
      if (this.options.hasLeftCounterOrder(id, session)) return;
      this.options.store.markChoiceSaved(revision!);
      reached = false;
      this.#rememberAddress(id, form.confirmedAddress);
      this.#setRefusal();
      if (!complete()) return;
      this.#setOpen(false);
      this.#orderId = undefined;
      this.options.focusPay();
    } catch (error) {
      reached = !definitelyRefused(error);
      if (this.options.invoiceChoice()?.invoice === detail)
        this.options.setInvoiceChoice(reached ? undefined : before);
      await this.#showInvoiceRefusal(
        error,
        id,
        () => !this.options.hasLeftCounterOrder(id, session),
      );
    } finally {
      if (this.#lifetime === lifetime) this.#saving = false;
      if (reached) void this.#readPayInvoiceAfterSave(pay, id);
    }
  }

  /** A table's closing buttons wait until the bill has been read as it was saved. */
  async #saveBillInvoiceChoice(
    choice: BillChoice,
    complete: () => boolean,
    address?: RememberedAddress,
  ): Promise<void> {
    const bill = this.#bill;
    if (bill === undefined || this.#saving || bill.api !== this.options.api()) return;
    const save = () => this.#saveBillChoice(bill, choice, complete, address);
    await (bill.screen?.paidBill?.hold(bill.orderId, save) ?? save());
  }

  /** Away from Pay, true when the save may have reached the box and the bill must be read again. */
  async #saveBillChoice(
    bill: InvoiceBill,
    choice: BillChoice,
    complete: () => boolean,
    address?: RememberedAddress,
  ): Promise<boolean> {
    const lifetime = this.#lifetime;
    let writeStarted = false;
    const current = () =>
      this.host.isConnected &&
      this.#lifetime === lifetime &&
      this.#bill === bill &&
      this.options.api() === bill.api &&
      this.options.operatorSession() === bill.session &&
      (bill.partyId === null
        ? this.#fromPay()
        : !writeStarted || this.options.billChoiceMatches(bill.expectedEdit));
    this.#saving = true;
    const pay = this.#fromPay() ? this.options.billPaying()!.id : undefined;
    let reached = false;
    try {
      if (
        bill.partyId === null
          ? pay === undefined
          : !this.options.billChoiceCurrent(bill.expectedEdit)
      )
        throw { code: "draft.out_of_date" };
      writeStarted = true;
      reached = true;
      const saved = await this.options.api().setOrderInvoiceChoice(bill.orderId, {
        revision: bill.revision,
        ...choice,
        expectedEdit: bill.expectedEdit,
      });
      if (!current()) return reached;
      this.#rememberAddress(bill.orderId, address);
      const close = complete();
      // The choice changes no dish or amount, so what was read before it still adds up to the total.
      // Pay reads the bill again itself, and stays on what it last read when that fails.
      const { delivery: invoiceDelivery, ...kept } = choice;
      const now = { ...kept, invoiceDelivery, revision: saved.revision };
      if (pay === undefined) this.options.billSaved(bill.orderId, bill.revision, now);
      bill.revision = saved.revision;
      bill.full = choice.invoiceType === "F1";
      this.#setOpen(!close);
      this.#setRefusal();
      if (close) {
        this.#bill = undefined;
        // The invoice line that opened the screen goes with the full invoice, so focus goes to the ⋮.
        if (!bill.full) bill.opener = undefined;
        this.#returnInvoiceFocus(bill);
      }
      if (pay !== undefined) {
        reached = false;
        await this.#readPayInvoiceAfterSave(pay, bill.orderId);
        if (close) this.options.focusPay();
      } else if (this.options.orderParty()?.id === bill.partyId) {
        reached = false;
        const refreshed = await this.options.loadPartyBills();
        if (
          refreshed.bills === null &&
          refreshed.read === this.options.partyBillsRead() &&
          this.options.orderParty()?.id === bill.partyId &&
          this.options.operatorSession() === bill.session &&
          this.options.errorKey() === undefined
        )
          this.options.setErrorKey("table.reread_failed");
      }
    } catch (error) {
      reached &&= !definitelyRefused(error);
      await this.#showInvoiceRefusal(error, bill.orderId, current);
      if (
        bill.partyId === null &&
        current() &&
        (reached || refusalOf(error).code === "working_order.out_of_date")
      ) {
        reached = false;
        await this.#readPayInvoiceAfterSave(pay, bill.orderId);
        const placed = this.options.billPaying()?.found?.payInvoice;
        if (placed && current()) bill.revision = placed.revision;
      }
    } finally {
      if (this.#lifetime === lifetime) this.#saving = false;
      if (reached) void this.#readPayInvoiceAfterSave(pay, bill.orderId);
    }
    return reached;
  }

  async receiptInstead(open: BillPaying): Promise<void> {
    if (open.busy || this.options.receiptAllowed(open) !== true) return;
    const { billId, surface } = open;
    const bill = this.options.partyBills().find((row) => row.workingOrderId === billId);
    const found = open.found?.payInvoice;
    const edit = found
      ? (open.found?.expectedEdit ?? null)
      : surface === "table"
        ? this.options.billChoiceEdit(billId)
        : this.options.counterExpectedEdit(billId);
    if (surface === "table" && edit === null) return;
    const session = this.options.operatorSession();
    this.options.setBillPaying({ ...open, refusal: null, busy: true });
    let refusal: PayRefusal | null = null;
    let reached = true;
    try {
      const revision =
        found?.revision ?? (surface === "table" ? bill!.revision : this.options.store.revision);
      const saved = await payInvoice.saveReceiptInstead(this.options.api(), billId, revision, edit);
      if (session !== this.options.operatorSession()) return;
      if (
        !found &&
        surface === "counter" &&
        !this.options.hasLeftCounterOrder(billId, open.visit)
      ) {
        this.options.store.markChoiceSaved(saved.revision);
        this.options.setInvoiceChoice(undefined);
        const stored = this.options.counterStoredInvoice();
        if (stored?.orderId === billId)
          this.options.setCounterStoredInvoice({ ...stored, invoiceType: "F2" });
        reached = false;
      }
    } catch (error) {
      reached = !definitelyRefused(error);
      if (!found && reached && surface === "counter") this.options.dropCounterChoice(billId);
      refusal = reached
        ? { code: "network", text: t("bill_pay.invoice_unanswered") }
        : refusalOf(error);
    }
    if (reached || (found && refusal?.code === "working_order.out_of_date"))
      await this.#readPayInvoiceAfterSave(open.id, billId);
    const now = this.options.billPayingNow(open.id);
    if (now !== null)
      this.options.setBillPaying({ ...now, busy: false, ...(refusal === null ? {} : { refusal }) });
    this.options.focusPay();
  }

  /** After an invoice save that answered or may have reached the box, the bill is read again
   * through Pay window `pay`, still open on it, busy until the read ends. */
  async #readPayInvoiceAfterSave(pay: number | undefined, billId: string): Promise<void> {
    const open = pay === undefined ? null : this.options.billPayingNow(pay);
    if (open?.billId !== billId) return;
    this.options.setBillPaying({ ...open, busy: true });
    try {
      await this.options.readPayInvoiceOrder(open);
    } finally {
      const now = this.options.billPayingNow(open.id);
      if (now !== null) this.options.setBillPaying({ ...now, busy: false });
    }
  }

  #fromPay(): boolean {
    return (
      this.#payInvoiceFrom !== undefined && this.#payInvoiceFrom === this.options.billPaying()?.id
    );
  }

  /** A refused printer may have gone: the delivery options are read again. */
  async #showInvoiceRefusal(error: unknown, orderId: string, current: () => boolean) {
    if (!current()) return;
    const { code, message, field } = invoiceRefusalOf(error);
    this.#setRefusal(message, field);
    if (code !== "invoice_delivery.printer_invalid") return;
    this.#deliveryOnPay = false;
    const options = await readInvoiceDeliveryOptions(this.options.api(), orderId);
    if (options !== null && current()) this.#setDeliveryOptions(options);
  }

  render() {
    if (!this.#open) return nothing;
    const bill = this.#bill;
    const orderId = this.#orderId;
    const order = this.host.renderRoot.querySelector("till-table-order-screen");
    const pay = this.#fromPay();
    const orderInset = (bill && order?.orderPaneInset) ?? 0;
    const stored = this.options.counterStoredInvoice();
    return renderInvoiceDetails({
      backLabel: pay
        ? t("bill_pay.title")
        : bill === undefined
          ? t("tab.counter")
          : (order?.tableHeading ?? ""),
      billName: bill?.name ?? this.options.counterBillName() ?? this.options.store.label ?? "",
      panelInset: pay ? this.options.payPanelInset(this.options.billPaying()) : orderInset,
      overPay: pay,
      refreshing: pay && bill?.partyId === null && this.options.billPaying()?.busy === true,
      deliveryOnPay: this.#deliveryOnPay && this.#deliveryOptions?.emailAvailable === true,
      deliveryOptions: this.#deliveryOptions,
      savedDelivery: this.#savedDelivery,
      staged:
        bill?.full === true ||
        (orderId !== undefined &&
          (this.options.invoiceChoice()?.orderId === orderId ||
            (stored?.orderId === orderId && stored.invoiceType === "F1"))),
      savedRecipient: this.#savedRecipient,
      rememberedAddress: this.#savedAddress,
      lookupAddress: this.options.lookupAddress,
      refusal: this.#refusal,
      refusalField: this.#refusalField,
      offerSimplified: this.#invoiceScreenOffersReceipt(),
      deviceId: this.options.deviceId(),
      simplified: (form) => {
        if (!this.#invoiceScreenOffersReceipt()) return;
        void this.#saveBillInvoiceChoice(
          { invoiceType: "F2", recipient: null },
          form.writeCompletion(),
        );
      },
      edited: (field) => {
        if (field !== this.#refusalField) return;
        this.#setRefusal();
      },
      confirmed: (detail, form) => {
        if (this.#bill !== undefined) {
          void this.#saveBillInvoiceChoice(detail, form.writeCompletion(), form.confirmedAddress);
          return;
        }
        if (this.#fromPay()) return void this.#saveCounterPayInvoice(detail, form);
        const id = this.options.store.id;
        if (this.#orderId === id) {
          this.options.setInvoiceChoice({ orderId: id, invoice: detail });
          this.#rememberAddress(id, form.confirmedAddress);
          this.options.setErrorKey(parkInvoice.withoutOverLimit(this.options.errorKey()));
        }
        this.#setOpen(false);
        this.#orderId = undefined;
        this.#returnCounterInvoiceFocus();
      },
      left: () => {
        if (this.#bill !== undefined) this.#returnInvoiceFocus(this.#bill);
        else this.#returnCounterInvoiceFocus();
        this.#setOpen(false);
        this.#orderId = undefined;
        this.#bill = undefined;
        this.#setRefusal();
      },
    });
  }

  /** Opened from Pay, the screen's Receipt instead follows Pay's own; from a table's order, its
   * invoice line's. */
  #invoiceScreenOffersReceipt(): boolean {
    if (this.#bill?.full !== true) return false;
    if (this.#fromPay()) return this.options.receiptAllowed(this.options.billPaying()!) === true;
    return this.#bill.screen?.paidBill?.receiptAllowed(this.#bill.orderId) ?? true;
  }

  /** The control that opened the screen is disabled while its delivery read runs, so the browser
   * has nothing to hand focus back to; it goes to that control, else to the ⋮. */
  #returnInvoiceFocus(bill: InvoiceBill): void {
    if (this.#fromPay()) return this.options.focusPay();
    const { opener, screen, session } = bill;
    if (screen === undefined) return;
    void this.host.updateComplete.then(() => {
      if (session !== this.options.operatorSession() || !screen.isConnected) return;
      const root = screen.shadowRoot!;
      if (opener?.isConnected) opener.focus();
      if (opener === undefined || root.activeElement !== opener)
        root.querySelector<HTMLElement>("[data-table-menu]")?.focus();
    });
  }

  #returnCounterInvoiceFocus(): void {
    if (this.#fromPay()) return this.options.focusPay();
    const opener = this.#counterInvoiceOpener;
    this.#counterInvoiceOpener = undefined;
    if (opener === undefined) return;
    const { menu, session } = opener;
    void this.host.updateComplete.then(() => {
      if (session !== this.options.operatorSession() || !menu.isConnected) return;
      (menu.shadowRoot?.querySelector<HTMLElement>('button[part="trigger"]') ?? menu).focus();
    });
  }
}
