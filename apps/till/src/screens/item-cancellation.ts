import {
  compareDecimal,
  decimal,
  type BillSetMenuState,
  type PendingDiscountView,
} from "@waitron/shared";
import { cancelRefusal, readSelected, type CancelSelection } from "./cancel-selected.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { StoredLines } from "../widgets/basket.js";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { CurrentOrders, TabLine } from "../api/kitchen-api.js";
import type {
  CancellationRead,
  CancelItemRequest,
  CancelWouldClose,
} from "../api/line-cancel-types.js";
import type { TillSaleResult } from "../api/payments-api.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import { codeMessage, refusalForDisplay, isMoney } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import {
  counterCancelAmounts,
  hasWholePortions,
  listedCancelAmounts,
} from "../state/adjust-target.js";
import { isBillMoneyRefusal } from "../state/bill-payment.js";
import type { BillDiscountsController } from "../state/bill-discounts-controller.js";
import type { Adjusting, BillComposition, CancellingItem } from "../state/bill-windows.js";
import { listedDiscountsOf } from "../state/cancel-below-paid.js";
import type { CounterError } from "../state/counter-error.js";
import { checkWording } from "../state/discount-check-words.js";
import { DRAFT_REFUSALS, limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { APPROVER_REFUSALS } from "../state/late-send.js";
import type { TenderRefundSession } from "../state/tender-refund.js";
import type { Reread, SettlementDocument } from "../state/till-app-types.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import { cancelRefundFill, REASON_REFUSALS } from "../till-app-helpers.js";
import { refusalField } from "../state/adjustment-refusal-field.js";
import { cancelLeft, type CancelAmounts, type CancelItemChoice } from "../state/cancel-answers.js";
import type { GiveBackFill } from "../widgets/give-back-draft.js";
import { approverRefusal } from "../widgets/supervisor-override-dialog.js";

/** What a screen's `cancel-item` event names: the row to cancel, and what staff already said of it.
 * `amountsKnown`: the screen found every dish of the row on an open bill whose summary is at its
 * lines' revision; without it the sheet shows no amounts. */
export type CancelItemDetail = Pick<CancellingItem, "lineId" | "lineIds" | "preparationStarted"> & {
  amountsKnown?: true;
  selection?: CancelSelection;
};

/** The bill's total before and after, when the box refused a cancel because it would close the
 * bill (`CancelWouldClose`). */
function closingBill(error: unknown): CancelWouldClose["billTotal"] | null {
  const refused = error as Partial<CancelWouldClose> | undefined;
  const bill = refused?.billTotal;
  return refused?.code === "bill.cancel_would_close" && isMoney(bill?.before) && isMoney(bill.after)
    ? { before: bill.before, after: bill.after }
    : null;
}

type CancellationScope = Pick<
  CancellingItem,
  "partyId" | "billId" | "session" | "visit" | "api" | "bill" | "counter"
>;

export type CancellationOpening = CancellationScope & { controller: AbortController };

/** A Counter basket's stored order as loaded once: `load` is the store's `loadGeneration`. */
export type CounterLoad = Pick<CancellationScope, "billId" | "session" | "api"> & { load: number };

/** The refusals of a table dish's cancellation read when the dish is gone, on another table's bill
 * or on an abandoned bill (`apps/server/src/line-cancel-context.ts`). */
const DISH_GONE: ReadonlySet<unknown> = new Set([
  "tab.line_not_found",
  "bill.other_party",
  "tab.not_open",
]);

interface ItemCancellationHost {
  readonly api: TillApi;
  readonly isConnected: boolean;
  readonly operatorSession: number;
  readonly orderVisit: number;
  readonly counterShown: boolean;
  readonly store: Pick<WorkingOrderStore, "id" | "loadGeneration" | "revision">;
  readonly orderParty: TableParty | null;
  readonly activeTabId: string | undefined;
  readonly tabLines: readonly TabLine[];
  readonly partyBills: readonly PartyBill[];
  readonly tabRevision: number;
  readonly currentOrders: CurrentOrders | null;
  readonly currentOrdersUnread: boolean;
  readonly adjusting: Adjusting | null;
  readonly adjustOpening: boolean;
  readonly groupCommandBusy: boolean;
  readonly tenderRefundSession: TenderRefundSession | undefined;
  readonly updateComplete: Promise<boolean>;
  readonly billDiscounts: BillDiscountsController;
  errorKey: CounterError | undefined;
  cancelItemRead: CancellationOpening | undefined;
  cancellingItem: CancellingItem | null;
  cancelItems: number;
  setResult(result: TillSaleResult): void;
  billComposition(billIds: string[]): BillComposition | null;
  billCompositionCurrent(composition: BillComposition): boolean;
  billCompositionUnchanged(composition: BillComposition): boolean;
  hasLeftOrder(billId: string, visit: number): boolean;
  hasLeftCounterOrder(billId: string, session: number): boolean;
  refundMethodAllowed(row: RefundableTender): boolean;
  counterStillAdjustable(open: Pick<Adjusting, "orderId" | "revision">): boolean;
  resend<T>(
    send: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
    live: () => boolean,
  ): Promise<T>;
  notePartyRevision(partyId: string, revision: number): void;
  showTicket(billId: string, invoiceIssuedNow: boolean, settlement: SettlementDocument): void;
  reloadCounterOrder(billId: string, session: number): Promise<Reread>;
  heldOrders(): readonly { id: string; partyId?: string | null }[];
  counterExpectedEdit(billId: string): BillEditExpected | null;
  /** The listing the Counter's basket adjusts (`adjustableListing`). */
  counterListing(): StoredLines | null;
  /** The Counter order's discounts as last read, with their revision, and its set menus. */
  counterOrderRead(billId: string): {
    read: { revision: number; discounts: readonly PendingDiscountView[] } | undefined;
    setMenus: BillSetMenuState | undefined;
  };
  returnCounterFocus(open: CancellingItem): Promise<void>;
  rereadAmounts(billId: string, visit: number): Promise<void>;
  releaseCounterOrder(billId: string): void;
  refreshHeldAfterSale(): Promise<void>;
  printOwedReceipt(billId: string): Promise<void> | undefined;
  requestLeave(proceed: () => void | Promise<void>): void;
  openHistoricalReceipt(
    row: { saleId: string; workingOrderId: string; refundId: null },
    cancellation: CancellingItem,
    fill: GiveBackFill | undefined,
  ): Promise<void>;
  refreshBillDraft(): Promise<void>;
}

export class ItemCancellation {
  constructor(private readonly host: ItemCancellationHost) {}

  cancellationCurrent(open: CancellationScope): boolean {
    return open.counter !== undefined
      ? this.counterOrderCurrent({ ...open, load: open.counter.load })
      : this.#sameSession(open) &&
          open.bill !== null &&
          this.host.billCompositionCurrent(open.bill) &&
          this.host.orderParty?.id === open.partyId &&
          !this.host.hasLeftOrder(open.billId, open.visit);
  }

  #sameSession(open: Pick<CancellationScope, "api" | "session">): boolean {
    return (
      this.host.isConnected &&
      open.api === this.host.api &&
      open.session === this.host.operatorSession
    );
  }

  #counterOrderHeld(open: CancellationScope): boolean {
    return open.counter !== undefined && this.#holdsLoad({ ...open, load: open.counter.load });
  }

  /** The Counter is shown, for the same api and session, its basket still holding the stored order
   * `billId` as loaded at `load`. */
  counterOrderCurrent(open: CounterLoad): boolean {
    return this.host.counterShown && this.#holdsLoad(open);
  }

  #holdsLoad(open: CounterLoad): boolean {
    return (
      this.#sameSession(open) &&
      this.host.store.id === open.billId &&
      this.host.store.loadGeneration === open.load
    );
  }

  cancellationPaymentAvailable(row: RefundableTender): boolean {
    return (
      (row.method === "cash" || row.method === "card") &&
      row.pendingRefundId === null &&
      compareDecimal(decimal(row.appliedRemaining), decimal("0")) > 0
    );
  }

  cancellationRefundAvailable(open: CancellingItem): boolean {
    return (
      open.consent.context.billStatus === "settled" &&
      open.consent.saleId !== undefined &&
      this.host.tenderRefundSession !== undefined &&
      open.refundableTenders.some(
        (row) => this.cancellationPaymentAvailable(row) && this.host.refundMethodAllowed(row),
      )
    );
  }

  async cancellationTenders(
    api: TillApi,
    consent: CancellationRead,
    signal?: AbortSignal,
  ): Promise<RefundableTender[]> {
    return consent.context.billStatus === "settled" &&
      consent.saleId !== undefined &&
      this.host.tenderRefundSession !== undefined
      ? api.getRefundableTenders(consent.saleId, { signal })
      : [];
  }

  closeCancelItem(): void {
    this.host.cancelItemRead?.controller.abort();
    this.host.cancelItemRead = undefined;
    this.host.cancellingItem = null;
  }

  async onCancelItem(event: CustomEvent<CancelItemDetail>): Promise<void> {
    try {
      await this.#open(event);
    } finally {
      event.detail.selection?.settled();
    }
  }

  async #open(event: CustomEvent<CancelItemDetail>) {
    if (
      this.host.cancellingItem !== null ||
      this.host.cancelItemRead !== undefined ||
      this.host.adjusting !== null ||
      this.host.adjustOpening ||
      this.host.groupCommandBusy ||
      this.host.orderParty === null ||
      this.host.activeTabId === undefined
    )
      return;
    const lineId = event.detail.lineId;
    const lineIds = event.detail.lineIds === undefined ? {} : { lineIds: event.detail.lineIds };
    const line = this.host.tabLines.find((row) => row.id === lineId && row.parentLineNo == null);
    const recorded = [
      ...(this.host.currentOrders?.ungrouped ?? []),
      ...(this.host.currentOrders?.groups.flatMap((group) => group.rows) ?? []),
    ].find((row) => row.lineId === lineId && row.workingOrderId === this.host.activeTabId);
    if (line === undefined && recorded === undefined) return;
    const bill = this.host.billComposition([this.host.activeTabId]);
    if (bill === null) return;
    const opening = {
      bill,
      partyId: this.host.orderParty.id,
      billId: this.host.activeTabId,
      session: this.host.operatorSession,
      visit: this.host.orderVisit,
      api: this.host.api,
      controller: new AbortController(),
    };
    this.host.cancelItemRead = opening;
    this.host.errorKey = undefined;
    try {
      const selection = event.detail.selection;
      if (selection) {
        const result = await readSelected(selection, bill, opening.controller.signal, (ids) =>
          this.#amountsAt(bill.billId, ids, selection.revision),
        );
        if (
          this.host.cancelItemRead !== opening ||
          !selection.current() ||
          !this.cancellationCurrent(opening) ||
          !this.host.billCompositionUnchanged(bill)
        )
          return;
        this.host.cancellingItem = {
          ...opening,
          ...result,
          id: ++this.host.cancelItems,
          lineId,
          name: line?.name ?? recorded?.name ?? "",
          wholeLine: true,
          refundableTenders: [],
          busy: false,
          refusal: "",
        };
        return;
      }
      const consent = await opening.api.getCancellation(opening.partyId, lineId, {
        signal: opening.controller.signal,
        ...lineIds,
      });
      if (this.host.cancelItemRead !== opening || !this.cancellationCurrent(opening)) return;
      const refundableTenders = await this.cancellationTenders(
        opening.api,
        consent,
        opening.controller.signal,
      );
      if (this.host.cancelItemRead !== opening || !this.cancellationCurrent(opening)) return;
      if (!this.host.billCompositionUnchanged(opening.bill)) return;
      if (consent.billId !== opening.billId) {
        this.host.errorKey = { code: "tab.cancel_context_changed" };
        return;
      }
      const amounts =
        event.detail.amountsKnown === true
          ? this.#amountsAt(opening.billId, event.detail.lineIds ?? [lineId], consent.billRevision)
          : undefined;
      this.host.cancellingItem = {
        ...opening,
        id: ++this.host.cancelItems,
        lineId,
        ...lineIds,
        ...(event.detail.preparationStarted ? { preparationStarted: true as const } : {}),
        ...(amounts === undefined ? {} : { amounts }),
        name: line?.name ?? recorded?.name ?? "",
        wholeLine: !hasWholePortions({
          unitPrecision: line?.unitPrecision ?? recorded?.unitPrecision ?? 0,
          countsWholePortions: line?.countsWholePortions ?? recorded?.countsWholePortions,
        }),
        unitName: line?.unitName ?? recorded?.unitName,
        consent,
        refundableTenders,
        busy: false,
        refusal: "",
      };
    } catch (error) {
      if (this.host.cancelItemRead === opening && this.cancellationCurrent(opening))
        this.host.errorKey = cancelRefusal(
          (error as { code?: string } | undefined)?.code ?? "server.internal",
          event.detail.selection?.count,
        );
    } finally {
      if (this.host.cancelItemRead === opening) this.host.cancelItemRead = undefined;
    }
  }

  async onCancelItemChoice(event: CustomEvent<CancelItemChoice>): Promise<void> {
    event.stopPropagation();
    let open = this.host.cancellingItem;
    if (
      open === null ||
      open.busy ||
      (open.reasonsLoading === true && event.detail.reasonId !== undefined) ||
      open.approval !== undefined ||
      !this.cancellationCurrent(open) ||
      event.detail.lineId !== open.lineId
    )
      return;
    if (!this.#cancellationReady(open)) return;
    const choice = event.detail;
    if (open.reasonsLoading === true) open = { ...open, reasonsLoading: false };
    if (open.stop !== undefined) open = { ...open, stop: undefined };
    if (open.selected) return this.#sendItemCancellation(open, choice);
    if (choice.outcome === "remove_charge") {
      if (choice.consent.context.stage === "started" || choice.preparationStarted === true)
        await this.#previewItemCancellation(open, choice);
      else await this.#sendItemCancellation(open, choice);
      return;
    }
    if (choice.outcome === "keep_charge" || choice.outcome === "refund")
      await this.#sendItemCancellation(open, choice);
  }

  async loadCancelReasons(event: Event): Promise<void> {
    event.stopPropagation();
    const open = this.host.cancellingItem;
    if (open === null || open.busy || open.reasonsLoading || !this.#cancellationReady(open)) return;
    this.host.cancellingItem = { ...open, reasonsLoading: true, refusal: "" };
    try {
      const reasons = await open.api.listAdjustmentReasons();
      if (!this.#reasonsAwaited(open) || !this.#cancellationReady(open)) return;
      this.host.cancellingItem = { ...this.host.cancellingItem!, reasons, reasonsLoading: false };
    } catch {
      if (this.#reasonsAwaited(open) && this.cancellationCurrent(open))
        this.host.cancellingItem = {
          ...this.host.cancellingItem!,
          reasonsLoading: false,
          refusal: t("adjust.reasons_error"),
        };
    }
  }

  /** Still waiting for the list `open` asked for: No reason sent meanwhile stops the wait. */
  #reasonsAwaited(open: CancellingItem): boolean {
    const shown = this.host.cancellingItem;
    return shown?.id === open.id && shown.reasonsLoading === true;
  }

  /** A reason the server no longer accepts may have been deleted or changed, so the list is read
   * again; if that read fails, the reasons already shown stay. */
  async #rereadCancelReasons(refused: CancellingItem): Promise<void> {
    this.host.cancellingItem = { ...refused, reasonsLoading: true };
    let reasons = refused.reasons;
    try {
      reasons = await refused.api.listAdjustmentReasons();
    } catch {
      // The refusal already says to choose another reason.
    }
    if (this.itemCancellationShown(refused))
      this.host.cancellingItem = { ...this.host.cancellingItem!, reasons, reasonsLoading: false };
  }

  async #previewItemCancellation(open: CancellingItem, choice: CancelItemChoice): Promise<void> {
    this.host.cancellingItem = { ...open, busy: true, refusal: "", refusalField: null };
    try {
      const preview = await open.api.previewAdjustment(open.billId, {
        expectedEdit: open.counter?.expectedEdit ?? open.bill?.expectedEdits[0] ?? null,
        expectedRevision: choice.consent.billRevision,
        lineId: open.lineId,
        ...(open.lineIds === undefined ? {} : { lineIds: open.lineIds }),
        action: "cancel",
        quantity: choice.quantity,
        reasonId: choice.reasonId!,
        note: choice.note ?? null,
      });
      if (!this.#cancellationReady(open)) return;
      if (preview.needsApproval === null) {
        await this.#sendItemCancellation(open, choice);
        return;
      }
      const limit = limited(TABLE_REQUEST_LIMIT_MS);
      let authorizers: StaffMember[];
      try {
        authorizers = await open.api.listApprovers(preview.needsApproval.permission, {
          signal: limit.signal,
        });
      } finally {
        limit.done();
      }
      if (!this.#cancellationReady(open)) return;
      this.host.cancellingItem = {
        ...open,
        busy: false,
        refusal: "",
        approval: {
          choice: structuredClone(choice),
          authorizers,
          error: null,
        },
      };
    } catch (error) {
      if (this.itemCancellationShown(open))
        await this.#refuseItemCancellation(open, choice, error, "preview");
    }
  }

  async onCancelApprover(
    event: CustomEvent<{ personId: string; pin: string }>,
    offered: CancellingItem,
  ): Promise<void> {
    event.stopPropagation();
    const open = this.host.cancellingItem;
    if (
      open === null ||
      open.id !== offered.id ||
      open.approval !== offered.approval ||
      open.busy ||
      open.approval === undefined ||
      !this.#cancellationReady(open)
    )
      return;
    await this.#sendItemCancellation(
      { ...open, approval: { ...open.approval, error: null } },
      open.approval.choice,
      event.detail,
    );
  }

  itemCancellationShown(open: CancellingItem): boolean {
    return this.cancellationCurrent(open) && this.host.cancellingItem?.id === open.id;
  }

  #cancellationReady(open: CancellingItem): boolean {
    if (!this.itemCancellationShown(open)) return false;
    if (
      open.counter !== undefined
        ? this.host.counterStillAdjustable({
            orderId: open.billId,
            revision: open.counter.revision,
          })
        : open.bill !== null && this.host.billCompositionUnchanged(open.bill)
    )
      return true;
    if (this.host.cancellingItem?.id === open.id)
      this.host.cancellingItem = {
        ...open,
        busy: false,
        approval: undefined,
        refusal: codeMessage("draft.out_of_date"),
      };
    return false;
  }

  async #sendItemCancellation(
    open: CancellingItem,
    choice: CancelItemChoice,
    approver?: { personId: string; pin: string },
  ): Promise<void> {
    if (!this.#cancellationReady(open)) return;
    if (choice.outcome === "refund" && !this.cancellationRefundAvailable(open)) return;
    const command: CancelItemRequest = {
      expectedEdit: open.counter?.expectedEdit ?? open.bill?.expectedEdits[0] ?? null,
      ...(open.lineIds === undefined ? {} : { lineIds: open.lineIds }),
      quantity: choice.quantity,
      outcome: choice.outcome === "refund" ? "keep_charge" : choice.outcome,
      ...(choice.outcome === "refund" ? { refundHandoff: true } : {}),
      ...(choice.outcome === "refund" && choice.withFree !== undefined
        ? { withFree: [...choice.withFree] }
        : {}),
      ...(choice.preparationStarted === undefined
        ? {}
        : { preparationStarted: choice.preparationStarted }),
      ...(open.partyId === null ? {} : { expectedPartyRevision: choice.consent.revision }),
      expectedBillRevision: choice.consent.billRevision,
      expectedContext: structuredClone(choice.consent.context),
      submissionId: crypto.randomUUID(),
      ...(choice.reasonId === undefined ? {} : { reasonId: choice.reasonId }),
      ...(choice.note === undefined ? {} : { note: choice.note }),
      ...(approver === undefined ? {} : { approver }),
    };
    await this.#applyItemCancellation(open, choice, command);
  }

  /** The stop's button: the cancel the box said would close the bill, sent again as it was, saying
   * it may. */
  async onCancelItemConfirm(event: Event): Promise<void> {
    event.stopPropagation();
    const open = this.host.cancellingItem;
    if (
      open === null ||
      open.busy ||
      open.stop === undefined ||
      open.approval !== undefined ||
      !this.#cancellationReady(open)
    )
      return;
    const { command, choice } = open.stop;
    await this.#applyItemCancellation(open, choice, { ...command, closeConfirmed: true });
  }

  async #applyItemCancellation(
    open: CancellingItem,
    choice: CancelItemChoice,
    command: CancelItemRequest,
  ): Promise<void> {
    const approver = command.approver;
    this.host.cancellingItem = { ...open, busy: true, refusal: "", refusalField: null };
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const answer = await this.host.resend(
        (signal) =>
          open.selected
            ? open.api.cancelItems(open.partyId!, command, open.selected.dishes, { signal })
            : open.api.cancelItem(open.partyId ?? { billId: open.billId }, open.lineId, command, {
                signal,
              }),
        limit.signal,
        () =>
          open.counter !== undefined
            ? this.#counterOrderHeld(open)
            : this.cancellationCurrent(open),
      );
      if (!this.itemCancellationShown(open)) {
        if (answer.invoice !== undefined && this.#sameSession(open))
          void this.host.printOwedReceipt(open.billId);
        if (this.#counterOrderHeld(open))
          await this.#refreshCounterOrder(open.billId, open.session, answer.invoice !== undefined);
        return;
      }
      if (open.partyId !== null) this.host.notePartyRevision(open.partyId, answer.revision);
      open.selected?.done();
      this.closeCancelItem();
      if (answer.invoice !== undefined) {
        this.host.setResult(answer.invoice);
        this.host.showTicket(open.billId, true, {
          surface: open.counter === undefined ? "table" : "counter",
          cashChange: null,
        });
      }
      if (open.counter === undefined) await this.host.rereadAmounts(open.billId, open.visit);
      else await this.#refreshCounterOrder(open.billId, open.session, answer.invoice !== undefined);
      if (open.counter !== undefined) void this.host.returnCounterFocus(open);
      if (choice.outcome === "refund" && this.cancellationCurrent(open)) {
        await this.host.updateComplete;
        const fill = cancelRefundFill(open, choice, answer.refundLinks ?? []);
        // Kitchen cancellation is committed before entering the independently retried refund flow.
        this.host.requestLeave(() =>
          this.host.openHistoricalReceipt(
            {
              saleId: open.consent.saleId!,
              workingOrderId: open.billId,
              refundId: null,
            },
            open,
            fill,
          ),
        );
      }
    } catch (error) {
      if (!this.itemCancellationShown(open)) return;
      const bill = command.closeConfirmed === true ? null : closingBill(error);
      if (bill !== null) {
        this.host.cancellingItem = {
          ...open,
          busy: false,
          approval: undefined,
          refusal: "",
          refusalField: null,
          stop: {
            bill,
            command,
            choice,
            ...(open.approval === undefined ? {} : { authorizers: open.approval.authorizers }),
          },
        };
        return;
      }
      await this.#refuseItemCancellation(
        open,
        choice,
        error,
        approver === undefined ? "apply" : "approved",
        limit.signal,
        approver?.personId,
      );
    } finally {
      limit.done();
    }
  }

  /** `closed`: the cancellation issued the order's invoice, so the basket lets it go. */
  async #refreshCounterOrder(billId: string, session: number, closed: boolean): Promise<void> {
    if (!closed) {
      await this.host.reloadCounterOrder(billId, session);
      return;
    }
    this.host.releaseCounterOrder(billId);
    await this.host.refreshHeldAfterSale();
  }

  /** The portions of `open`'s row its bill lists once read again, in line order, and whether
   * Current orders was read or the lines read list one of its portions. The lines read are those of
   * the bill on screen, and a caller drops the answer once that is no longer `open`'s. */
  async #membersAfterChange(open: CancellingItem): Promise<{ ids: string[]; read: boolean }> {
    await this.host.rereadAmounts(open.billId, open.visit);
    const subject = open.lineIds ?? [open.lineId];
    const orders = this.host.currentOrdersUnread ? null : this.host.currentOrders;
    const lines = this.host.tabLines;
    const listed = new Map<string, number>();
    for (const row of [
      ...(orders?.ungrouped ?? []),
      ...(orders?.groups ?? []).flatMap((group) => group.rows),
    ])
      if (row.workingOrderId === open.billId) listed.set(row.lineId, row.lineNo);
    for (const line of lines) if (line.parentLineNo == null) listed.set(line.id, line.lineNo);
    return {
      ids: subject.filter((id) => listed.has(id)).sort((a, b) => listed.get(a)! - listed.get(b)!),
      read: orders !== null || lines.some((line) => subject.includes(line.id)),
    };
  }

  /** The amounts for `ids` on bill `billId`, the open one, only where its lines and its summary were
   * last read at `revision`. */
  #amountsAt(billId: string, ids: readonly string[], revision: number): CancelAmounts | undefined {
    if (this.host.tabRevision !== revision) return undefined;
    const bill = this.host.partyBills.find((one) => one.workingOrderId === billId);
    if (bill?.revision !== revision) return undefined;
    return listedCancelAmounts(this.host.tabLines, ids, bill);
  }

  /** The Counter's Cancel sheet for the sent dish or row `target`. `reopen`, after a refusal once the
   * order is read again: the refusal to say. Reopened
   * on a dish with nothing left to cancel, it stays closed, saying the dish changed. */
  async openCounter(
    target: { lineId: string; lineIds?: string[]; name: string },
    reopen?: { refusal: string },
  ): Promise<void> {
    const billId = this.host.store.id;
    const revision = this.host.store.revision;
    if (!this.host.counterStillAdjustable({ orderId: billId, revision })) return;
    const opening = {
      bill: null,
      partyId: this.host.heldOrders().find((order) => order.id === billId)?.partyId ?? null,
      billId,
      session: this.host.operatorSession,
      visit: this.host.orderVisit,
      api: this.host.api,
      counter: {
        load: this.host.store.loadGeneration,
        revision: revision!,
        expectedEdit: this.host.counterExpectedEdit(billId),
      },
      controller: new AbortController(),
    };
    this.host.cancelItemRead = opening;
    this.host.errorKey = undefined;
    const lineIds = target.lineIds === undefined ? {} : { lineIds: target.lineIds };
    try {
      const consent = await opening.api.getCancellation(
        opening.partyId ?? { billId },
        target.lineId,
        { signal: opening.controller.signal, ...lineIds },
      );
      if (this.host.cancelItemRead !== opening || !this.cancellationCurrent(opening)) return;
      if (consent.billId !== billId) return;
      if (
        reopen !== undefined &&
        !cancelLeft({ lineId: target.lineId, lineIds: target.lineIds, consent })
      ) {
        this.host.errorKey = { code: "tab.cancel_context_changed" };
        return;
      }
      const listing = this.host.counterListing();
      const line = listing?.lines.find((row) => row.id === target.lineId);
      const ids = target.lineIds ?? [target.lineId];
      const order = this.host.counterOrderRead(billId);
      const amounts = counterCancelAmounts(listing, ids, order, consent.billRevision);
      this.host.cancellingItem = {
        ...opening,
        id: ++this.host.cancelItems,
        lineId: target.lineId,
        ...lineIds,
        ...(amounts === undefined ? {} : { amounts }),
        name: target.name,
        wholeLine: !hasWholePortions({
          unitPrecision: line?.unitPrecision ?? 0,
          countsWholePortions: line?.countsWholePortions,
        }),
        unitName: line?.unitName,
        consent,
        refundableTenders: [],
        busy: false,
        refusal: reopen?.refusal ?? "",
      };
    } catch (error) {
      if (this.host.cancelItemRead === opening && this.cancellationCurrent(opening))
        this.host.errorKey = { code: (error as { code?: string })?.code ?? "server.internal" };
    } finally {
      if (this.host.cancelItemRead === opening) this.host.cancelItemRead = undefined;
    }
  }

  /** Of `ids`, the dishes the Counter's basket lists for `billId` and can adjust. */
  counterListed(billId: string, ids: readonly string[]): string[] {
    const listing = this.host.counterListing();
    if (listing?.orderId !== billId) return [];
    return ids.filter((id) => listing.lines.some((line) => line.id === id));
  }

  /** After a refusal, the Counter's order read again and the sheet opened afresh on what is left of
   * the row, its amounts worked out again, saying `refusal`; closed, saying the dish changed, when
   * the order read again lists none of it.
   * "row", a refusal of the row's lines: as on a table, it counts as the dish having changed only
   * when the order, read again, lists fewer of the row's dishes. */
  async #reopenCounter(
    open: CancellingItem,
    refusal: { code: string; said?: string } | "row",
  ): Promise<void> {
    this.host.cancellingItem = { ...open, busy: true, approval: undefined, refusal: "" };
    const read = await this.host.reloadCounterOrder(open.billId, open.session);
    const shown = this.host.cancellingItem;
    if (this.host.cancelItemRead !== undefined || (shown !== null && shown.id !== open.id)) return;
    const subject = open.lineIds ?? [open.lineId];
    const ids = read === "read" ? this.counterListed(open.billId, subject) : [];
    const code =
      refusal !== "row"
        ? refusal.code
        : ids.length < subject.length
          ? "tab.cancel_context_changed"
          : "server.internal";
    if (ids.length > 0)
      await this.openCounter(
        { lineId: ids[0]!, ...(ids.length > 1 ? { lineIds: ids } : {}), name: open.name },
        { refusal: refusal === "row" ? codeMessage(code) : (refusal.said ?? codeMessage(code)) },
      );
    if (this.host.cancellingItem?.id === open.id) this.closeCancelItem();
    if (
      ids.length === 0 &&
      read === "read" &&
      !this.host.hasLeftCounterOrder(open.billId, open.session)
    )
      this.host.errorKey = { code: "tab.cancel_context_changed" };
  }

  async #refuseItemCancellation(
    open: CancellingItem,
    choice: CancelItemChoice,
    error: unknown,
    stage: "preview" | "apply" | "approved",
    signal?: AbortSignal,
    approverId?: string,
  ): Promise<void> {
    if (!this.itemCancellationShown(open)) return;
    const asked =
      open.approval ??
      (open.stop?.authorizers === undefined
        ? undefined
        : { choice: open.stop.choice, authorizers: open.stop.authorizers, error: null });
    const refused = error as { code?: string; field?: unknown; reason?: unknown } | undefined;
    const rowRefused =
      open.lineIds !== undefined &&
      refused?.code === "management.request_invalid" &&
      refused.field === "lineIds";
    // The general path below reads a table's bill again; the Counter's row is read again from its
    // own order.
    if (open.counter !== undefined && rowRefused)
      return void (await this.#reopenCounter(open, "row"));
    const after = rowRefused ? await this.#membersAfterChange(open) : undefined;
    if (!this.itemCancellationShown(open)) return;
    // The box refuses a row's lines alike for a fault in Waitron and for a row another till has
    // changed, so a row's refusal counts as a changed dish only when the bill now lists fewer of
    // them; the box no longer finding the dish always does, and so does a table's bill changed
    // since the sheet read it, as on the Counter.
    const outOfDate = refused?.code === "working_order.out_of_date";
    const code = !rowRefused
      ? refused?.code === "tab.line_not_found" || outOfDate
        ? "tab.cancel_context_changed"
        : (refused?.code ?? "server.internal")
      : after!.read && after!.ids.length < open.lineIds!.length
        ? "tab.cancel_context_changed"
        : "server.internal";
    const reason = refused?.reason;
    const display = refusalForDisplay(code, stage === "approved");
    const said =
      code === "tab.free_item_with_dish"
        ? codeMessage(code, undefined, { reason })
        : codeMessage(outOfDate ? "working_order.out_of_date" : display);
    const checking = this.host.billDiscounts.ask(error, {
      counter: open.counter !== undefined,
      wording: checkWording("cancel"),
      close: () => this.closeCancelItem(),
      reread: () =>
        open.counter === undefined
          ? this.host.rereadAmounts(open.billId, open.visit)
          : this.host.reloadCounterOrder(open.billId, open.session),
    });
    if (checking) return void (await checking);
    if (
      code === "tab.cancel_context_changed" ||
      (code === "tab.free_item_with_dish" && reason === "not_listed")
    ) {
      if (open.selected) {
        this.closeCancelItem();
        this.host.errorKey = cancelRefusal(
          outOfDate ? "working_order.out_of_date" : code,
          open.selected.count,
        );
        await this.host.rereadAmounts(open.billId, open.visit);
        return;
      }
      if (open.counter !== undefined) return void (await this.#reopenCounter(open, { code, said }));
      try {
        const members = after ?? (await this.#membersAfterChange(open));
        if (!this.itemCancellationShown(open)) return;
        const ids =
          open.lineIds === undefined || !members.read
            ? (open.lineIds ?? [open.lineId])
            : members.ids;
        if (ids.length === 0) {
          this.closeCancelItem();
          this.host.errorKey = { code: "tab.cancel_context_changed" };
          return;
        }
        const row = { lineId: ids[0]!, ...(ids.length > 1 ? { lineIds: ids } : {}) };
        const consent = await open.api.getCancellation(
          open.partyId ?? { billId: open.billId },
          row.lineId,
          {
            signal,
            ...(row.lineIds === undefined ? {} : { lineIds: row.lineIds }),
          },
        );
        if (!this.itemCancellationShown(open)) return;
        const refundableTenders = await this.cancellationTenders(open.api, consent, signal);
        if (!this.itemCancellationShown(open)) return;
        this.closeCancelItem();
        if (
          consent.billId !== open.billId ||
          !cancelLeft({ lineId: row.lineId, lineIds: row.lineIds, consent })
        ) {
          this.host.errorKey = { code: "tab.cancel_context_changed" };
          return;
        }
        const amounts =
          open.amounts === undefined
            ? undefined
            : this.#amountsAt(open.billId, ids, consent.billRevision);
        const kept: CancellingItem = { ...open };
        delete kept.lineIds;
        delete kept.amounts;
        delete kept.stop;
        this.host.cancellingItem = {
          ...kept,
          ...row,
          ...(amounts === undefined ? {} : { amounts }),
          id: ++this.host.cancelItems,
          consent,
          refundableTenders,
          approval: undefined,
          busy: false,
          refusal: said,
        };
      } catch (reread) {
        if (this.itemCancellationShown(open)) {
          this.closeCancelItem();
          // After an order changed elsewhere, a read refused because the dish is gone, on another
          // table's bill or on an abandoned bill says the dish itself changed; any other
          // failed read leaves that unknown.
          this.host.errorKey =
            outOfDate && !DISH_GONE.has((reread as { code?: unknown } | undefined)?.code)
              ? { code: "working_order.out_of_date" }
              : typeof reason === "string"
                ? { code, reason }
                : { code };
        }
      }
    } else if (
      stage === "apply" &&
      ((choice.outcome === "refund" && code === "authorization.not_permitted") ||
        (open.selected && code === "adjustment.approval_required"))
    ) {
      this.host.cancellingItem = { ...open, busy: true, refusal: "" };
      const limit = limited(TABLE_REQUEST_LIMIT_MS);
      try {
        const authorizers = open.selected
          ? await open.api.listApprovers("adjustment.approve", { signal: limit.signal })
          : await open.api.listRefundAuthorizers({ signal: limit.signal });
        if (!this.#cancellationReady(open)) return;
        this.host.cancellingItem = {
          ...open,
          busy: false,
          refusal: "",
          approval: { choice: structuredClone(choice), authorizers, error: null },
        };
      } catch {
        if (this.itemCancellationShown(open))
          this.host.cancellingItem = {
            ...open,
            busy: false,
            refusal: codeMessage("server.internal"),
          };
      } finally {
        limit.done();
      }
    } else if (approverId !== undefined && APPROVER_REFUSALS.has(code) && asked !== undefined) {
      const kept: CancellingItem = { ...open };
      delete kept.stop;
      this.host.cancellingItem = {
        ...kept,
        busy: false,
        approval: { ...asked, error: approverRefusal(error, approverId) },
      };
    } else if (stage !== "preview" && isNetworkFailure(error)) {
      this.closeCancelItem();
      if (open.counter !== undefined) {
        const read = await this.host.reloadCounterOrder(open.billId, open.session);
        if (
          read !== "gone" &&
          this.host.isConnected &&
          open.api === this.host.api &&
          !this.host.hasLeftCounterOrder(open.billId, open.session)
        )
          this.host.errorKey = read === "read" ? "adjust.unconfirmed" : "adjust.unconfirmed_unread";
      } else {
        await this.host.rereadAmounts(open.billId, open.visit);
        if (
          this.cancellationCurrent(open) &&
          (this.host.errorKey === undefined || this.host.errorKey === "table.reread_failed")
        )
          this.host.errorKey = "adjust.unconfirmed";
      }
    } else {
      const field = refusalField(code, "cancel", !open.wholeLine);
      const belowPaid = listedDiscountsOf(error);
      const refused: CancellingItem = {
        ...open,
        busy: false,
        approval: undefined,
        refusal: belowPaid === null ? said : "",
        belowPaid,
        refusalField: field === "quantity" || field === "reason" || field === "note" ? field : null,
        reasons:
          code === "adjustment.note_required"
            ? open.reasons?.map((reason) =>
                reason.id === choice.reasonId ? { ...reason, noteRequired: true } : reason,
              )
            : open.reasons,
      };
      if (REASON_REFUSALS.has(code)) await this.#rereadCancelReasons(refused);
      else this.host.cancellingItem = refused;
      if (
        (isBillMoneyRefusal(error) || code === "product.unavailable") &&
        this.cancellationCurrent(open)
      ) {
        if (open.counter !== undefined)
          await this.host.reloadCounterOrder(open.billId, open.session);
        else await this.host.rereadAmounts(open.billId, open.visit);
      }
      if (DRAFT_REFUSALS.has(code)) await this.host.refreshBillDraft();
    }
  }
}
