import { nothing, type TemplateResult } from "lit";
import { MONEY_SCALE, compareDecimal, decimal, toScale } from "@waitron/shared";
import { deepActiveElement, focusOutward, takesFocus } from "@waitron/ui/src/tabbable.js";
import { isBoxUnreachable, isNetworkFailure, type TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import type { PartyBill, TableParty, TableState } from "../api/floor-api.js";
import type { HeldOrderSummary } from "../api/orders-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { CancellationRead } from "../api/line-cancel-types.js";
import type { BillEditExpected } from "../api/order-types.js";
import type {
  AdjustmentAsk,
  AdjustmentCommand,
  AdjustmentReason,
  BillParty,
  TillSaleResult,
} from "../api/payments-api.js";
import type { BillDiscountsController } from "../state/bill-discounts-controller.js";
import { isBillMoneyRefusal } from "../state/bill-payment.js";
import type { Adjusting, BillComposition } from "../state/bill-windows.js";
import type { CounterError } from "../state/counter-error.js";
import { checkWording } from "../state/discount-check-words.js";
import {
  DRAFT_REFUSALS,
  limited,
  TABLE_REQUEST_LIMIT_MS,
  type DraftSync,
} from "../state/draft-sync.js";
import { APPROVER_REFUSALS } from "../state/late-send.js";
import { otherBillRefused } from "../state/table-action-checks.js";
import type { Reread, SettlementDocument } from "../state/till-app-types.js";
import { REASON_REFUSALS } from "../till-app-helpers.js";
import {
  extraKitchenMarks,
  type AdjustmentChoice,
  type AdjustTarget,
} from "../state/adjust-target.js";
import { refusalField } from "../state/adjustment-refusal-field.js";
import type { StoredLines } from "../widgets/basket.js";
import { billName, receivedOf } from "../state/bill-state.js";
import { approvalText, appliesAtOnce, leavesNothingToPay } from "../state/discount-answers.js";
import {
  counterDiscounted,
  counterGiven,
  adjustmentSheetView,
} from "../widgets/discount-sheet-view.js";
import type { DiscountPreviewDetail } from "../widgets/discount-sheet.js";
import { approverRefusal, type ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import { partyTitle } from "../widgets/table-targets.js";
import type { AdjustDetail } from "./till-table-order-screen.js";
import { t } from "../i18n/t.js";
import type { CounterLoad, DishRead } from "./item-cancellation.js";

type KitchenRead = { read: CancellationRead } | { refused: unknown };

/** Whether the saved order has each of the dishes picked, and each has gone to the kitchen. */
export const allSent = (
  { lines }: StoredLines,
  { lineIds, lineId }: Pick<AdjustTarget, "lineIds"> & { lineId: string },
): boolean =>
  (lineIds ?? [lineId]).every((key) =>
    lines.some(
      (row) =>
        row.id === key &&
        row.parentLineNo === null &&
        (row.sentAt !== null || row.firedAt !== null),
    ),
  );

function nothingFocused(): boolean {
  const active = deepActiveElement();
  return active === null || active === document.body || !active.isConnected;
}

interface TillAdjustmentsHost {
  readonly reopenedBillId: string | undefined;
  readonly api: TillApi;
  readonly operatorSession: number;
  readonly orderVisit: number;
  readonly activeTabId: string | undefined;
  readonly counterOrderId: string | undefined;
  readonly counterRevision: number;
  /** The Counter store's `loadGeneration`. */
  readonly counterLoad: number;
  readonly tabRevision: number;
  readonly orderParty: TableParty | null;
  readonly tables: readonly TableState[];
  readonly tabLines: readonly TabLine[];
  readonly counterLines: StoredLines | null;
  readonly billStatus: DraftSync["billStatus"] | undefined;
  readonly cancellingItem: boolean;
  readonly readingCancellation: boolean;
  readonly billDiscounts: BillDiscountsController;
  /** Where the table and Counter screens are drawn. */
  readonly root: ParentNode;
  readonly updateComplete: Promise<unknown>;
  readonly partyBills: readonly Pick<
    PartyBill,
    "workingOrderId" | "total" | "outstanding" | "billNumber" | "billName"
  >[];
  /** The Counter's open orders, as last listed. */
  readonly heldOrders: readonly Pick<
    HeldOrderSummary,
    "id" | "total" | "outstanding" | "partyId"
  >[];
  adjusting: Adjusting | null;
  adjustApprovers: StaffMember[] | undefined;
  adjustApproverError: ApproverRefusal | null;
  set errorKey(value: CounterError | undefined);
  set result(value: TillSaleResult);
  basketStoredLines(): StoredLines | null;
  openCounterCancellation(target: AdjustTarget & { lineId: string }): Promise<void>;
  counterStillAdjustable(open: Pick<Adjusting, "orderId" | "revision">): boolean;
  counterOrderCurrent(open: CounterLoad): boolean;
  billComposition(billIds: string[]): BillComposition | null;
  billCompositionCurrent(bill: BillComposition): boolean;
  billCompositionUnchanged(bill: BillComposition): boolean;
  hasLeftCounterOrder(orderId: string, session: number): boolean;
  hasLeftOrder(orderId: string, visit: number): boolean;
  reloadCounterOrder(orderId: string, visit: number): Promise<Reread>;
  rereadAmounts(orderId: string, visit: number): Promise<void>;
  counterExpectedEdit(orderId: string): BillEditExpected | null;
  resend<T>(
    send: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
    live: () => boolean,
  ): Promise<T>;
  noteBillParty(party: BillParty): void;
  showTicket(orderId: string, issued: boolean, settlement: SettlementDocument): void;
  releaseCounterOrder(orderId: string): void;
  refreshHeldAfterSale(): Promise<void>;
  retakePartyFromFloor(): Promise<boolean>;
  refreshBillDraft(): Promise<void>;
}

export class TillAdjustments {
  /** Each opening gets its own ID so an answer to a closed sheet cannot change the next one. */
  #adjustments = 0;
  #opening: { current: () => boolean } | undefined;
  /** Gives focus back to what opened the sheet, once a dismissal closes it. */
  #refocus = () => {};

  constructor(private readonly host: TillAdjustmentsHost) {}

  render(): TemplateResult | typeof nothing {
    const open = this.host.adjusting;
    return open === null ? nothing : this.#sheet(open);
  }

  #sheet(open: Adjusting): TemplateResult {
    const preview = open.preview;
    const giving = this.host.billDiscounts.givingWords(preview, open.surface === "counter");
    const reason = open.reasons.find((row) => row.id === open.choice?.reasonId);
    return adjustmentSheetView({
      root: this.host.root,
      open,
      received: this.#received(open),
      approvers: this.host.adjustApprovers,
      approverError: this.host.adjustApproverError,
      approvalWords:
        giving ?? (preview?.needsApproval ? approvalText(preview.needsApproval, reason) : ""),
      showing: () => this.host.adjusting?.id === open.id,
      close: () => this.closeAdjust(),
      dismissed: () => this.#refocus(),
      preview: (event) =>
        void this.#onAdjustPreview((event as CustomEvent<DiscountPreviewDetail>).detail),
      confirm: () => void this.#onAdjustConfirm(),
      approverConfirm: (event) => void this.#onAdjustApproverConfirm(event),
      approverCancel: (event) => {
        event.stopPropagation();
        this.#closeApprovers();
      },
    });
  }

  /** What the bill has already taken, as a `oneTap` choice or an extra's Cancel is weighed against
   * it: the larger of what the box last said while the sheet was open and what the table's party
   * bill or the Counter's order in its held list says, since a larger figure only ever stops the
   * sheet more. */
  #received(open: Adjusting): string | undefined {
    const bill =
      open.surface === "counter"
        ? this.host.heldOrders.find((row) => row.id === open.orderId)
        : this.host.partyBills.find((row) => row.workingOrderId === open.orderId);
    const listed = bill && receivedOf(bill);
    if (open.taken === undefined) return listed && toScale(listed, MONEY_SCALE);
    if (listed === undefined || compareDecimal(listed, decimal(open.taken)) <= 0) return open.taken;
    return toScale(listed, MONEY_SCALE);
  }

  /** Whether an opening is waiting on its reads. A Counter opening counts only while the Counter
   * still shows the order it was opened on; a table opening counts until it answers. */
  opening(): boolean {
    return this.#opening?.current() ?? false;
  }

  /** Forgets a Counter opening once the Counter no longer shows its order, so its answer opens and
   * says nothing even after the person comes back. */
  forgetMovedOn(): void {
    if (this.#opening !== undefined && !this.#opening.current()) this.#opening = undefined;
  }

  /** Whether an adjustment is open: every one is drawn as a sheet. */
  sheetOpen(): boolean {
    return this.host.adjusting !== null;
  }

  /** The Counter line whose Cancel sheet is open, which its basket row boxes. */
  cancellingLineId(): string | undefined {
    const open = this.host.adjusting;
    return open?.kind === "cancel" && open.surface === "counter"
      ? (open.target.lineId ?? undefined)
      : undefined;
  }

  /** Once the basket shows the Counter's order as it now is, focus goes to the Discount… of what
   * `open` discounted, or the ⋮ holding it, while it is drawn; otherwise to the enabled Remove of the discount it saved,
   * or a control of its row; otherwise to the first control outward from the page. After an
   * extra's cancel it goes to the extra's Cancel, else its dish's Cancel or Discount…, else the
   * first control outward from the basket. Focus the person has meanwhile put on a control stays
   * there. */
  async #returnCounterFocus(open: Adjusting): Promise<void> {
    await this.host.updateComplete;
    const screen = this.host.root.querySelector("till-counter-screen");
    await screen?.updateComplete;
    const basket = screen?.shadowRoot?.querySelector("till-basket");
    await basket?.updateComplete;
    if (this.host.adjusting !== null || !nothingFocused()) return;
    if (open.kind === "cancel") {
      const { lineId, dishLineId } = open.target;
      const control =
        (lineId === null ? null : basket?.cancelControl(lineId)) ??
        (dishLineId === undefined
          ? null
          : (basket?.cancelControl(dishLineId) ?? basket?.compControl([dishLineId]))) ??
        null;
      if (control === null || !takesFocus(control)) focusOutward(basket ?? this.host.root);
      return;
    }
    const ids = counterDiscounted(open);
    let control = basket?.compControl(ids) ?? null;
    if (control === null && ids.length > 0) {
      control = (await basket?.discountedControl(counterGiven(open), ids)) ?? null;
      if (this.host.adjusting !== null || !nothingFocused()) return;
    }
    if (control === null || !takesFocus(control)) focusOutward(this.host.root);
  }

  onAdjust(event: Event): Promise<void> {
    const detail = (event as CustomEvent<AdjustDetail & DishRead>).detail;
    detail.reading = this.#open(detail);
    return detail.reading;
  }

  async #open(detail: AdjustDetail & DishRead): Promise<void> {
    const { kind, target, counter, replacesDiscountId, sentLineId, refocus } = detail;
    const surface = counter === true ? "counter" : "table";
    const orderId = surface === "counter" ? this.host.counterOrderId : this.host.activeTabId;
    if (
      orderId === undefined ||
      this.host.adjusting !== null ||
      this.opening() ||
      this.host.cancellingItem ||
      this.host.readingCancellation
    )
      return;
    if (
      counter === true &&
      kind === "cancel" &&
      target.lineId !== null &&
      this.host
        .basketStoredLines()
        ?.lines.some((line) => line.id === target.lineId && line.parentLineNo === null)
    ) {
      await this.host.openCounterCancellation({ ...target, lineId: target.lineId });
      return;
    }
    const partyBill = surface === "table" && this.host.orderParty !== null;
    const bill = partyBill ? this.host.billComposition([orderId]) : null;
    if (partyBill && bill === null) return;
    const session = this.host.operatorSession;
    const reopenedLine =
      this.host.reopenedBillId === orderId
        ? this.host.tabLines.find((line) => line.id === target.lineId)
        : undefined;
    const opened = {
      ...(reopenedLine && { reopenedLine }),
      ...(bill === null ? {} : { bill }),
      surface,
      orderId,
      revision: surface === "counter" ? this.host.counterRevision : this.host.tabRevision,
      visit: surface === "counter" ? session : this.host.orderVisit,
    } as const;
    if (surface === "counter" && !this.host.counterStillAdjustable(opened)) return;
    const active = deepActiveElement();
    const opener = active instanceof HTMLElement ? active : null;
    this.host.errorKey = undefined;
    const counterLoad: CounterLoad = {
      api: this.host.api,
      session,
      billId: orderId,
      load: this.host.counterLoad,
    };
    const shown = () =>
      surface === "counter"
        ? this.host.counterOrderCurrent(counterLoad)
        : detail.currentDish?.() !== false;
    const mine = { current: shown };
    this.#opening = mine;
    let ours: boolean;
    const extraOf =
      surface === "counter" && kind === "cancel" && target.lineId !== null
        ? target.dishLineId
        : undefined;
    let reasons: AdjustmentReason[];
    let kitchen: KitchenRead | undefined;
    try {
      [reasons, kitchen] = await Promise.all([
        this.host.api.listAdjustmentReasons(),
        extraOf === undefined ? undefined : this.#readKitchen(orderId, extraOf),
      ]);
    } catch {
      if (
        this.#opening === mine &&
        session === this.host.operatorSession &&
        shown() &&
        (bill === null || this.host.billCompositionCurrent(bill))
      ) {
        if (detail.currentDish) detail.dishError = t("adjust.reasons_error");
        else this.host.errorKey = "adjust.reasons_error";
      }
      return;
    } finally {
      ours = this.#opening === mine;
      if (ours) this.#opening = undefined;
    }
    if (
      !ours ||
      !shown() ||
      session !== this.host.operatorSession ||
      (bill !== null && !this.host.billCompositionUnchanged(bill)) ||
      this.hasLeftAdjusted(opened) ||
      (surface === "counter" && !this.host.counterStillAdjustable(opened))
    )
      return;
    if (kitchen !== undefined && "refused" in kitchen) {
      this.host.errorKey = {
        code: (kitchen.refused as { code?: string } | undefined)?.code ?? "server.internal",
      };
      return;
    }
    if (kitchen !== undefined && kitchen.read.billId !== orderId) {
      this.host.errorKey = { code: "tab.cancel_context_changed" };
      return;
    }
    if (
      kitchen !== undefined &&
      !kitchen.read.context.components.some((row) => row.lineId === target.lineId)
    ) {
      this.host.errorKey = { code: "tab.line_not_found" };
      return;
    }
    const marks =
      kitchen === undefined
        ? {}
        : extraKitchenMarks(kitchen.read.context, target.lineId!, extraOf!);
    this.#refocus =
      refocus ??
      (() => {
        if (opener?.isConnected) opener.focus();
      });
    this.host.adjusting = {
      id: ++this.#adjustments,
      ...opened,
      kind,
      target:
        surface === "table" && target.lineId === null
          ? this.#namedBill(target, orderId)
          : { ...target, ...marks },
      reasons,
      choice: null,
      preview: null,
      refusal: null,
      busy: false,
      ...(replacesDiscountId === undefined ? {} : { replacesDiscountId }),
      ...(sentLineId === undefined || surface !== "table" ? {} : { sentLineId }),
    };
  }

  /** The box's cancellation read of the Counter dish `dishLineId`, or its refusal. */
  async #readKitchen(orderId: string, dishLineId: string): Promise<KitchenRead> {
    const partyId = this.host.heldOrders.find((order) => order.id === orderId)?.partyId ?? null;
    try {
      return {
        read: await this.host.api.getCancellation(partyId ?? { billId: orderId }, dishLineId),
      };
    } catch (refused) {
      return { refused };
    }
  }

  /** The table's bill, named as the payment window names it, whichever way the sheet was opened. */
  #namedBill(target: AdjustTarget, orderId: string): AdjustTarget {
    const bill = this.host.partyBills.find((row) => row.workingOrderId === orderId);
    const party = this.host.orderParty;
    return bill === undefined || party === null
      ? target
      : { ...target, name: billName(partyTitle(party, this.host.tables), bill) };
  }

  hasLeftAdjusted(open: Pick<Adjusting, "surface" | "orderId" | "visit">): boolean {
    return open.surface === "counter"
      ? this.host.hasLeftCounterOrder(open.orderId, open.visit)
      : this.host.hasLeftOrder(open.orderId, open.visit);
  }

  /** The order the sheet adjusts, read again after an answer: the table's bill with its party and
   * what it owes, or the counter's stored order into the basket. Not `read` when the counter's was
   * not loaded again with its lines; why has been said, unless the basket had moved on. */
  async #rereadAdjusted(open: Adjusting): Promise<Reread> {
    if (open.surface === "counter") return this.host.reloadCounterOrder(open.orderId, open.visit);
    await this.host.rereadAmounts(open.orderId, open.visit);
    return "read";
  }

  #adjustedLines(open: Adjusting): readonly TabLine[] {
    return open.surface === "table" ? this.host.tabLines : (this.host.counterLines?.lines ?? []);
  }

  #adjustAsk(open: Adjusting, choice: AdjustmentChoice): AdjustmentAsk {
    return {
      expectedEdit: open.bill?.expectedEdits[0] ?? this.host.counterExpectedEdit(open.orderId),
      expectedRevision: open.revision,
      lineId: open.target.lineId,
      ...choice,
      ...(open.replacesDiscountId === undefined
        ? {}
        : { replacesDiscountId: open.replacesDiscountId }),
    };
  }

  #adjustingNow(id: number): Adjusting | null {
    const open = this.host.adjusting;
    if (open?.id !== id) return null;
    if (open.bill !== undefined && !this.host.billCompositionCurrent(open.bill)) {
      this.closeAdjust();
      return null;
    }
    return open;
  }

  #adjustmentReady(open: Adjusting): boolean {
    if (this.#adjustingNow(open.id) === null) return false;
    if (open.kind === "comp" && open.surface === "table" && this.host.billStatus !== "open") {
      const paid = this.host.billStatus === "settled";
      this.closeAdjust();
      this.host.errorKey = { code: paid ? "bill.paid" : "working_order.not_open" };
      return false;
    }
    if (open.bill === undefined || this.host.billCompositionUnchanged(open.bill)) return true;
    this.#closeApprovers();
    this.host.adjusting = {
      ...open,
      busy: false,
      retryPreview: undefined,
      refusal: "draft.out_of_date",
      refusalBill: undefined,
      preview: null,
    };
    return false;
  }

  async #onAdjustPreview(detail: DiscountPreviewDetail, retry = false): Promise<void> {
    const { oneTap, ...choice } = detail;
    const open = this.host.adjusting;
    if (
      open === null ||
      open.busy ||
      this.host.adjustApprovers !== undefined ||
      !this.#adjustmentReady(open)
    )
      return;
    this.host.adjusting = {
      ...open,
      choice,
      refusal: null,
      busy: true,
      stop: false,
    };
    const cancel = open.kind === "cancel" && oneTap === true;
    try {
      // A cancel always needs the box's figure for what the bill has taken, so it is read alongside
      // the preview.
      const [preview, read] = await Promise.all([
        (open.bill?.api ?? this.host.api).previewAdjustment(
          open.orderId,
          this.#adjustAsk(open, choice),
        ),
        cancel ? this.#takenNow(open) : undefined,
      ]);
      let now = this.#adjustingNow(open.id);
      if (now === null) return;
      let taken = read;
      let atOnce: boolean;
      if (retry) atOnce = false;
      else if (cancel) {
        atOnce =
          taken !== undefined && !leavesNothingToPay(preview, this.#received({ ...now, taken }));
      } else {
        // Unlike Free, a typed amount does not stop for want of a listed figure: the box is asked
        // below before either applies at once.
        const listed =
          this.#received(now) ?? (choice.action === "discount_amount" ? "0" : undefined);
        atOnce = oneTap === true && appliesAtOnce(choice, preview, listed);
        if (atOnce) {
          taken = await this.#takenNow(now);
          now = this.#adjustingNow(open.id);
          if (now === null) return;
          atOnce = taken !== undefined && appliesAtOnce(choice, preview, taken);
        }
      }
      this.host.adjusting = {
        ...now,
        retryPreview: undefined,
        preview,
        busy: false,
        stop: cancel && !atOnce,
        ...(taken === undefined ? {} : { taken }),
      };
      if (atOnce) await this.#onAdjustConfirm();
    } catch (error) {
      const now = this.#adjustingNow(open.id);
      if (now === null) return;
      if (isBoxUnreachable(error) || isNetworkFailure(error)) {
        this.host.adjusting = {
          ...now,
          busy: false,
          retryPreview: () => this.#onAdjustPreview(detail, true),
        };
      } else {
        this.host.adjusting = { ...now, retryPreview: undefined };
        await this.#onAdjustRefused(error, "preview");
      }
    }
  }

  /** What the bill has taken, read from the box: the listed figure can miss a payment. Undefined
   * when it cannot be read. */
  async #takenNow(open: Adjusting): Promise<string | undefined> {
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const balance = await (open.bill?.api ?? this.host.api).getBillBalance(open.orderId, {
        signal: limit.signal,
      });
      return toScale(receivedOf(balance), MONEY_SCALE);
    } catch {
      return undefined;
    } finally {
      limit.done();
    }
  }

  async #onAdjustConfirm(): Promise<void> {
    const open = this.host.adjusting;
    if (
      open === null ||
      open.busy ||
      this.host.adjustApprovers !== undefined ||
      !this.#adjustmentReady(open)
    )
      return;
    const approval = open.preview!.needsApproval;
    if (approval === null) {
      await this.#applyAdjustment(open);
      return;
    }
    this.host.adjusting = { ...open, refusal: null, busy: true };
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const api = open.bill?.api ?? this.host.api;
      const approvers = await api.listApprovers(approval.permission, { signal: limit.signal });
      const now = this.#adjustingNow(open.id);
      if (now === null) return;
      this.host.adjusting = { ...now, busy: false, retryPreview: undefined };
      this.host.adjustApproverError = null;
      this.host.adjustApprovers = approvers;
    } catch (error) {
      if (this.#adjustingNow(open.id) === null) return;
      if (isBoxUnreachable(error) || isNetworkFailure(error))
        this.host.adjusting = {
          ...open,
          busy: false,
          refusal: null,
          retryPreview: () => this.#onAdjustConfirm(),
        };
      else {
        this.host.adjusting = { ...open, retryPreview: undefined };
        await this.#onAdjustRefused(error, "approvers");
      }
    } finally {
      limit.done();
    }
  }

  async #onAdjustApproverConfirm(event: Event): Promise<void> {
    event.stopPropagation();
    const { personId, pin } = (event as CustomEvent<{ personId: string; pin: string }>).detail;
    const open = this.host.adjusting;
    if (open === null || open.busy || !this.#adjustmentReady(open)) return;
    this.host.adjustApproverError = null;
    await this.#applyAdjustment(open, { personId, pin });
  }

  // Retries retain the original command, including its bill observation and submission ID.
  async #applyAdjustment(
    open: Adjusting,
    approver?: { personId: string; pin: string },
  ): Promise<void> {
    if (!this.#adjustmentReady(open)) return;
    if (open.surface === "counter" && !this.host.counterStillAdjustable(open)) {
      this.closeAdjust();
      this.host.errorKey = "adjust.basket_changed";
      return;
    }
    const command: AdjustmentCommand = {
      ...this.#adjustAsk(open, open.choice!),
      submissionId: crypto.randomUUID(),
      ...(approver === undefined ? {} : { approver }),
    };
    this.host.adjusting = { ...open, refusal: null, busy: true };
    const session = this.host.operatorSession;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    const api = open.bill?.api ?? this.host.api;
    const live = () =>
      session === this.host.operatorSession &&
      (open.bill === undefined || this.host.billCompositionCurrent(open.bill));
    try {
      const answer = await this.host.resend(
        (signal) => api.applyAdjustment(open.orderId, command, { signal }),
        limit.signal,
        live,
      );
      if (!live()) return;
      this.host.noteBillParty(answer.party);
      if (open.replacesDiscountId !== undefined)
        this.host.billDiscounts.replaced(open.replacesDiscountId);
      if (this.#adjustingNow(open.id) !== null) this.closeAdjust();
      if (this.hasLeftAdjusted(open)) return;
      if (answer.invoice !== undefined) {
        this.host.result = answer.invoice;
        this.host.showTicket(open.orderId, true, { surface: open.surface, cashChange: null });
        if (open.surface === "counter") {
          this.host.releaseCounterOrder(open.orderId);
          return await this.host.refreshHeldAfterSale();
        }
      }
      await this.#rereadAdjusted(open);
      if (open.surface === "counter" && !this.hasLeftAdjusted(open))
        void this.#returnCounterFocus(open);
    } catch (error) {
      if (!live()) return;
      if (this.#adjustingNow(open.id) === null) {
        if (
          open.surface === "table" &&
          isNetworkFailure(error) &&
          session === this.host.operatorSession
        )
          await this.host.retakePartyFromFloor();
        return;
      }
      await this.#onAdjustRefused(
        error,
        approver === undefined ? "apply" : "approved",
        approver?.personId,
      );
    } finally {
      limit.done();
      if (open.bill !== undefined && live()) await this.host.refreshBillDraft();
    }
  }

  async #onAdjustRefused(
    error: unknown,
    stage: "preview" | "approvers" | "apply" | "approved",
    approverId?: string,
  ): Promise<void> {
    const open = this.host.adjusting!;
    const code = (error as { code?: string } | undefined)?.code;
    if (approverId !== undefined && code !== undefined && APPROVER_REFUSALS.has(code)) {
      this.host.adjustApproverError = approverRefusal(error, approverId);
      this.host.adjusting = { ...open, busy: false };
      return;
    }
    this.#closeApprovers();
    if (code === "working_order.out_of_date") {
      await this.#onAdjustOutOfDate(open);
      return;
    }
    if ((stage === "apply" || stage === "approved") && isNetworkFailure(error)) {
      this.closeAdjust();
      const read = await this.#rereadAdjusted(open);
      if (!this.hasLeftAdjusted(open) && read !== "gone")
        this.host.errorKey = read === "read" ? "adjust.unconfirmed" : "adjust.unconfirmed_unread";
      return;
    }
    const checking = this.host.billDiscounts.ask(error, {
      counter: open.surface === "counter",
      wording: checkWording(open.kind === "cancel" ? "cancel" : "give"),
      close: () => this.closeAdjust(),
      reread: () => this.#rereadAdjusted(open),
    });
    if (checking) return void (await checking);
    const refusal = code ?? "server.internal";
    const kind = open.kind === "comp" && open.choice?.action !== "comp" ? "discount" : open.kind;
    const onField = refusalField(refusal, kind, open.target.unitTotal !== null) !== null;
    let reasons = open.reasons;
    if (REASON_REFUSALS.has(refusal)) {
      try {
        reasons = await this.host.api.listAdjustmentReasons();
      } catch {
        // The reasons already shown stay; the refusal says to choose another.
      }
    }
    const now = this.#adjustingNow(open.id);
    if (now === null) return;
    this.host.adjusting = {
      ...now,
      reasons,
      refusal,
      refusalBill: otherBillRefused(error, open.orderId, this.host.partyBills),
      busy: false,
      preview: onField ? null : now.preview,
    };
    if (
      (isBillMoneyRefusal(error) || refusal === "product.unavailable") &&
      !this.hasLeftAdjusted(open)
    )
      await this.#rereadAdjusted(open);
    if (open.bill !== undefined && DRAFT_REFUSALS.has(refusal)) await this.host.refreshBillDraft();
  }

  /**
   * The bill changed on another device since the sheet opened. It closes, the bill is read again,
   * and the message says what changed; nothing is sent again, so the person acts again on what
   * they now see.
   */
  async #onAdjustOutOfDate(open: Adjusting): Promise<void> {
    const lineId = open.target.lineId;
    const before =
      open.reopenedLine ?? this.#adjustedLines(open).find((line) => line.id === lineId);
    this.closeAdjust();
    const read = await this.#rereadAdjusted(open);
    if (this.hasLeftAdjusted(open) || read !== "read") return;
    const after = this.#adjustedLines(open).find((line) => line.id === lineId);
    const changed =
      before !== undefined &&
      after !== undefined &&
      (before.quantity !== after.quantity ||
        before.unitPriceGross !== after.unitPriceGross ||
        before.listUnitPriceGross !== after.listUnitPriceGross);
    const change =
      lineId === null
        ? "changed_bill"
        : after === undefined
          ? "changed_line_gone"
          : changed
            ? "changed_line"
            : "changed_bill";
    const screen = this.host.reopenedBillId === open.orderId ? "reopened" : "adjust";
    this.host.errorKey = { billChanged: { key: `${screen}.${change}`, line: open.target.name } };
  }

  #closeApprovers(): void {
    this.host.adjustApprovers = undefined;
    this.host.adjustApproverError = null;
  }

  closeAdjust(): void {
    this.host.adjusting = null;
    this.#closeApprovers();
  }
}
