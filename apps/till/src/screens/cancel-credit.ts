import { html, nothing, type TemplateResult } from "lit";
import type { TillApi } from "../api/client.js";
import type { ReopenAnswer } from "../api/orders-api.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { GroupCommand } from "../api/order-types.js";
import type { BillBalance } from "../api/payments-api.js";
import type { CapabilityFlag } from "../layout.js";
import { t } from "../i18n/t.js";
import { refusalOf } from "../state/bill-payment.js";
import type { Sent } from "../state/bill-windows.js";
import type { CounterError } from "../state/counter-error.js";
import type { CopiedBillQuestion } from "../state/copied-bill-question.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { latestCorrectiveOf } from "../state/reopened-bill.js";
import type {
  CancelCrediting,
  MealEndAnswer,
  ReopenedPaymentWay,
} from "../state/till-app-types.js";
import { CANCEL_MAY_HAVE_LANDED, type ReadBills } from "../till-app-helpers.js";
import {
  cancelCreditRefusalOf,
  creditedElsewhere,
  type CancelCreditContinue,
  type CancelCreditDone,
  type CancelCreditRefusal,
  type TillCancelCreditDialog,
} from "../widgets/cancel-credit-dialog.js";
import { readApprovers } from "../widgets/give-back-steps.js";
import {
  approverRefusal,
  pinRefusalKey,
  type OverrideConfirmDetail,
} from "../widgets/supervisor-override-dialog.js";
import { finishRightLacking } from "./finish-right-lacking.js";
import { reopensInPlace } from "./table-bill-controls.js";
import type { ServeLinesDetail } from "./table-service-details.js";

export interface CancelCreditHost {
  readonly api: TillApi;
  readonly orderParty: TableParty | null;
  readonly partyBills: readonly PartyBill[];
  readonly activeTabId: string | undefined;
  readonly tabLinesSettled: boolean;
  readonly capabilities: readonly CapabilityFlag[];
  readonly shadowRoot: ShadowRoot | null;
  readonly copiedBills: Pick<CopiedBillQuestion, "refused">;
  cancelCrediting: CancelCrediting | null;
  mealEndAnswers: ReadonlyMap<string, MealEndAnswer>;
  errorKey: CounterError | undefined;
  closePayForBill(billId: string): void;
  payPanelInset(pane: { billId: string } | "find-bill"): number;
  sentNow(): Sent;
  hasLeftParty(partyId: string, sent: Sent): boolean;
  switchToBill(billId: string): Promise<boolean>;
  retakePartyFromFloor(): Promise<boolean>;
  loadPartyBills(balance?: BillBalance, follow?: boolean): Promise<ReadBills>;
  loadTabLines(): Promise<boolean>;
  loadBillBalance(): Promise<boolean>;
  partyRequest(
    party: TableParty,
    revision: number,
    request: (command: GroupCommand) => Promise<{ revision: number }>,
  ): Promise<number>;
}

export class CancelCredit {
  constructor(
    private readonly host: CancelCreditHost,
    private readonly continuePayment: (billId: string, way: ReopenedPaymentWay) => Promise<void>,
  ) {}

  #cancelCreditings = 0;

  /** Reopen bill chosen on an invoiced bill: its dialog opens, or one that
   * {@link reopensInPlace} reopens at once. */
  open(event: Event): void {
    const { workingOrderId } = (event as CustomEvent<{ workingOrderId: string }>).detail;
    this.#open(workingOrderId);
  }

  openForPayment(workingOrderId: string, way: ReopenedPaymentWay): void {
    this.#open(workingOrderId, way);
  }

