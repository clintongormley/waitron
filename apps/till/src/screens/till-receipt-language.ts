import { html, nothing, type LitElement } from "lit";
import type { TillApi } from "../api/client.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { Sent } from "../state/bill-windows.js";
import type { CounterError } from "../state/counter-error.js";
import { DRAFT_REFUSALS } from "../state/draft-sync.js";
import { counterError } from "../state/refusal-errors.js";
import type { BillPaying } from "../state/table-pay-quote.js";
import type { AskedBill } from "../state/till-app-types.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import { offeredReceiptLanguage, shownReceiptLanguage } from "../widgets/receipt-language.js";
import type { ReprintLanguageDetail } from "../widgets/reprint-language-dialog.js";

interface ReceiptLanguageOptions {
  api(): TillApi;
  readonly store: WorkingOrderStore;
  languages(): string[];
  operatorSession(): number;
  submitting(): boolean;
  setSubmitting(value: boolean): void;
  placing(): boolean;
  parking(): boolean;
  setErrorKey(value: CounterError | undefined): void;
  counterExpectedEdit(id: string): BillEditExpected | null;
  hasLeftCounterOrder(id: string, session: number): boolean;
  reloadChangedOrder(id: string): Promise<void>;
  partyBills(): PartyBill[];
  setPartyBills(value: PartyBill[]): void;
  orderParty(): TableParty | null;
  billChoiceEdit(orderId: string): BillEditExpected | null;
  billChoiceCurrent(expected: BillEditExpected): boolean;
  billChoiceMatches(expected: BillEditExpected): boolean;
  sentNow(): Sent;
  hasLeftParty(partyId: string, sent: Sent): boolean;
  activeTabId(): string | undefined;
  tabRevision(): number;
  setTabRevision(value: number): void;
  loadPartyBills(): Promise<unknown>;
  billPaying(): BillPaying | null;
  setBillPaying(value: BillPaying | null): void;
  billPayingNow(id: number): BillPaying | null;
  focusPay(target: "language"): void;
}

export class TillReceiptLanguage {
  /** The counter basket's receipt language: the one staff chose, or the one stored with a retrieved
   * order. `saved` is false while the server does not hold it yet. With none, or one naming another
   * order, the basket prints in the venue's. */
  #choice?: { orderId: string; language: string; saved: boolean };
  /** The order whose receipt language is being asked: the counter's, or a party bill as it was read
   * when asked. */
  #asking: { orderId: string; bill?: AskedBill } | null = null;

  constructor(
    private readonly host: LitElement,
    private readonly options: ReceiptLanguageOptions,
  ) {}

  chooseCounter(orderId = this.options.store.id): void {
    this.#asking = { orderId };
    this.host.requestUpdate();
  }

  cancel(): void {
    if (this.#asking === null) return;
    this.#asking = null;
    this.host.requestUpdate();
  }

  restore(orderId: string, language: string | undefined): void {
    this.#rememberReceiptLanguage(
      orderId,
      offeredReceiptLanguage(language, this.options.languages()),
      true,
    );
  }

  clearChoice(): void {
    if (this.#choice === undefined) return;
    this.#choice = undefined;
    this.host.requestUpdate();
  }

  hasUnsavedChoice(id: string): boolean {
    return this.#choice?.orderId === id && !this.#choice.saved;
  }

  chosen(orderId: string): string | undefined {
    const choice = this.#choice;
    return choice?.orderId === orderId ? choice.language : undefined;
  }

  counterLanguage(orderId: string): string {
    return shownReceiptLanguage(this.chosen(orderId), this.options.languages());
  }

  #rememberReceiptLanguage(orderId: string, language: string | undefined, saved: boolean): void {
    if (language === undefined) return this.clearChoice();
    this.#choice = { orderId, language, saved };
    this.host.requestUpdate();
  }

