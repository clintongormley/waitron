import type { Reread } from "../state/till-app-types.js";
import { counterItemsEdit } from "../state/pay-for-items.js";
import type { TillCounterScreen } from "./till-counter-screen.js";
import { refusalForDisplay } from "../i18n/codes.js";
import { html, nothing, type TemplateResult } from "lit";
import { compareDecimal, decimal, formatMoney } from "@waitron/shared";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type {
  CloseWithoutPayingRequest,
  CloseWithoutPayingResult,
  CloseWithoutPayingView,
} from "../api/close-without-paying-types.js";
import type { DeviceEquipment, StaffMember } from "../api/device-session-api.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type { BillLookupRow } from "../api/find-bill-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { BillDiscountsController } from "../state/bill-discounts-controller.js";
import { refundOffered, refusalOf } from "../state/bill-payment.js";
import { billLabel, overpaidOf } from "../state/bill-state.js";
import type { BillComposition, Sent } from "../state/bill-windows.js";
import type { CopiedBillQuestion } from "../state/copied-bill-question.js";
import type { CounterError } from "../state/counter-error.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import type { BillPaying, PayingOrder } from "../state/table-pay-quote.js";
import { APPROVER_REFUSALS } from "../state/late-send.js";
import { otherBillRefused } from "../state/table-action-checks.js";
import { receiptPrinterOf } from "../widgets/give-back-steps.js";
import { approverRefusal, type ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import { filingReceiptFault } from "./receipt-printer-note.js";
import "../widgets/close-without-paying-screen.js";
import "../widgets/supervisor-override-dialog.js";

export interface CloseWithoutPayingHost {
  readonly api: TillApi;
  readonly operatorSession: number;
  readonly orderVisit: number;
  readonly orderParty: TableParty | null;
  readonly partyBills: readonly PartyBill[];
  readonly activeTabId: string | undefined;
  readonly deviceEquipment: DeviceEquipment | null;
  readonly mayPrintReceipt: boolean;
  payPanelInset(pane: "find-bill"): number;
  readonly renderRoot: HTMLElement | DocumentFragment;
  readonly copiedBills: Pick<CopiedBillQuestion, "refused">;
  readonly billDiscounts: Pick<BillDiscountsController, "ask">;
  set errorKey(value: CounterError | undefined);
  holdRefusal(billId: string): StringKey | null;
  billComposition(billIds: string[]): BillComposition | null;
  billCompositionCurrent(composition: BillComposition): boolean;
  billCompositionUnchanged(composition: BillComposition): boolean;
  billChoiceCurrent(expected: BillEditExpected): boolean;
  sentNow(): Sent;
  resend<T>(
    send: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
    live: () => boolean,
  ): Promise<T>;
  releaseCounterOrder(id: string): void;
  reloadCounterOrder(id: string, session: number): Promise<Reread>;
  refreshAfterWrite(list: "held", message: "refresh.held_after_sale"): Promise<void>;
  onTableClosed(partyId: string, visit: number, sent: Sent): Promise<void>;
  onTableRefusal(error: unknown): Promise<void>;
  hasLeftParty(partyId: string | undefined, sent: Sent): boolean;
  rereadAmounts(billId: string, visit: number): Promise<void>;
  loadPartyBills(): Promise<unknown>;
  retakePartyFromFloor(): Promise<boolean>;
  refreshBillDraft(): Promise<void>;
  rereadBillDraftNow(): Promise<void>;
  /** Opens the refund window for a cancelled bill's money, or the list of its payments when several
   * can be refunded, answering the id of the payment window its refunds go through, if any. */
  refundCancelled(suggested: string, order: PayingOrder): Promise<number | undefined>;
  /** Payment window `id`, while it is open. */
  billPayingNow(id: number): BillPaying | null;
}

type CounterComposition = Pick<
  BillComposition,
  "api" | "session" | "sent" | "expectedEdits" | "revisions"
> & {
  screen: TillCounterScreen;
  load: number;
};

/** A bill the box left unpaid, opened from Find a bill, whose window `found` opens again. */
type FoundComposition = Omit<CounterComposition, "screen" | "load"> & { found: () => unknown };

type FoundCancel = { label: string } & NonNullable<BillLookupRow["cancels"]>;

interface Closing {
  id: number;
  composition: BillComposition | CounterComposition | FoundComposition;
  billId: string;
  partyId: string | null;
  billRevision: number;
  /** "Bill 1": the screen's back action, its cancel button and the approval sentence. */
  label: string;
  view: CloseWithoutPayingView | null;
  refusal: string | null;
  /** The other bill `refusal` names, said before its words. */
  refusalBill?: string;
  changed: boolean;
  /** The view someone else's change replaced, kept with `changed` until the next press. */
  before: CloseWithoutPayingView | null;
  /** Someone else changed the bill and its fresh figures could not be read: the next press reads
   * them instead of sending the ones the box refused. */
  outdated: boolean;
  busy: boolean;
  approvers?: StaffMember[];
  approverError: ApproverRefusal | null;
  /** A send none of whose attempts was answered: the next press sends it again unchanged, approval
   * included, so the box runs it once or answers as it did. */
  unanswered: CloseWithoutPayingRequest | null;
}

/** The request body; a bill at a table names its party's revision, one with none its own. */
export function closeRequest({
  partyRevision,
  billRevision,
  override,
  ...fields
}: {
  submissionId: string;
  ending: "unpaid" | "cancel";
  shown: string;
  expectedEdits: BillEditExpected[];
  partyRevision: number | undefined;
  billRevision: number;
  override?: { personId: string; pin: string };
}): CloseWithoutPayingRequest {
  return {
    ...fields,
    ...(partyRevision === undefined
      ? { expectedRevision: billRevision }
      : { expectedPartyRevision: partyRevision }),
    ...(override === undefined ? {} : { override }),
  };
}

/** A cancel that leaves its guests' money, tips included, to be given back. */
const holdsMoney = (view: CloseWithoutPayingView | null): view is CloseWithoutPayingView =>
  view?.ending === "cancel" &&
  (compareDecimal(decimal(view.paid), decimal("0")) > 0 ||
    compareDecimal(decimal(view.tips), decimal("0")) > 0);

const codeOf = (error: unknown) =>
  isNetworkFailure(error) ? "server.internal" : refusalOf(error).code;

const STALE = new Set(["party.out_of_date", "working_order.out_of_date", "party.not_open"]);
/** Refusals of the edit states sent: the next press needs them read again. */
const DRAFT_STALE = new Set(["draft.out_of_date", "draft.taken_over"]);

/** Close without paying: reads what closing would do, asks approval for the rights the view says
 * the person lacks, and sends the ending the box decided. */
export class CloseWithoutPaying {
  constructor(
    private readonly host: CloseWithoutPayingHost,
    private readonly update: () => void,
  ) {}

  #closing: Closing | null = null;
  #opens = 0;
  /** The bill this screen cancelled while it held money, and the payment window its refunds go
   * through. */
  #refunding: { order: PayingOrder; payId: number } | null = null;

  get isOpen(): boolean {
    return this.#closing !== null;
  }

  #set(id: number, change: Partial<Closing>): Closing | null {
    if (this.#closing?.id !== id) return null;
    this.#closing = {
      ...this.#closing,
      ...("refusal" in change ? { refusalBill: undefined } : {}),
      ...change,
    };
    this.update();
    return this.#closing;
  }

  open(event: Event, openFound: (billId: string) => unknown): void {
    const { workingOrderId, counterLabel, found } = (
      event as CustomEvent<{ workingOrderId: string; counterLabel?: string; found?: FoundCancel }>
    ).detail;
    if (found !== undefined) {
      if (this.#closing) return;
      return this.#start(workingOrderId, null, found.revisions.expectedRevision ?? 0, found.label, {
        found: () => openFound(workingOrderId),
        session: this.host.operatorSession,
        api: this.host.api,
        sent: this.host.sentNow(),
        expectedEdits: [found.edit],
        revisions: found.revisions,
      });
    }
    if (counterLabel !== undefined) {
      const screen = this.host.renderRoot.querySelector("till-counter-screen");
      if (!screen || screen.store.id !== workingOrderId || this.#closing || screen.store.dirty)
        return;
      this.#start(workingOrderId, null, screen.store.revision, counterLabel, {
        screen,
        load: screen.store.loadGeneration,
        session: this.host.operatorSession,
        api: this.host.api,
        sent: this.host.sentNow(),
        expectedEdits: [],
        revisions: {},
      });
      return;
    }
    const party = this.host.orderParty;
    const bill = this.host.partyBills.find((row) => row.workingOrderId === workingOrderId);
    if (
      party === null ||
      this.#closing !== null ||
      bill === undefined ||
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
    this.#start(workingOrderId, party.id, bill.revision, billLabel(bill), composition);
  }

  #start(
    billId: string,
    partyId: string | null,
    billRevision: number,
    label: string,
    composition: Closing["composition"],
  ) {
    this.#closing = {
      id: ++this.#opens,
      composition,
      billId,
      partyId,
      billRevision,
      label,
      view: null,
      refusal: null,
      changed: false,
      before: null,
      outdated: false,
      busy: true,
      approverError: null,
      unanswered: null,
    };
    this.update();
    void this.#read(this.#closing.id, false);
  }

  close(): void {
    const closing = this.#closing;
    if (closing === null) return;
    this.#closing = null;
    this.update();
    if (
      closing.partyId !== null &&
      !this.host.hasLeftParty(closing.partyId, closing.composition.sent)
    )
      void this.host.loadPartyBills();
  }

  #back({ composition, unanswered }: Closing): void {
    this.close();
    if (!("found" in composition)) return;
    // A cancel nobody answered may have settled the bill, which then has no window.
    if (unanswered === null) composition.found();
    else this.#listAgain();
  }

  #listAgain(): void {
    this.host.renderRoot.querySelector("till-find-bill-screen")?.readAgain();
  }

  async #read(id: number, changed: boolean, refusal: string | null = null): Promise<void> {
    const closing = this.#closing!;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const asked = closing.composition;
      if ("screen" in asked) {
        const edit = await counterItemsEdit(asked.api, closing.billId, { signal: limit.signal });
        if (this.#closing?.id !== id) return;
        asked.expectedEdits = [edit];
      }
      const view = await closing.composition.api.readCloseWithoutPaying(closing.billId, {
        signal: limit.signal,
      });
      const before = changed ? closing.view : null;
      this.#set(id, { view, refusal, changed, before, outdated: false, busy: false });
    } catch (error) {
      if (this.#closing?.id === id && !this.#askedElsewhere(closing, error))
        this.#set(id, {
          refusal: codeOf(error),
          changed: false,
          before: null,
          outdated: closing.outdated || changed,
          busy: false,
        });
    } finally {
      limit.done();
    }
  }

  /** A refusal another question answers closes the screen for it: a copied bill nobody answered
   * asks "Has this table paid?", and a discount no longer holding opens Check the discount. */
  #askedElsewhere(closing: Closing, error: unknown): boolean {
    const close = () => {
      if (this.#closing?.id === closing.id) this.close();
    };
    const counter = closing.partyId === null;
    if (this.host.copiedBills.refused(error, closing.billId, counter ? "counter" : "table"))
      close();
    else if (this.host.billDiscounts.ask(error, { counter, close }) === false) return false;
    return true;
  }

  /** Someone else changed the bill, or a bill's edit state: the table, its bills and their edit
   * states are read again, so the next press is sent with them, and the screen with the box's fresh
   * figures, still saying `refusal`. */
  async #reread(id: number, refusal: string | null = null): Promise<void> {
    const closing = this.#set(id, {
      busy: true,
      refusal,
      approvers: undefined,
      approverError: null,
    })!;
    const partyId = closing.partyId;
    if (partyId === null) {
      this.close();
      const asked = closing.composition;
      if ("found" in asked) {
        if (!this.#live(asked)) return;
        this.host.errorKey = "close_without_paying.changed";
        return this.#listAgain();
      }
      if (
        "screen" in asked &&
        this.#current(closing) &&
        (await this.host.reloadCounterOrder(closing.billId, asked.session)) === "read" &&
        this.#live(asked) &&
        asked.screen.store.id === closing.billId
      )
        this.host.errorKey = "close_without_paying.changed";
      return;
    }
    const here = () =>
      this.#closing?.id === id && !this.host.hasLeftParty(partyId, closing.composition.sent);
    await this.host.retakePartyFromFloor();
    if (here()) await this.host.loadPartyBills();
    if (here() && this.host.activeTabId === closing.billId) await this.host.refreshBillDraft();
    if (this.#closing?.id !== id) return;
    const bills = this.host.partyBills;
    const bill = bills.find((row) => row.workingOrderId === closing.billId);
    const composition =
      here() && bill !== undefined && this.host.activeTabId === closing.billId
        ? this.host.billComposition(bills.map((row) => row.workingOrderId))
        : null;
    if (composition === null) return this.close();
    this.#set(id, { composition, billRevision: bill!.revision });
    await this.#read(id, refusal === null, refusal);
  }

  /** The till still has the API and sign-in the screen was read through. */
  #live(asked: Closing["composition"]): boolean {
    return this.host.api === asked.api && this.host.operatorSession === asked.session;
  }

  /** The party's bills, and the closed bill's edit state, are still as the screen read them. The box
   * refuses a change to the closed bill's edit state; a change to another bill's leaves the party
   * open instead. */
  #current({ composition, billId, billRevision }: Closing): boolean {
    if ("screen" in composition) {
      const { screen, load } = composition;
      return (
        this.#live(composition) &&
        screen.isConnected &&
        screen.stage === "collect" &&
        screen.store.id === billId &&
        screen.store.loadGeneration === load &&
        screen.store.revision === billRevision &&
        !screen.store.dirty
      );
    }
    if ("found" in composition) return this.#live(composition);
    const own = composition.expectedEdits.find((edit) => edit.billId === billId)!;
    return (
      this.host.billCompositionCurrent(composition) &&
      this.host.orderVisit === composition.visit &&
      this.host.billChoiceCurrent(own)
    );
  }

  async #onConfirm(): Promise<void> {
    const closing = this.#closing;
    if (closing === null || closing.busy || closing.view === null) return;
    if (closing.outdated) return this.#reread(closing.id);
    this.#set(closing.id, { changed: false, before: null });
    if (closing.unanswered !== null || closing.view.needs.length === 0)
      return this.#send(closing.id);
    const asked = closing.composition;
    this.#set(closing.id, { busy: true, refusal: null });
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const approvers = await asked.api.listApprovers(closing.view.needs, {
        signal: limit.signal,
      });
      if (this.#live(asked)) this.#set(closing.id, { approvers, approverError: null, busy: false });
    } catch (error) {
      if (this.#live(asked)) this.#set(closing.id, { refusal: codeOf(error), busy: false });
    } finally {
      limit.done();
    }
  }

  async #send(id: number, override?: { personId: string; pin: string }): Promise<void> {
    const closing = this.#closing;
    if (closing?.id !== id || closing.view === null) return;
    const asked = closing.composition;
    if (closing.unanswered === null && !this.#current(closing)) return this.#reread(id);
    const live = () => this.#live(asked);
    const request =
      closing.unanswered ??
      closeRequest({
        submissionId: crypto.randomUUID(),
        ending: closing.view.ending,
        shown: closing.view.shown,
        expectedEdits: asked.expectedEdits,
        partyRevision: asked.revisions.expectedPartyRevision,
        billRevision: closing.billRevision,
        ...(override === undefined ? {} : { override }),
      });
    this.#set(id, { busy: true, refusal: null });
    const visit = this.host.orderVisit;
    const sent = this.host.sentNow();
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const result = await this.host.resend(
        (signal) => asked.api.closeWithoutPaying(closing.billId, request, { signal }),
        limit.signal,
        live,
      );
      if (live()) await this.#done(closing, visit, sent, result);
    } catch (error) {
      if (!live()) return;
      if (isNetworkFailure(error))
        this.#set(id, {
          unanswered: request,
          approvers: undefined,
          approverError: null,
          refusal: codeOf(error),
          busy: false,
        });
      else await this.#refused(id, error, request.override?.personId);
    } finally {
      limit.done();
    }
  }

  /** Why the receipt the box filed did not print, when it answered one that went nowhere. */
  #unprinted({ receiptPrint }: CloseWithoutPayingResult): StringKey | undefined {
    const { mayPrintReceipt, deviceEquipment } = this.host;
    const fault = filingReceiptFault(
      receiptPrint,
      receiptPrinterOf(mayPrintReceipt, deviceEquipment),
    );
    if (fault === null) return undefined;
    return (fault !== "failed" && fault.key) || "paid.receipt_failed";
  }

  async #done(closing: Closing, visit: number, sent: Sent, result: CloseWithoutPayingResult) {
    const unprinted = this.#unprinted(result);
    const say = (orderGone: boolean) => {
      if (unprinted !== undefined) this.host.errorKey = { unprintedReceipt: unprinted, orderGone };
    };
    if (this.#closing?.id === closing.id) {
      this.#closing = null;
      this.update();
    }
    if ("found" in closing.composition) {
      say(false);
      return this.#listAgain();
    }
    if (closing.partyId === null) {
      if (!this.#current(closing)) return;
      // The box reports the party state. A Counter order has no party even while a refund is due.
      if (holdsMoney(closing.view)) {
        say(false);
        await this.#refund(closing.view.paid, {
          surface: "counter",
          billId: closing.billId,
          visit: closing.composition.session,
        });
      } else {
        this.host.releaseCounterOrder(closing.billId);
        say(true);
        await this.host.refreshAfterWrite("held", "refresh.held_after_sale");
      }
      return;
    }
    const left = this.host.hasLeftParty(closing.partyId, sent);
    if (result.state === "closed") {
      await this.host.onTableClosed(closing.partyId, visit, sent);
      // The table's party is gone from the screen now, so any party there is another one.
      if (!left && !this.host.hasLeftParty(undefined, sent)) say(true);
    } else if (!left) {
      await this.host.rereadAmounts(closing.billId, visit);
      if (!this.host.hasLeftParty(closing.partyId, sent)) say(false);
      if (holdsMoney(closing.view) && this.host.activeTabId === closing.billId) {
        void this.host.rereadBillDraftNow();
        await this.#refund(closing.view.paid, { surface: "table", billId: closing.billId, visit });
      }
    }
  }

  async #refund(suggested: string, order: PayingOrder): Promise<void> {
    const payId = await this.host.refundCancelled(suggested, order);
    this.#refunding = payId === undefined ? null : { order, payId };
  }

  /** A refund window of payment window `payId` closed: `balance` is the box's answer to its refund,
   * null when it closed without one. Closing back to several payments keeps the hand-off. */
  refundClosed(payId: number | undefined, balance: BillBalance | null): void {
    const handOff = this.#refunding;
    if (handOff === null || handOff.payId !== payId) return;
    if (balance === null && this.#severalLeft(handOff.payId)) return;
    this.#refunding = null;
    const { order } = handOff;
    if (
      balance?.cancelled === true &&
      (order.surface === "counter"
        ? this.host.operatorSession === order.visit &&
          this.host.renderRoot.querySelector("till-counter-screen")?.store.id === order.billId
        : this.host.activeTabId === order.billId && this.host.orderVisit === order.visit) &&
      balance.payments.some((payment) => refundOffered(payment, balance.status))
    )
      void this.#refund(overpaidOf(balance) ?? "0.00", order);
  }

  #severalLeft(payId: number): boolean {
    const listed = this.host.billPayingNow(payId)?.balance;
    if (listed == null) return false;
    return listed.payments.filter((payment) => refundOffered(payment, listed.status)).length > 1;
  }

  async #refused(id: number, error: unknown, approverId?: string): Promise<void> {
    const closing = this.#set(id, { unanswered: null });
    if (closing === null) return;
    const code = codeOf(error);
    if (
      closing.approvers !== undefined &&
      approverId !== undefined &&
      APPROVER_REFUSALS.has(code)
    ) {
      this.#set(id, { approverError: approverRefusal(error, approverId), busy: false });
      return;
    }
    if (closing.partyId === null && STALE.has(code)) return this.#reread(id);
    if (STALE.has(code)) {
      this.#closing = null;
      this.update();
      if (
        closing.partyId !== null &&
        !this.host.hasLeftParty(closing.partyId, closing.composition.sent)
      )
        await this.host.onTableRefusal(error);
      return;
    }
    if (this.#askedElsewhere(closing, error)) return;
    if (code === "bill.changed") return this.#reread(id);
    if (DRAFT_STALE.has(code)) return this.#reread(id, code);
    this.#set(id, {
      approvers: undefined,
      approverError: null,
      refusal: refusalForDisplay(code, approverId !== undefined),
      refusalBill:
        closing.partyId === null
          ? undefined
          : otherBillRefused(error, closing.billId, this.host.partyBills),
      busy: false,
    });
    if (
      closing.partyId !== null &&
      !this.host.hasLeftParty(closing.partyId, closing.composition.sent)
    )
      await this.host.loadPartyBills();
  }

  #prompt(closing: Closing, view: CloseWithoutPayingView): string {
    return view.ending === "cancel"
      ? fill(t("close_without_paying.approve_cancel"), { bill: closing.label })
      : fill(t("close_without_paying.approve_unpaid"), {
          amount: formatMoney(view.unpaid, currentLocale()),
          bill: closing.label,
        });
  }

  /** The screen and, over it, its approval sheet, whose events stop here so the drawer's override
   * handlers on the wrapper never see them. */
  render(): TemplateResult | typeof nothing {
    const closing = this.#closing;
    if (closing === null) return nothing;
    const found = "found" in closing.composition;
    const inset =
      "screen" in closing.composition
        ? closing.composition.screen.orderPaneInset
        : found
          ? this.host.payPanelInset("find-bill")
          : (this.host.renderRoot.querySelector("till-table-order-screen")?.orderPaneInset ?? 0);
    return html`<till-close-without-paying
        .panelInset=${inset}
        .titleKey=${found ? "close_without_paying.cancel_bill" : "close_without_paying.title"}
        .view=${closing.view}
        .backLabel=${closing.label}
        .billName=${closing.label}
        .refusal=${closing.refusal}
        .refusalBill=${closing.refusalBill ?? null}
        .changed=${closing.changed}
        .replaced=${closing.before}
        .busy=${closing.busy}
        @back=${() => this.#back(closing)}
        @confirm=${() => void this.#onConfirm()}
      ></till-close-without-paying>
      ${
        closing.approvers === undefined || closing.view === null
          ? nothing
          : html`<till-supervisor-override-dialog
              data-close-approval
              .authorizers=${closing.approvers}
              .error=${closing.approverError}
              .busy=${closing.busy}
              .panelInset=${inset}
              .sheet=${{ heading: t("override.title"), prompt: this.#prompt(closing, closing.view) }}
              @override-confirm=${(event: CustomEvent<{ personId: string; pin: string }>) => {
                event.stopPropagation();
                if (!closing.busy) void this.#send(closing.id, event.detail);
              }}
              @override-cancel=${(event: Event) => {
                event.stopPropagation();
                this.#set(closing.id, { approvers: undefined, approverError: null });
              }}
            ></till-supervisor-override-dialog>`
      }`;
  }
}