  #open(workingOrderId: string, paymentWay?: ReopenedPaymentWay): void {
    const party = this.host.orderParty;
    const bill = this.host.partyBills.find((row) => row.workingOrderId === workingOrderId);
    if (party === null || bill === undefined || this.host.cancelCrediting !== null) return;
    const opening: CancelCrediting = {
      id: ++this.#cancelCreditings,
      ...(paymentWay === undefined ? {} : { paymentWay, revision: bill.revision }),
      partyId: party.id,
      workingOrderId,
      invoiceNumber: bill.invoiceNumber ?? null,
      customer: bill.latestCustomer ?? bill.recipient?.legalName ?? null,
      refusal: null,
      busy: false,
      done: null,
    };
    if (reopensInPlace(bill) && paymentWay === undefined)
      void this.#reopenPaid({ ...opening, paid: { revision: bill.revision, error: null } });
    else this.host.cancelCrediting = opening;
  }

  /** The bill of the party on screen that is being reopened. */
  billReopening(): string | null {
    const open = this.host.cancelCrediting;
    const here = open?.paid !== undefined && open.partyId === this.host.orderParty?.id;
    return here && open.busy ? open.workingOrderId : null;
  }

  async #reopenPaid(open: CancelCrediting, approver?: OverrideConfirmDetail): Promise<void> {
    const { revision, approvers } = open.paid!;
    const listed = this.host.partyBills.some((bill) => bill.workingOrderId === open.workingOrderId);
    const otherBill = () => this.host.activeTabId !== open.workingOrderId;
    if (this.host.orderParty?.id !== open.partyId || !listed || otherBill()) return this.close();
    this.host.errorKey = undefined;
    const answers = [...this.host.mealEndAnswers].filter(([id]) => id !== open.workingOrderId);
    this.host.mealEndAnswers = new Map(answers);
    this.host.cancelCrediting = { ...open, busy: true, paid: { ...open.paid!, error: null } };
    const sent = this.host.sentNow();
    const left = () => this.host.hasLeftParty(open.partyId, sent);
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    let refused: unknown;
    try {
      await this.host.api.reopenBill(
        open.workingOrderId,
        { expectedRevision: revision, ...(approver === undefined ? {} : { approver }) },
        { signal: limit.signal },
      );
    } catch (error) {
      refused = error;
    } finally {
      limit.done();
    }
    if (refused !== undefined && this.#cancelCreditingNow(open.id) !== null && !left()) {
      if (this.host.copiedBills.refused(refused, open.workingOrderId)) return this.close();
      const wantsRight = finishRightLacking(refused) === "sale.rectify";
      if (approver !== undefined && (wantsRight || pinRefusalKey(refusalOf(refused).code))) {
        const error = approverRefusal(refused, approver.personId);
        this.host.cancelCrediting = { ...open, paid: { revision, approvers, error } };
        return;
      }
      if (wantsRight) {
        try {
          const people = await readApprovers(this.host.api, "sale.rectify");
          if (this.#cancelCreditingNow(open.id) !== null)
            this.host.cancelCrediting =
              left() || otherBill()
                ? null
                : { ...open, paid: { revision, approvers: people, error: null } };
          return;
        } catch (error) {
          refused = error;
        }
      }
    }
    if (!left()) await this.host.retakePartyFromFloor();
    if (!left()) {
      const [{ bills }] = await Promise.all([this.host.loadPartyBills(), this.host.loadTabLines()]);
      if (!left()) this.#sayReopened(open, bills, refused);
    }
    // Only now: until the bills are read again, a second press would send the revision just used.
    if (this.#cancelCreditingNow(open.id) !== null) this.close();
  }

  #sayReopened(open: CancelCrediting, bills: readonly PartyBill[] | null, refused: unknown): void {
    if (refused === undefined) {
      if (bills === null) this.host.errorKey = "table.reread_failed";
      return;
    }
    const landed = bills?.some(
      (bill) => bill.workingOrderId === open.workingOrderId && bill.reopened,
    );
    if (this.#cancelCreditingNow(open.id) !== null && !landed)
      this.host.errorKey = { code: refusalOf(refused, false).code };
  }

  #cancelCreditingNow(id: number): CancelCrediting | null {
    return this.host.cancelCrediting?.id === id ? this.host.cancelCrediting : null;
  }

  close(): void {
    this.host.cancelCrediting = null;
  }

  async #onCancelCreditContinue(event: Event): Promise<void> {
    const { stopUnserved } = (event as CustomEvent<CancelCreditContinue>).detail;
    // The dialog's events come only while it is open. A press while a request is out is dropped.
    const open = this.host.cancelCrediting!;
    if (open.busy) return;
    await this.#sendCancelCredit(open, stopUnserved);
  }

  async #sendCancelCredit(open: CancelCrediting, stopUnserved?: true): Promise<void> {
    if (this.host.orderParty?.id !== open.partyId) {
      this.close();
      return;
    }
    const sending: CancelCrediting = { ...open, refusal: null, busy: true };
    this.host.cancelCrediting = sending;
    const sent = this.host.sentNow();
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    let answer: ReopenAnswer;
    try {
      answer = await this.host.api.splitAfterPrint(open.workingOrderId, {
        signal: limit.signal,
        stopUnserved,
        expectedRevision: open.revision,
      });
    } catch (error) {
      if (this.host.copiedBills.refused(error, open.workingOrderId)) return this.close();
      await this.#onCancelCreditRefused(sending, error, sent, stopUnserved ? open.refusal : null);
      return;
    } finally {
      limit.done();
    }
    if (this.#cancelCreditingNow(open.id) === null) return;
    await this.#onSplitAfterPrint(open.id, sent, answer);
  }

  async #onSplitAfterPrint(
    id: number,
    sent: Sent,
    { billId, correctiveNumber, invoice }: ReopenAnswer,
  ): Promise<void> {
    const open = this.#cancelCreditingNow(id);
    if (open === null) return;
    const settled = invoice !== undefined;
    if (open.paymentWay !== undefined) {
      await this.#payAfterReopen(open, sent, billId, settled);
      return;
    }
    this.#showCancelCredited(id, { corrective: correctiveNumber, paid: settled });
    if (this.host.hasLeftParty(open.partyId, sent)) return;
    const shown =
      this.host.activeTabId === open.workingOrderId && (await this.host.switchToBill(billId));
    await this.host.retakePartyFromFloor();
    if (this.host.hasLeftParty(open.partyId, sent)) return;
    await this.host.loadPartyBills();
    if (shown && !this.host.hasLeftParty(open.partyId, sent))
      await Promise.all([this.host.loadTabLines(), this.host.loadBillBalance()]);
  }

  async #payAfterReopen(
    open: CancelCrediting,
    sent: Sent,
    billId: string,
    settled: boolean,
  ): Promise<void> {
    const current = () =>
      this.#cancelCreditingNow(open.id) !== null && !this.host.hasLeftParty(open.partyId, sent);
    if (!current()) return;
    this.host.closePayForBill(open.workingOrderId);
    if (this.host.activeTabId === open.workingOrderId) await this.host.switchToBill(billId);
    if (!current() || this.host.activeTabId !== billId) return this.close();
    await this.host.retakePartyFromFloor();
    if (!current()) return;
    const { bills } = await this.host.loadPartyBills();
    if (!current()) return;
    if (!bills?.some((bill) => bill.workingOrderId === billId)) {
      this.host.errorKey = "table.reread_failed";
      return this.close();
    }
    if (this.host.activeTabId !== billId) return this.close();
    const [linesRead, balanceRead] = await Promise.all([
      this.host.loadTabLines(),
      this.host.loadBillBalance(),
    ]);
    if (!current()) return;
    this.close();
    if (this.host.activeTabId !== billId) return;
    if (linesRead && this.host.tabLinesSettled) {
      const { bills } = await this.host.loadPartyBills();
      if (bills === null && !this.host.hasLeftParty(open.partyId, sent))
        this.host.errorKey = "table.reread_failed";
    } else if (!linesRead || !balanceRead) this.host.errorKey = "table.reread_failed";
    else if (open.paymentWay !== undefined && !settled)
      await this.continuePayment(billId, open.paymentWay);
  }

  /** Mark served in a split's not-served list: the dishes are served, then the split is sent
   * again in the operator's own name. */
  async #onSplitMarkServed(event: Event): Promise<void> {
    const { items } = (event as CustomEvent<ServeLinesDetail>).detail;
    const open = this.host.cancelCrediting;
    const party = this.host.orderParty;
    if (open === null || open.busy || party === null || party.id !== open.partyId) return;
    this.host.cancelCrediting = { ...open, busy: true };
    const sent = this.host.sentNow();
    try {
      await this.host.partyRequest(party, party.revision, (command) =>
        this.host.api.markServed(party.id, items, command),
      );
    } catch (error) {
      const now = this.#cancelCreditingNow(open.id);
      if (now !== null)
        this.host.cancelCrediting = { ...now, refusal: refusalOf(error), busy: false };
      return;
    }
    const now = this.#cancelCreditingNow(open.id);
    if (now === null || this.host.hasLeftParty(open.partyId, sent)) return;
    await this.#sendCancelCredit({ ...now, busy: false });
  }

  #showCancelCredited(id: number, done: CancelCreditDone): void {
    const now = this.#cancelCreditingNow(id);
    if (now === null) return;
    this.host.shadowRoot
      ?.querySelector<TillCancelCreditDialog>("till-cancel-credit-dialog")
      ?.showResult(done);
    this.host.cancelCrediting = { ...now, refusal: null, busy: false, done };
  }

  async #onCancelCreditRefused(
    open: CancelCrediting,
    error: unknown,
    sent: Sent,
    listed: CancelCreditRefusal | null,
  ): Promise<void> {
    if (this.#cancelCreditingNow(open.id) === null) return;
    const refusal = refusalOf(error);
    if (open.paymentWay !== undefined && CANCEL_MAY_HAVE_LANDED.has(refusal.code)) {
      const { bills } = await this.host.loadPartyBills(undefined, false);
      if (this.#cancelCreditingNow(open.id) === null || this.host.hasLeftParty(open.partyId, sent))
        return;
      const successor = bills?.find((row) => row.reopenedFrom === open.workingOrderId);
      if (successor !== undefined)
        return this.#payAfterReopen(
          open,
          sent,
          successor.workingOrderId,
          successor.status === "settled",
        );
    }
    this.host.cancelCrediting = {
      ...open,
      refusal: cancelCreditRefusalOf(error, refusal, listed),
      busy: false,
    };
    const shown = this.host.cancelCrediting;
    if (this.host.hasLeftParty(open.partyId, sent)) return;
    const { bills } = await this.host.loadPartyBills();
    if (this.host.cancelCrediting !== shown || this.host.hasLeftParty(open.partyId, sent)) return;
    const bill = bills?.find((row) => row.workingOrderId === open.workingOrderId);
    if (!CANCEL_MAY_HAVE_LANDED.has(refusal.code) || bill?.status !== "abandoned") return;
    const corrective = latestCorrectiveOf(bills, open.workingOrderId);
    this.#showCancelCredited(open.id, {
      corrective,
      creditedElsewhere: creditedElsewhere(open, bills!),
      paid: bills!.some(
        (row) => row.reopenedFrom === open.workingOrderId && row.status === "settled",
      ),
    });
  }

  render(): TemplateResult | typeof nothing {
    const open = this.host.cancelCrediting;
    if (open === null) return nothing;
    if (open.paid !== undefined)
      return open.paid.approvers === undefined
        ? nothing
        : html`<till-supervisor-override-dialog
            data-reopen-approval
            .inOrderColumn=${true}
            .reason=${t("split.action")}
            .authorizers=${open.paid.approvers}
            .error=${open.paid.error}
            .busy=${open.busy}
            @override-confirm=${(event: CustomEvent<OverrideConfirmDetail>) => {
              event.stopPropagation();
              if (!open.busy) void this.#reopenPaid(open, event.detail);
            }}
            @override-cancel=${(event: Event) => {
              event.stopPropagation();
              this.close();
            }}
          ></till-supervisor-override-dialog>`;
    return html`<till-cancel-credit-dialog
      .forPayment=${open.paymentWay !== undefined}
      .panelInset=${open.paymentWay === undefined ? 0 : this.host.payPanelInset({ billId: open.workingOrderId })}
      .canMarkServed=${this.host.capabilities.includes("hand-over-orders")}
      .invoiceNumber=${open.invoiceNumber}
      .customer=${open.customer}
      .refusal=${open.refusal}
      .busy=${open.busy}
      .done=${open.done}
      @cancel-credit-continue=${(event: Event) => void this.#onCancelCreditContinue(event)}
      @cancel-credit-close=${() => this.close()}
      @split-mark-served=${(event: Event) => void this.#onSplitMarkServed(event)}
    ></till-cancel-credit-dialog>`;
  }
}
