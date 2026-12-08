import { html, nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal } from "@waitron/shared";
import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import type { PartyBill, TableParty, TableState } from "../api/floor-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { UnpaidDepartureRequest } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import type { BillDiscountsController } from "../state/bill-discounts-controller.js";
import { refusalOf } from "../state/bill-payment.js";
import { billName, owing, stillOwed } from "../state/bill-state.js";
import type { BillComposition, Departing, Sent } from "../state/bill-windows.js";
import type { CopiedBillQuestion } from "../state/copied-bill-question.js";
import type { CounterError } from "../state/counter-error.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { APPROVER_REFUSALS } from "../state/late-send.js";
import * as payInvoice from "../state/pay-invoice-choice.js";
import { isPartyOutOfDate } from "../state/refusal-errors.js";
import type { ReadBills } from "../till-app-helpers.js";
import { approverRefusal, type ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import { partyTitle } from "../widgets/table-targets.js";
import "../widgets/unpaid-departure-dialog.js";

export interface UnpaidDepartureHost {
  readonly api: TillApi;
  readonly operatorSession: number;
  readonly orderVisit: number;
  readonly orderParty: TableParty | null;
  readonly tables: readonly TableState[];
  readonly partyBills: readonly PartyBill[];
  readonly activeTabId: string | undefined;
  readonly renderRoot: HTMLElement | DocumentFragment;
  readonly copiedBills: Pick<CopiedBillQuestion, "refused">;
  readonly billDiscounts: Pick<BillDiscountsController, "ask">;
  departing: Departing | null;
  departureApprovers: StaffMember[] | undefined;
  departureApproverError: ApproverRefusal | null;
  set errorKey(value: CounterError | undefined);
  set finishRefused(value: boolean);
  holdRefusal(billId: string): StringKey | null;
  billComposition(billIds: string[]): BillComposition | null;
  billCompositionCurrent(composition: BillComposition): boolean;
  billCompositionUnchanged(composition: BillComposition): boolean;
  billChoiceCurrent(expected: BillEditExpected): boolean;
  payInvoiceFacts(): Parameters<typeof payInvoice.shownInvoiceFor>[0];
  sentNow(): Sent;
  resend<T>(
    send: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
    live: () => boolean,
  ): Promise<T>;
  onTableClosed(partyId: string, visit: number, sent: Sent): Promise<void>;
  onTableRefusal(error: unknown): Promise<void>;
  hasLeftParty(partyId: string, sent: Sent): boolean;
  rereadAmounts(billId: string, visit: number): Promise<void>;
  loadPartyBills(): Promise<ReadBills>;
  refreshBillDraft(): Promise<void>;
}

export class UnpaidDeparture {
  constructor(private readonly host: UnpaidDepartureHost) {}

  #departings = 0;

  open(event: Event): void {
    const { workingOrderId } = (event as CustomEvent<{ workingOrderId: string }>).detail;
    const party = this.host.orderParty;
    const bill = this.host.partyBills.find((row) => row.workingOrderId === workingOrderId);
    if (
      party === null ||
      this.host.departing !== null ||
      bill === undefined ||
      bill.leftUnpaid ||
      !owing(bill) ||
      compareDecimal(decimal(stillOwed(bill)), decimal("0")) <= 0 ||
      this.host.activeTabId !== workingOrderId
    )
      return;
    const held = this.host.holdRefusal(workingOrderId);
    if (held !== null) {
      this.host.errorKey = held;
      return;
    }
    const composition = this.host.billComposition(
      this.host.partyBills.map((row) => row.workingOrderId),
    );
    if (composition === null || !this.host.billCompositionUnchanged(composition)) return;
    this.host.departing = {
      composition,
      bill: {
        workingOrderId,
        name: billName(
          this.host.renderRoot.querySelector("till-table-order-screen")?.billPanelPartyName ??
            partyTitle(party, this.host.tables),
          bill,
        ),
        outstanding: stillOwed(bill),
      },
      id: ++this.#departings,
      partyId: party.id,
      reason: "",
      refusal: null,
      busy: false,
    };
  }

  #departingNow(id: number): Departing | null {
    return this.host.departing?.id === id ? this.host.departing : null;
  }

  close(): void {
    this.host.departing = null;
    this.#closeDepartureApprovers();
  }

  #closeDepartureApprovers(): void {
    this.host.departureApprovers = undefined;
    this.host.departureApproverError = null;
  }

  /** The reason confirmed: sent in the operator's own name first, as a refund is. */
  async #onDepartureContinue(event: Event): Promise<void> {
    const { reason } = (event as CustomEvent<{ reason: string }>).detail;
    // The dialog's events come only while it is open. A press while a request is out is dropped.
    const open = this.host.departing;
    if (open === null || open.busy) return;
    await this.#sendDeparture({ ...open, reason });
  }

  /** The approver's PIN leaves in the request and is never kept. */
  async #onDepartureApproverConfirm(event: Event): Promise<void> {
    event.stopPropagation();
    const override = (event as CustomEvent<{ personId: string; pin: string }>).detail;
    // The PIN prompt is drawn only over an open departure dialog.
    const open = this.host.departing;
    if (open === null || open.busy) return;
    this.host.departureApproverError = null;
    await this.#sendDeparture(open, { personId: override.personId, pin: override.pin });
  }

  async #sendDeparture(
    open: Departing,
    override?: { personId: string; pin: string },
  ): Promise<void> {
    const party = this.host.orderParty;
    if (party?.id !== open.partyId) {
      this.close();
      return;
    }
    const asked = open.composition;
    if (!this.host.billCompositionCurrent(asked) || this.host.orderVisit !== asked.visit) return;
    const selectedEdit = asked.expectedEdits.find(
      (edit) => edit.billId === open.bill.workingOrderId,
    )!;
    if (!this.host.billChoiceCurrent(selectedEdit)) {
      this.host.errorKey = { code: "draft.out_of_date" };
      return;
    }
    const live = () => this.host.api === asked.api && this.host.operatorSession === asked.session;
    const sending: Departing = { ...open, refusal: null, busy: true };
    this.host.departing = sending;
    const request: UnpaidDepartureRequest = {
      billId: open.bill.workingOrderId,
      expectedPartyRevision: asked.revisions.expectedPartyRevision!,
      expectedEdits: asked.expectedEdits,
      reason: open.reason,
      ...(override === undefined ? {} : { override }),
      shownInvoice: payInvoice.shownInvoiceFor(
        this.host.payInvoiceFacts(),
        open.bill.workingOrderId,
      ),
    };
    const visit = this.host.orderVisit;
    const sent = this.host.sentNow();
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    let sends = 0;
    let state: "open" | "closed";
    try {
      const result = await this.host.resend(
        (signal) => {
          sends++;
          return asked.api.recordUnpaidDeparture(party.id, request, { signal });
        },
        limit.signal,
        live,
      );
      state = result.state;
    } catch (error) {
      if (!live()) return;
      if (sends > 1) {
        try {
          const bills = await asked.api.getPartyBills(party.id);
          if (!live()) return;
          if (
            bills.some(
              (bill) => bill.workingOrderId === open.bill.workingOrderId && bill.leftUnpaid,
            )
          ) {
            const tables = await asked.api.getTablesState();
            if (!live()) return;
            state = tables.some((table) => table.party?.id === party.id) ? "open" : "closed";
            await this.#onDepartureRecorded(open.id, party.id, visit, sent, state);
            return;
          }
        } catch {
          /* Keep the uncertain request available for confirmation. */
        }
        await this.#onDepartureRefused(
          sending,
          new TypeError("Unconfirmed departure"),
          false,
          sent,
        );
        return;
      }
      if (this.host.copiedBills.refused(error, open.bill.workingOrderId)) return this.close();
      await this.#onDepartureRefused(
        sending,
        error,
        override === undefined,
        sent,
        override?.personId,
      );
      return;
    } finally {
      limit.done();
    }
    if (live()) await this.#onDepartureRecorded(open.id, party.id, visit, sent, state);
  }

  async #onDepartureRecorded(
    id: number,
    partyId: string,
    visit: number,
    sent: Sent,
    state: "open" | "closed",
  ): Promise<void> {
    if (this.#departingNow(id) !== null) this.close();
    if (state === "closed") await this.host.onTableClosed(partyId, visit, sent);
    else if (!this.host.hasLeftParty(partyId, sent)) {
      this.host.finishRefused = false;
      const billId = this.host.activeTabId;
      if (billId !== undefined) await this.host.rereadAmounts(billId, visit);
    }
  }

  async #askDepartureApprover(id: number): Promise<void> {
    const open = this.#departingNow(id);
    if (open === null) return;
    const current = () =>
      this.#departingNow(id) !== null && this.host.billCompositionCurrent(open.composition);
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const approvers = await open.composition.api.listUnpaidDepartureAuthorizers({
        signal: limit.signal,
      });
      const now = this.#departingNow(id);
      if (now === null || !current()) return;
      this.host.departing = { ...now, busy: false };
      this.host.departureApproverError = null;
      this.host.departureApprovers = approvers;
    } catch {
      const now = this.#departingNow(id);
      if (now !== null && current())
        this.host.departing = { ...now, refusal: { code: "approvers" }, busy: false };
    } finally {
      limit.done();
    }
  }

  /**
   * Not permitted opens the approvers' PIN prompt; a refusal of the PIN shows there. A changed or
   * closed party closes the dialog and is said as Finish says it, reloading the table (D19). Any
   * other refusal stays in the dialog, and the party's bills are read again.
   */
  async #onDepartureRefused(
    open: Departing,
    error: unknown,
    unapproved: boolean,
    sent: Sent,
    approverId?: string,
  ): Promise<void> {
    const now = this.#departingNow(open.id);
    if (now === null) return;
    const refusal = refusalOf(error);
    if (unapproved && refusal.code === "authorization.not_permitted") {
      await this.#askDepartureApprover(open.id);
      return;
    }
    if (approverId !== undefined && APPROVER_REFUSALS.has(refusal.code)) {
      this.host.departureApproverError = approverRefusal(error, approverId);
      this.host.departing = { ...now, busy: false };
      return;
    }
    if (isPartyOutOfDate(error) || refusal.code === "party.not_open") {
      this.close();
      if (!this.host.hasLeftParty(open.partyId, sent)) await this.host.onTableRefusal(error);
      return;
    }
    this.#closeDepartureApprovers();
    const close = () => this.close();
    if (!this.host.billDiscounts.ask(error, { counter: false, close }))
      this.host.departing = { ...now, refusal, busy: false };
    if (!this.host.hasLeftParty(open.partyId, sent)) {
      await this.host.loadPartyBills();
      if (this.host.billCompositionCurrent(open.composition)) await this.host.refreshBillDraft();
    }
  }

  /** The departure dialog and, over it, its approver's PIN prompt, whose events stop here so the
   * drawer's override handlers on the wrapper never see them. */
  render(): TemplateResult | typeof nothing {
    const open = this.host.departing;
    if (open === null) return nothing;
    return html`<till-unpaid-departure-dialog
        .panelInset=${this.host.renderRoot.querySelector("till-table-order-screen")?.orderPaneInset ?? 0}
        .bill=${open.bill}
        .refusal=${open.refusal}
        .busy=${open.busy}
        @unpaid-departure-continue=${(event: Event) => void this.#onDepartureContinue(event)}
        @unpaid-departure-close=${() => this.close()}
      ></till-unpaid-departure-dialog>
      ${
        this.host.departureApprovers === undefined
          ? nothing
          : html`<till-supervisor-override-dialog
              data-departure-approval
              .authorizers=${this.host.departureApprovers}
              .error=${this.host.departureApproverError}
              @override-confirm=${(event: Event) => void this.#onDepartureApproverConfirm(event)}
              @override-cancel=${(event: Event) => {
                event.stopPropagation();
                this.#closeDepartureApprovers();
              }}
            ></till-supervisor-override-dialog>`
      }`;
  }
}