  async #onReceiptLanguageChosen(event: CustomEvent<ReprintLanguageDetail>): Promise<void> {
    const asking = this.#asking;
    this.cancel();
    const pay = this.options.billPaying();
    const holdsPay = pay !== null && !pay.busy && pay.billId === asking?.orderId;
    if (holdsPay) this.options.setBillPaying({ ...pay, busy: true });
    try {
      await this.#saveReceiptLanguage(asking, event.detail.language);
    } finally {
      const now = holdsPay ? this.options.billPayingNow(pay.id) : null;
      if (now !== null) {
        this.options.setBillPaying({ ...now, busy: false });
        this.options.focusPay("language");
      }
    }
  }

  /**
   * A basket not yet saved keeps the choice until it is sent: inline with a pay, or saved when the
   * order is held or placed. A saved order's choice is saved at once, so a later inline copy of it
   * matches what the server holds and changes nothing there, leaving the basket's revision right.
   */
  async #saveReceiptLanguage(
    asking: { orderId: string; bill?: AskedBill } | null,
    language: string,
  ): Promise<void> {
    if (asking?.bill !== undefined) {
      await this.#saveBillReceiptLanguage(asking.orderId, asking.bill, language);
      return;
    }
    const id = this.options.store.id;
    if (asking === null || asking.orderId !== id) return;
    if (language === this.counterLanguage(id)) return;
    if (!this.options.store.persisted) {
      this.#rememberReceiptLanguage(id, language, false);
      return;
    }
    if (this.options.submitting() || this.options.placing() || this.options.parking()) return;
    // Holds the pay controls while it is saved, so no pay starts from the revision being replaced.
    this.options.setSubmitting(true);
    const session = this.options.operatorSession();
    this.options.setErrorKey(undefined);
    let outOfDate = false;
    try {
      const saved = await this.options.api().setOrderReceiptLanguage(id, {
        revision: this.options.store.revision,
        language,
        expectedEdit: this.options.counterExpectedEdit(id),
      });
      if (this.options.hasLeftCounterOrder(id, session)) return;
      this.options.store.markChoiceSaved(saved.revision);
      this.#rememberReceiptLanguage(id, language, true);
    } catch (error) {
      if (this.options.hasLeftCounterOrder(id, session)) return;
      if ((error as { code?: string }).code === "working_order.out_of_date") outOfDate = true;
      else {
        const code = (error as { code?: string } | undefined)?.code;
        this.options.setErrorKey(
          code !== undefined && DRAFT_REFUSALS.has(code)
            ? { code }
            : counterError(error, "receipt_language.save_error"),
        );
      }
    } finally {
      this.options.setSubmitting(false);
    }
    if (outOfDate) await this.options.reloadChangedOrder(id);
  }

  tableLanguage(orderId: string): string {
    const bill = this.options.partyBills().find((row) => row.workingOrderId === orderId);
    return shownReceiptLanguage(bill?.receiptLanguage, this.options.languages());
  }

  /** The language Pay's bill prints in, while more than one is offered and its receipt is not
   * printed, after which the box refuses a change; a found Counter bill is not the basket, so it
   * offers none. */
  payLanguage(open: BillPaying): string | null {
    if (this.options.languages().length < 2 || open.printed === true) return null;
    if (open.surface === "table") return this.tableLanguage(open.billId);
    return open.billId === this.options.store.id ? this.counterLanguage(open.billId) : null;
  }

  chooseFromPay(open: BillPaying): void {
    if (this.payLanguage(open) === null || open.busy) return;
    if (open.surface !== "table") this.chooseCounter(open.billId);
    else {
      const bill = this.options.partyBills().find((row) => row.workingOrderId === open.billId);
      if (bill !== undefined) this.#askBillReceiptLanguage(bill.workingOrderId, bill.revision);
    }
  }

  #askBillReceiptLanguage(workingOrderId: string, revision: number): void {
    const bill = this.options.partyBills().find((row) => row.workingOrderId === workingOrderId);
    const partyId = this.options.orderParty()?.id;
    if (bill?.revision !== revision || partyId === undefined) return;
    const expectedEdit = this.options.billChoiceEdit(workingOrderId);
    if (expectedEdit === null) return;
    this.#asking = {
      orderId: workingOrderId,
      bill: {
        revision,
        partyId,
        session: this.options.operatorSession(),
        expectedEdit,
        api: this.options.api(),
      },
    };
    this.host.requestUpdate();
  }

  /** A party bill's choice is saved at once, as its invoice choice is, from the revision it was read
   * at when asked. */
  async #saveBillReceiptLanguage(orderId: string, asked: AskedBill, language: string) {
    if (language === this.tableLanguage(orderId) || this.options.submitting()) return;
    const sent = this.options.sentNow();
    if (
      sent.session !== asked.session ||
      asked.api !== this.options.api() ||
      this.options.hasLeftParty(asked.partyId, sent)
    )
      return;
    // Holds the bill's other actions while it is saved, so none starts from the revision replaced.
    this.options.setSubmitting(true);
    this.options.setErrorKey(undefined);
    let outOfDate = false;
    let writeStarted = false;
    try {
      if (!this.options.billChoiceCurrent(asked.expectedEdit)) throw { code: "draft.out_of_date" };
      writeStarted = true;
      const saved = await this.options.api().setOrderReceiptLanguage(orderId, {
        revision: asked.revision,
        language,
        expectedEdit: asked.expectedEdit,
      });
      if (
        asked.api !== this.options.api() ||
        this.options.hasLeftParty(asked.partyId, sent) ||
        !this.options.billChoiceMatches(asked.expectedEdit)
      )
        return;
      this.options.setPartyBills(
        this.options
          .partyBills()
          .map((bill) =>
            bill.workingOrderId === orderId && bill.revision === asked.revision
              ? { ...bill, revision: saved.revision, receiptLanguage: language }
              : bill,
          ),
      );
      if (this.options.activeTabId() === orderId && this.options.tabRevision() === asked.revision)
        this.options.setTabRevision(saved.revision);
    } catch (error) {
      if (
        asked.api !== this.options.api() ||
        this.options.hasLeftParty(asked.partyId, sent) ||
        (writeStarted && !this.options.billChoiceMatches(asked.expectedEdit))
      )
        return;
      const code = (error as { code?: string } | undefined)?.code;
      outOfDate = code === "working_order.out_of_date";
      this.options.setErrorKey(
        outOfDate
          ? "held.changed_elsewhere"
          : code === "draft.out_of_date" || code === "draft.taken_over"
            ? { code }
            : counterError(error, "receipt_language.save_error"),
      );
    } finally {
      this.options.setSubmitting(false);
    }
    if (outOfDate) await this.options.loadPartyBills();
  }

  /** Saves a chosen language the server does not hold yet, once the basket has been saved. */
  async saveUnsavedChoice(id: string): Promise<void> {
    const choice = this.#choice;
    if (choice?.orderId !== id || choice.saved) return;
    const saved = await this.options.api().setOrderReceiptLanguage(id, {
      revision: this.options.store.revision,
      language: choice.language,
      expectedEdit: this.options.counterExpectedEdit(id),
    });
    if (this.#choice === choice) this.#rememberReceiptLanguage(id, choice.language, true);
    if (this.options.store.id === id) this.options.store.markChoiceSaved(saved.revision);
  }

  render() {
    return this.#asking === null
      ? nothing
      : html`<till-reprint-language-dialog
          purpose="receipt"
          .languages=${this.options.languages()}
          .defaultLanguage=${
            this.#asking.bill === undefined
              ? this.counterLanguage(this.#asking.orderId)
              : this.tableLanguage(this.#asking.orderId)
          }
          @reprint-language-confirm=${(event: CustomEvent<ReprintLanguageDetail>) =>
            void this.#onReceiptLanguageChosen(event)}
          @reprint-language-cancel=${() => this.cancel()}
        ></till-reprint-language-dialog>`;
  }
}
