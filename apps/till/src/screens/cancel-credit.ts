import { html, nothing, type TemplateResult } from "lit";
import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { GroupCommand } from "../api/order-types.js";
import type { BillBalance } from "../api/payments-api.js";
import type { CapabilityFlag } from "../layout.js";
import { refusalOf } from "../state/bill-payment.js";
import type { Sent } from "../state/bill-windows.js";
import type { CounterError } from "../state/counter-error.js";
import type { CopiedBillQuestion } from "../state/copied-bill-question.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { APPROVER_REFUSALS } from "../state/late-send.js";
import { creditedNotice, latestCorrectiveOf } from "../state/reopened-bill.js";
import type { CancelCrediting, ReopenedPaymentWay } from "../state/till-app-types.js";
import { CANCEL_MAY_HAVE_LANDED, type ReadBills } from "../till-app-helpers.js";
import {
  cancelCreditApprovers,
  cancelCreditRefusalOf,
  creditedElsewhere,
  type CancelCreditContinue,
  type CancelCreditDone,
  type CancelCreditMode,
  type CancelCreditRefusal,
  type TillCancelCreditDialog,
} from "../widgets/cancel-credit-dialog.js";
import { approverRefusal, type ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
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
  cancelCreditApprovers: StaffMember[] | undefined;
  cancelCreditApproverError: ApproverRefusal | null;
  errorKey: CounterError | undefined;
  closePayForBill(billId: string): void;
  payPanelInset(billId: string): number;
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

  /** Nothing was served, or Reopen bill, chosen on an invoiced bill: its dialog opens. */
  open(event: Event, mode: CancelCreditMode): void {
    const { workingOrderId } = (event as CustomEvent<{ workingOrderId: string }>).detail;
    this.#open(workingOrderId, mode);
  }

  openForPayment(workingOrderId: string, way: ReopenedPaymentWay): void {
    this.#open(workingOrderId, "split", way);
  }

  #open(workingOrderId: string, mode: CancelCreditMode, paymentWay?: ReopenedPaymentWay): void {
    const party = this.host.orderParty;
    const bill = this.host.partyBills.find((row) => row.workingOrderId === workingOrderId);
    if (party === null || bill === undefined || this.host.cancelCrediting !== null) return;
    this.host.cancelCrediting = {
      id: ++this.#cancelCreditings,
      mode,
      ...(paymentWay === undefined ? {} : { paymentWay }),
      partyId: party.id,
      workingOrderId,
      invoiceNumber: bill.invoiceNumber ?? null,
      customer: bill.latestCustomer ?? bill.recipient?.legalName ?? null,
      reason: "",
      refusal: null,
      busy: false,
      done: null,
    };
  }

  #cancelCreditingNow(id: number): CancelCrediting | null {
    return this.host.cancelCrediting?.id === id ? this.host.cancelCrediting : null;
  }

  close(): void {
    this.host.cancelCrediting = null;
    this.#closeCancelCreditApprovers();
  }

  #closeCancelCreditApprovers(): void {
    this.host.cancelCreditApprovers = undefined;
    this.host.cancelCreditApproverError = null;
  }

  /** The reason confirmed: sent in the operator's own name first, as a departure is. */
  async #onCancelCreditContinue(event: Event): Promise<void> {
    const { reason, stopUnserved } = (event as CustomEvent<CancelCreditContinue>).detail;
    // The dialog's events come only while it is open. A press while a request is out is dropped.
    const open = this.host.cancelCrediting!;
    if (open.busy) return;
    await this.#sendCancelCredit({ ...open, reason }, undefined, stopUnserved);
  }

  /** The approver's PIN leaves in the request and is never kept. */
  async #onCancelCreditApproverConfirm(event: Event): Promise<void> {
    event.stopPropagation();
    const override = (event as CustomEvent<{ personId: string; pin: string }>).detail;
    // The PIN prompt is drawn only over an open cancel dialog.
    const open = this.host.cancelCrediting!;
    if (open.busy) return;
    this.host.cancelCreditApproverError = null;
    await this.#sendCancelCredit(open, { personId: override.personId, pin: override.pin });
  }

  async #sendCancelCredit(
    open: CancelCrediting,
    override?: { personId: string; pin: string },
    stopUnserved?: true,
  ): Promise<void> {
    if (this.host.orderParty?.id !== open.partyId) {
      this.close();
      return;
    }
    const sending: CancelCrediting = { ...open, refusal: null, busy: true };
    this.host.cancelCrediting = sending;
    const sent = this.host.sentNow();
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    let answer: { billId: string; correctiveNumber: string } | { filed: CancelCreditDone["filed"] };
    try {
      if (open.mode === "split")
        answer = await this.host.api.splitAfterPrint(open.workingOrderId, {
          signal: limit.signal,
          stopUnserved,
        });
      else
        answer = await this.host.api.cancelOrder(open.workingOrderId, open.reason, override, {
          signal: limit.signal,
        });
    } catch (error) {
      if (this.host.copiedBills.refused(error, open.workingOrderId)) return this.close();
      await this.#onCancelCreditRefused(
        sending,
        error,
        override === undefined,
        sent,
        override?.personId,
        stopUnserved ? open.refusal : null,
      );
      return;
    } finally {
      limit.done();
    }
    if (this.#cancelCreditingNow(open.id) === null) return;
    this.#closeCancelCreditApprovers();
    if ("filed" in answer) await this.#onCancelCredited(open.id, sent, answer.filed);
    else await this.#onSplitAfterPrint(open.id, sent, answer);
  }

  async #onSplitAfterPrint(
    id: number,
    sent: Sent,
    { billId, correctiveNumber }: { billId: string; correctiveNumber: string },
  ): Promise<void> {
    const open = this.#cancelCreditingNow(id);
    if (open === null) return;
    if (open.paymentWay !== undefined) {
      await this.#payAfterReopen(open, sent, billId);
      return;
    }
    const done = { filed: "corrective", corrective: correctiveNumber } as const;
    this.#showCancelCredited(id, done);
    if (this.host.hasLeftParty(open.partyId, sent)) return;
    const shown =
      this.host.activeTabId === open.workingOrderId && (await this.host.switchToBill(billId));
    await this.host.retakePartyFromFloor();
    if (this.host.hasLeftParty(open.partyId, sent)) return;
    const { bills } = await this.host.loadPartyBills();
    if (this.host.hasLeftParty(open.partyId, sent)) return;
    if (bills?.some((bill) => bill.workingOrderId === billId && bill.status === "settled")) {
      const paid = creditedNotice(bills, { to: billId, customer: open.customer ?? undefined });
      this.#showCancelCredited(id, { ...done, paid });
    }
    if (shown) await Promise.all([this.host.loadTabLines(), this.host.loadBillBalance()]);
  }

  async #payAfterReopen(open: CancelCrediting, sent: Sent, billId: string): Promise<void> {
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
    const reopened = bills?.find((bill) => bill.workingOrderId === billId);
    if (reopened === undefined) {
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
    else if (open.paymentWay !== undefined && reopened.status !== "settled")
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

  /** A corrective's number is read from the bills after the result is shown. A read without a
   * time limit must not hold the dialog busy, and an old read must not replace a later result. */
  async #onCancelCredited(id: number, sent: Sent, filed: CancelCreditDone["filed"]): Promise<void> {
    const open = this.#cancelCreditingNow(id);
    if (open === null) return;
    this.#showCancelCredited(id, { filed, corrective: null });
    const shown = this.host.cancelCrediting;
    if (this.host.hasLeftParty(open.partyId, sent)) return;
    await this.host.retakePartyFromFloor();
    if (this.host.hasLeftParty(open.partyId, sent)) return;
    const { bills } = await this.host.loadPartyBills();
    if (this.host.cancelCrediting === shown && !this.host.hasLeftParty(open.partyId, sent)) {
      const corrective = latestCorrectiveOf(bills, open.workingOrderId);
      this.#showCancelCredited(id, { filed, corrective });
    }
  }

  #showCancelCredited(id: number, done: CancelCreditDone): void {
    const now = this.#cancelCreditingNow(id);
    if (now === null) return;
    this.host.shadowRoot
      ?.querySelector<TillCancelCreditDialog>("till-cancel-credit-dialog")
      ?.showResult(done);
    this.host.cancelCrediting = { ...now, refusal: null, busy: false, done };
  }

  /** Those holding `permission`, which the cancel in dialog `id` was refused for, are read. */
  async #askCancelCreditApprover(id: number, permission?: string): Promise<void> {
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const approvers = await cancelCreditApprovers(this.host.api, permission, limit.signal);
      const now = this.#cancelCreditingNow(id);
      if (now === null) return;
      this.host.cancelCrediting = { ...now, busy: false };
      this.host.cancelCreditApproverError = null;
      this.host.cancelCreditApprovers = approvers;
    } catch {
      const now = this.#cancelCreditingNow(id);
      if (now !== null)
        this.host.cancelCrediting = { ...now, refusal: { code: "approvers" }, busy: false };
    } finally {
      limit.done();
    }
  }

  async #onCancelCreditRefused(
    open: CancelCrediting,
    error: unknown,
    unapproved: boolean,
    sent: Sent,
    approverId?: string,
    listed: CancelCreditRefusal | null = null,
  ): Promise<void> {
    if (this.#cancelCreditingNow(open.id) === null) return;
    const refusal = refusalOf(error);
    if (unapproved && open.mode === "cancel" && refusal.code === "authorization.not_permitted") {
      await this.#askCancelCreditApprover(open.id, refusal.permission);
      return;
    }
    if (approverId !== undefined && APPROVER_REFUSALS.has(refusal.code)) {
      this.host.cancelCreditApproverError = approverRefusal(error, approverId);
      this.host.cancelCrediting = { ...open, busy: false };
      return;
    }
    if (open.paymentWay !== undefined && CANCEL_MAY_HAVE_LANDED.has(refusal.code)) {
      const { bills } = await this.host.loadPartyBills(undefined, false);
      if (this.#cancelCreditingNow(open.id) === null || this.host.hasLeftParty(open.partyId, sent))
        return;
      const successor = bills?.find((row) => row.reopenedFrom === open.workingOrderId);
      if (successor !== undefined)
        return this.#payAfterReopen(open, sent, successor.workingOrderId);
    }
    this.#closeCancelCreditApprovers();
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
      filed: corrective === null ? "cancellation" : "corrective",
      corrective,
      creditedElsewhere: creditedElsewhere(open, bills!),
    });
  }

  /** The cancel dialog and, over it, its approver's PIN prompt, whose events stop here so the
   * drawer's override handlers on the wrapper never see them. */
  render(): TemplateResult | typeof nothing {
    const open = this.host.cancelCrediting;
    if (open === null) return nothing;
    return html`<till-cancel-credit-dialog
        .mode=${open.mode}
        .forPayment=${open.paymentWay !== undefined}
        .panelInset=${open.paymentWay === undefined ? 0 : this.host.payPanelInset(open.workingOrderId)}
        .canMarkServed=${this.host.capabilities.includes("hand-over-orders")}
        .invoiceNumber=${open.invoiceNumber}
        .customer=${open.customer}
        .refusal=${open.refusal}
        .busy=${open.busy}
        .done=${open.done}
        @cancel-credit-continue=${(event: Event) => void this.#onCancelCreditContinue(event)}
        @cancel-credit-close=${() => this.close()}
        @split-mark-served=${(event: Event) => void this.#onSplitMarkServed(event)}
      ></till-cancel-credit-dialog>
      ${
        this.host.cancelCreditApprovers === undefined
          ? nothing
          : html`<till-supervisor-override-dialog
              data-cancel-credit-approval
              .authorizers=${this.host.cancelCreditApprovers}
              .error=${this.host.cancelCreditApproverError}
              @override-confirm=${(event: Event) => void this.#onCancelCreditApproverConfirm(event)}
              @override-cancel=${(event: Event) => {
                event.stopPropagation();
                this.#closeCancelCreditApprovers();
              }}
            ></till-supervisor-override-dialog>`
      }`;
  }
}
