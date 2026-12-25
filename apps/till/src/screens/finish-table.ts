import { dishRefund, finishWaitsOn, menuPricing, refundBudget } from "./finish-table-pricing.js";
import { finishRightLacking } from "./finish-right-lacking.js";
import { failedTillRead } from "../state/first-read.js";
import { paidTableFoot } from "./table-order-foot-options.js";
import { html, nothing, type TemplateResult } from "lit";
import { leavingSheet } from "../widgets/leaving-sheet.js";
import { MONEY_SCALE, compareDecimal, decimal, subtractDecimal, toScale } from "@waitron/shared";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { FinishTableAnswer, UnservedDish } from "../api/finish-table-types.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { CancellationRead } from "../api/line-cancel-types.js";
import type { BillBalance, KeepAsTipAsk } from "../api/payments-api.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import type { BuiltInScreen } from "../built-in-screens.js";
import { finishFreeItems } from "../finish-free-items.js";
import { codeMessage, refusalForDisplay, freeItemAtFinishMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import { billNumberLabel, owing, overpaidOf, shownBills } from "../state/bill-state.js";
import { isPaymentsReceived, isTakePaymentRefusal } from "../state/bill-payment.js";
import type {
  BillComposition,
  FinishRefunds,
  FinishingTable,
  FinishRight,
  Sent,
} from "../state/bill-windows.js";
import type { CounterError } from "../state/counter-error.js";
import { DRAFT_REFUSALS, limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { APPROVER_REFUSALS } from "../state/late-send.js";
import { isPartyOutOfDate } from "../state/refusal-errors.js";
import type { TenderRefundSession } from "../state/tender-refund.js";
import type { RefreshList } from "../state/till-app-types.js";
import type { PayingOrder } from "../state/table-pay-quote.js";
import { sameFinishContext, type ReadBills } from "../till-app-helpers.js";
import { refusalField } from "../state/adjustment-refusal-field.js";
import type { FinishTableChoice } from "../widgets/finish-table-dialog.js";
import { afterApproverRefused } from "../widgets/supervisor-override-dialog.js";
import { refundedText, refundOutcomeLine, type RefundNotice } from "../widgets/payment-taken.js";
import { trackDialog } from "../widgets/track-dialog.js";
import type { ItemCancellation } from "./item-cancellation.js";
import { finishOverpaidBlocks, finishOverpaidSheet } from "../widgets/finish-overpaid-sheet.js";
import {
  type Undelivered,
  closePaidBills,
  finishOpensOn,
  paidBillRows,
  paidOpenBills,
  readBalances,
  sayUndelivered,
} from "./finish-paid-bills.js";
import type { TillApp } from "../till-app.js";

export interface FinishTableHost {
  readonly viewOptions: TillApp["viewOptions"];
  readonly api: TillApi;
  readonly operatorSession: number;
  orderVisit(): number;
  readonly isConnected: boolean;
  readonly activeTabId: string | undefined;
  activeTabKey(): BuiltInScreen | undefined;
  readonly orderParty: TableParty | null;
  readonly partyBills: readonly PartyBill[];
  settlementOnTable(): boolean;
  readonly tenderRefundSession: TenderRefundSession | undefined;
  readonly itemCancellation: Pick<
    ItemCancellation,
    "cancellationTenders" | "cancellationPaymentAvailable"
  >;
  readonly renderRoot: HTMLElement | DocumentFragment;
  finishingTable: FinishingTable | null;
  finishRefunds: FinishRefunds | null;
  set finishRefused(value: boolean);
  set errorKey(value: CounterError | undefined);
  readError(): CounterError | undefined;
  takesPayment(): boolean;
  tableTitle(): string;
  orderShowing(): boolean;
  update(): void;
  requestLeave(proceed: () => void | Promise<void>): void;
  switchBill(billId: string): Promise<void>;
  refund(excess: string, finish?: true): Promise<true | void>;
  keepTip(ask: KeepAsTipAsk): Promise<boolean>;
  rereadParty(): Promise<boolean>;
  finishCurrent(composition: BillComposition): boolean;
  billComposition(billIds: string[]): BillComposition | null;
  billCompositionUnchanged(composition: BillComposition): boolean;
  hasLeftParty(partyId: string, sent: Sent): boolean;
  onTableRefusal(error: unknown, live: () => boolean): Promise<void>;
  refreshBillDraft(): Promise<void>;
  onTableClosed(partyId: string, visit: number, sent: Sent): Promise<void>;
  rereadAmounts(orderId: string, visit: number): Promise<void>;
  loadPartyBills(): Promise<ReadBills>;
  paymentBillLabel(billId: string): string | undefined;
  refundMethodAllowed(row: RefundableTender): boolean;
  resend<T>(
    send: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
    live: () => boolean,
  ): Promise<T>;
  refreshAfterWrite(list: RefreshList, key: StringKey): Promise<void>;
  /** Opens today's refund window on a bill not on screen; true once it is open. */
  openFoundRefund(excess: string, order: PayingOrder, current: () => boolean): Promise<true | void>;
  billRefundOpen(): boolean;
}

interface OverpaidFinish {
  context: Pick<BillComposition, "api" | "partyId" | "session" | "visit">;
  balances: Map<string, BillBalance | undefined>;
  activity?: "reading" | "settling" | "closing";
  refunding: boolean;
  /** Finish waits only for these bills, so settling the last one finishes the table. */
  thenFinish?: true;
  /** What the refund just made says, until the next one is asked for. */
  refunded?: string;
  error: string | TemplateResult;
  retry: boolean;
}

function overpaidFinish(context: OverpaidFinish["context"]): OverpaidFinish {
  return { context, balances: new Map(), refunding: false, error: "", retry: false };
}

export class FinishTable {
  #overpaid?: OverpaidFinish;
  readonly #undelivered: Undelivered[] = [];
  /** A bill whose close got no answer, until it is read as closed or closed again. */
  #unanswered?: string | undefined;
  #finishOpening?: { composition: BillComposition; controller: AbortController; reading?: boolean };

  constructor(private readonly host: FinishTableHost) {}

  sync(): void {
    if (this.#overpaid !== undefined && !this.#overpaidCurrent(this.#overpaid))
      this.#overpaid = undefined;
    if (this.host.finishRefunds !== null && !this.#finishRefundsCurrent(this.host.finishRefunds))
      this.closeFinishRefunds();
    if (
      (this.host.finishingTable !== null &&
        !this.host.finishCurrent(this.host.finishingTable.composition)) ||
      (this.#finishOpening !== undefined &&
        (this.#finishOpening.reading
          ? !this.host.finishCurrent(this.#finishOpening.composition)
          : this.host.api !== this.#finishOpening.composition.api ||
            this.host.operatorSession !== this.#finishOpening.composition.session))
    )
      this.closeFinishTable();
    const { partyBills, viewOptions } = this.host;
    const unanswered = partyBills.find((bill) => bill.workingOrderId === this.#unanswered);
    if (unanswered?.status === "settled") {
      this.#unanswered = undefined;
      void viewOptions.documentDelivery().printOwedReceipt(unanswered.workingOrderId);
    }
    if (
      this.#undelivered.length > 0 &&
      this.#overpaid === undefined &&
      this.#finishOpening === undefined &&
      this.host.finishingTable === null
    )
      sayUndelivered(this.host, this.#undelivered.splice(0));
  }

  async #changedTable(asked: BillComposition, error: unknown) {
    if (this.host.finishingTable?.composition !== asked || !this.host.finishCurrent(asked)) return;
    // Said once the refusal is, which would replace it.
    const undelivered = this.#undelivered.splice(0);
    this.closeFinishTable();
    await this.host.onTableRefusal(
      error,
      () => this.host.api === asked.api && this.host.operatorSession === asked.session,
    );
    this.#undelivered.push(...undelivered);
    this.host.update();
    if (this.host.finishCurrent(asked)) await this.host.refreshBillDraft();
  }

  closeFinishTable(): void {
    this.#finishOpening?.controller.abort();
    this.#finishOpening = undefined;
    this.host.finishingTable = null;
  }

  async keepFromBill(ask: KeepAsTipAsk): Promise<void> {
    const asked = this.host.billComposition([]);
    if (!(await this.host.keepTip(ask))) return;
    const screen = this.host.renderRoot.querySelector("till-table-order-screen");
    if (
      screen &&
      asked &&
      this.host.finishCurrent(asked) &&
      this.host.orderShowing() &&
      this.host.readError() === undefined &&
      this.host.partyBills.some(
        (bill) => bill.workingOrderId === asked.billId && bill.status === "settled",
      ) &&
      paidTableFoot(screen, screen.draftStore ?? null)
    )
      await this.onFinishTable();
  }

  async onFinishTable(): Promise<void> {
    const party = this.host.orderParty;
    if (
      party === null ||
      this.#overpaid !== undefined ||
      this.#finishOpening !== undefined ||
      this.host.finishingTable !== null
    )
      return;
    const asked = this.host.billComposition(
      this.host.partyBills.map((bill) => bill.workingOrderId),
    );
    if (asked === null || !this.host.billCompositionUnchanged(asked)) return;
    const opening = { composition: asked, controller: new AbortController() };
    this.#finishOpening = opening;
    const live = () => this.host.api === asked.api && this.host.operatorSession === asked.session;
    this.host.errorKey = undefined;
    this.host.finishRefused = false;
    try {
      await asked.api.finishTable(party.id, party.revision, asked.expectedEdits);
    } catch (error) {
      if (!live() || this.host.hasLeftParty(party.id, asked.sent)) return;
      const code = (error as { code?: string } | undefined)?.code;
      if (code === "party.unserved_dishes") {
        await this.#readFinishDishes(opening, party.revision, error as { dishes: UnservedDish[] });
        return;
      }
      if (code === "party.bill_outstanding") {
        await this.#openOverpaid(asked);
        return;
      }
      if (isPaymentsReceived(error)) {
        this.host.errorKey = "table.finish_bill_holds_money";
        await this.#readAfterFinishRefused(asked.visit);
        return;
      }
      if (code === "draft.out_of_date" || code === "draft.taken_over")
        this.host.errorKey = { code };
      else await this.host.onTableRefusal(error, live);
      if (live() && !this.host.hasLeftParty(party.id, asked.sent))
        await this.host.refreshBillDraft();
      return;
    } finally {
      if (this.#finishOpening === opening) this.#finishOpening = undefined;
      this.host.update();
    }
    if (live()) await this.host.onTableClosed(party.id, asked.visit, asked.sent);
  }

  #overpaidCurrent(open: OverpaidFinish): boolean {
    const { api, partyId, session, visit } = open.context;
    return (
      this.host.isConnected &&
      this.host.orderShowing() &&
      this.host.api === api &&
      this.host.orderParty?.id === partyId &&
      this.host.operatorSession === session &&
      this.host.orderVisit() === visit
    );
  }

  async #openOverpaid(asked: BillComposition, rereadFloor = false): Promise<void> {
    const open = overpaidFinish(asked);
    const read = await this.host.loadPartyBills();
    if (!this.#overpaidCurrent(open)) return;
    const { opens, balances } = await finishOpensOn(
      this.host.viewOptions,
      read.bills ?? [],
      this.host.activeTabId,
    );
    if (!this.#overpaidCurrent(open)) return;
    open.balances = balances;
    if (!opens) {
      this.host.finishRefused = true;
      if (rereadFloor || this.host.settlementOnTable())
        await this.#readAfterFinishRefused(asked.visit, true);
      return;
    }
    this.#overpaid = open;
    await this.#refreshOverpaid(open, read);
  }

  async #refreshOverpaid(open: OverpaidFinish, initial?: ReadBills): Promise<void> {
    open.activity = "reading";
    this.host.update();
    const floorRead = initial !== undefined || (await this.host.rereadParty());
    if (this.#overpaid !== open || !this.#overpaidCurrent(open)) return;
    const read = initial ?? (await this.host.loadPartyBills());
    if (this.#overpaid !== open || !this.#overpaidCurrent(open)) return;
    const bills = (read.bills ?? []).filter(
      (bill) =>
        overpaidOf(bill) !== null || (open.balances.has(bill.workingOrderId) && owing(bill)),
    );
    if (initial === undefined || bills.some((bill) => !open.balances.has(bill.workingOrderId)))
      open.balances = await readBalances(open.context.api, bills);
    if (this.#overpaid !== open || !this.#overpaidCurrent(open)) return;
    open.retry =
      !floorRead || read.bills === null || [...open.balances.values()].includes(undefined);
    if (open.retry) open.error ||= t("bill_pay.balance_unavailable");
    open.activity = undefined;
    this.host.update();
    // The line takes its room from the bills above it, which on a low screen hides Try again.
    if (open.error !== "")
      requestAnimationFrame(() =>
        this.host.renderRoot
          .querySelector("[data-finish-retry]")
          ?.scrollIntoView({ block: "nearest" }),
      );
  }

  async refundClosed(billId: string, made?: RefundNotice | null): Promise<boolean> {
    const open = this.#overpaid;
    if (!open?.refunding || !open.balances.has(billId) || !this.#overpaidCurrent(open))
      return false;
    open.refunding = false;
    // The sheet says itself that a refund waits for its card.
    open.refunded = made?.state === "completed" ? refundedText(made) : undefined;
    await this.#refreshOverpaid(open);
    return this.#finishOnceSettled(open);
  }

  async #finishOnceSettled(open: OverpaidFinish): Promise<boolean> {
    if (!open.thenFinish || this.#overpaid !== open || !this.#overpaidCurrent(open)) return false;
    if (open.retry || open.error !== "" || shownBills(this.host.partyBills).some(finishWaitsOn))
      return false;
    if ([...open.balances.values()].some((left) => overpaidOf(left ?? null) !== null)) return false;
    this.#overpaid = undefined;
    this.host.update();
    // A bill still open with nothing over waits for the box to file its correction.
    if (open.balances.size === 0) await this.onFinishTable();
    return this.host.orderParty === null;
  }

  /** Finish took the dishes off and left the table open for the money to go back. Refund opens by
   * itself only at an amount the box `answered`. */
  async #refundThenFinish(
    asked: BillComposition,
    answered: FinishTableAnswer["refunds"],
  ): Promise<void> {
    const open = { ...overpaidFinish(asked), refunding: true, thenFinish: true as const };
    this.#overpaid = open;
    await this.#readAfterFinishRefused(asked.visit, true);
    if (this.#overpaid !== open || !this.#overpaidCurrent(open)) return;
    await this.#refreshOverpaid(open);
    if (this.#overpaid !== open) return;
    const [only, ...others] = open.balances;
    const excess = overpaidOf(only?.[1] ?? null);
    const told = answered?.find(({ billId }) => billId === only?.[0])?.overpaid;
    if (excess !== null && excess === told && others.length === 0 && !open.retry)
      return this.#settleOverpaid(open, only![0], excess, "refund");
    open.refunding = false;
    this.host.update();
  }

  async #settleOverpaid(
    open: OverpaidFinish,
    id: string,
    excess: string,
    action: "keep" | "refund",
  ): Promise<void> {
    if (
      this.#overpaid !== open ||
      !this.#overpaidCurrent(open) ||
      open.activity !== undefined ||
      open.retry ||
      overpaidOf(open.balances.get(id) ?? null) !== excess
    )
      return;
    open.error = "";
    open.refunded = undefined;
    this.host.errorKey = undefined;
    open.activity = "settling";
    this.host.update();
    if (this.host.activeTabId !== id) await this.host.switchBill(id);
    if (this.#overpaid !== open || !this.#overpaidCurrent(open)) return;
    if (this.host.activeTabId === id) {
      if (action === "refund") {
        open.refunding = true;
        const opened = await this.host.refund(excess, true);
        if (opened && open.refunding) {
          open.activity = undefined;
          this.host.update();
          return;
        }
        open.refunding = false;
      } else await this.host.keepTip({ overpaid: excess });
    }
    if (this.#overpaid !== open || !this.#overpaidCurrent(open)) return;
    open.error = this.#takeError();
    await this.#refreshOverpaid(open);
    await this.#finishOnceSettled(open);
  }

  #takeError(fallback?: string): string {
    const error = this.host.readError();
    const words =
      typeof error === "string"
        ? t(error)
        : error !== undefined && "code" in error
          ? codeMessage(error.code)
          : fallback === undefined
            ? ""
            : codeMessage(fallback);
    if (words !== "") this.host.errorKey = undefined;
    return words;
  }

  #renderOverpaid(): TemplateResult | typeof nothing {
    const open = this.#overpaid;
    if (open === undefined || open.refunding) return nothing;
    const ask = (id: string, excess: string, action: "keep" | "refund") => () => {
      const settle = () => this.#settleOverpaid(open, id, excess, action);
      if (id === this.host.activeTabId) void settle();
      else this.host.requestLeave(settle);
    };
    const bills = shownBills(this.host.partyBills);
    const { blocks, pending } = finishOverpaidBlocks(bills, open.balances, {
      takesPayment: this.host.takesPayment(),
      disabled: open.activity !== undefined || open.retry,
      ask,
    });
    const closing = paidOpenBills(this.host.viewOptions, bills, open.balances);
    const finishing = open.activity === "closing";
    const canFinish =
      open.activity === undefined &&
      !open.retry &&
      !pending &&
      blocks.length === 0 &&
      !bills.some(finishWaitsOn);
    const busy = open.activity === "settling" || finishing;
    const close = () => {
      if (busy) return;
      this.#overpaid = undefined;
      this.host.update();
    };
    return finishOverpaidSheet({
      table: this.host.tableTitle(),
      refunded: open.refunded,
      closing: paidBillRows(this.host.viewOptions, closing),
      paid: bills
        .filter(
          (bill) =>
            bill.status === "settled" &&
            !bill.leftUnpaid &&
            bill.deferred !== true &&
            overpaidOf(bill) === null &&
            !finishWaitsOn(bill),
        )
        .map((bill) => ({
          label: billNumberLabel(bill),
          total: bill.total,
          kept: bill.keptTip,
        })),
      blocks,
      busy,
      reading: open.activity === "reading",
      canFinish: canFinish || finishing,
      finishing,
      retry:
        open.retry || pending
          ? () => {
              if (open.activity !== undefined) return;
              open.error = "";
              void this.#refreshOverpaid(open);
            }
          : undefined,
      error:
        open.error ||
        (blocks.length === 0 && bills.some(finishWaitsOn)
          ? codeMessage("party.bill_outstanding")
          : ""),
      close,
      finish: () => {
        if (!canFinish || this.#overpaid !== open || open.activity !== undefined) return;
        void this.#closePaid(open, closing);
      },
    });
  }

  async #closePaid(open: OverpaidFinish, bills: readonly PartyBill[]): Promise<void> {
    const { visit } = open.context;
    if (bills.length > 0) {
      open.activity = "closing";
      open.error = "";
      this.#unanswered = undefined;
      this.host.update();
      const { refusal, unanswered } = await closePaidBills(
        this.host.viewOptions,
        bills,
        () => this.#overpaid === open && this.#overpaidCurrent(open),
        this.#undelivered,
      );
      this.#unanswered = unanswered;
      this.host.update();
      if (this.#overpaid !== open || !this.#overpaidCurrent(open)) return;
      if (refusal !== undefined) {
        open.error = refusal;
        if (unanswered === undefined) await this.host.refreshBillDraft();
        return this.#refreshOverpaid(open);
      }
      await this.host.rereadAmounts(this.host.activeTabId!, visit);
      if (this.#overpaid !== open || !this.#overpaidCurrent(open)) return;
    }
    this.#overpaid = undefined;
    this.host.update();
    await this.onFinishTable();
  }

  async #readAfterFinishRefused(visit: number, rereadFloor = false): Promise<void> {
    if ((rereadFloor || this.host.settlementOnTable()) && this.host.activeTabId !== undefined)
      await this.host.rereadAmounts(this.host.activeTabId, visit);
    else await this.host.loadPartyBills();
  }

  async #readFinishDishes(
    opening: { composition: BillComposition; controller: AbortController; reading?: boolean },
    partyRevision: number,
    observation: { dishes: UnservedDish[] },
  ): Promise<void> {
    opening.reading = true;
    const asked = opening.composition;
    const current = () => this.#finishOpening === opening && this.host.finishCurrent(asked);
    const refunds: Record<string, string> = {};
    const menuBills = new Set<string>();
    const budgets = new Map<string, ReturnType<typeof decimal>>();
    let refundAtTill = false;
    const consents = new Map<string, CancellationRead>();
    try {
      for (const dish of observation.dishes) {
        const consent = await asked.api.getCancellation(asked.partyId, dish.lineId, {
          finish: true,
          signal: opening.controller.signal,
        });
        if (!current()) return;
        consents.set(dish.lineId, consent);
        if (
          consent.billId !== dish.billId ||
          consent.billRevision !== dish.billRevision ||
          consent.revision !== partyRevision ||
          !sameFinishContext(consent.context, dish.context)
        )
          throw { code: "tab.cancel_context_changed" };
        const bill = this.host.partyBills.find((b) => b.workingOrderId === dish.billId);
        const preview = dish.needsFinishPreview || bill?.setMenus?.dishes.length;
        if (
          consent.alreadyRefunded !== undefined ||
          consent.saleId === undefined ||
          (!preview && consent.refundValue === undefined) ||
          this.host.tenderRefundSession === undefined
        )
          continue;
        if (!budgets.has(consent.saleId)) {
          const { budget, atTill } = await refundBudget(
            this.host,
            asked.api,
            consent,
            opening.controller.signal,
          );
          if (!current()) return;
          refundAtTill ||= atTill;
          budgets.set(consent.saleId, budget);
        }
        if (preview) {
          if (compareDecimal(budgets.get(consent.saleId)!, decimal("0")) > 0) {
            menuBills.add(dish.billId);
            refunds[dish.lineId] = "0.00";
          }
          continue;
        }
        const budget = budgets.get(consent.saleId)!;
        const amount = dishRefund(consent, dish, budget);
        if (compareDecimal(amount, decimal("0")) <= 0) continue;
        refunds[dish.lineId] = toScale(amount, MONEY_SCALE);
        budgets.set(consent.saleId, subtractDecimal(budget, amount));
      }
      if (!current() || !this.host.billCompositionUnchanged(asked)) return;
      this.host.finishingTable = {
        composition: asked,
        partyRevision,
        dishes: structuredClone(observation.dishes).map((dish) => ({
          ...dish,
          alreadyRefunded: consents.get(dish.lineId)?.alreadyRefunded,
        })),
        refunds,
        menuBills: [...menuBills],
        freeItems: finishFreeItems(observation.dishes, consents),
        refundAtTill,
        reasons: null,
        reasonsLoading: false,
        busy: false,
        refusal: "",
      };
      await this.#loadFinishReasons();
    } catch (error) {
      if (current())
        this.host.errorKey = { code: (error as { code?: string })?.code ?? "server.internal" };
    }
  }

  async #loadFinishReasons(): Promise<void> {
    const open = this.host.finishingTable;
    if (
      open === null ||
      open.busy ||
      open.reasonsLoading ||
      !this.host.finishCurrent(open.composition)
    )
      return;
    this.host.finishingTable = { ...open, reasonsLoading: true, refusal: "" };
    try {
      const reasons = await open.composition.api.listAdjustmentReasons();
      if (
        this.host.finishingTable?.composition === open.composition &&
        this.host.finishCurrent(open.composition)
      )
        this.host.finishingTable = {
          ...this.host.finishingTable,
          reasons,
          reasonsFailure: undefined,
          reasonsLoading: false,
          refusal: "",
        };
    } catch (error) {
      if (
        this.host.finishingTable?.composition === open.composition &&
        this.host.finishCurrent(open.composition)
      )
        this.host.finishingTable = {
          ...this.host.finishingTable,
          reasonsLoading: false,
          reasonsFailure: failedTillRead(error, "adjust.reasons_error"),
        };
    }
  }

  async #confirmFinishTable(event: CustomEvent<FinishTableChoice>): Promise<void> {
    event.stopPropagation();
    const open = this.host.finishingTable;
    if (
      open === null ||
      open.busy ||
      open.approval !== undefined ||
      !this.host.finishCurrent(open.composition)
    )
      return;
    if (!open.unconfirmed && !this.host.billCompositionUnchanged(open.composition)) {
      this.host.finishingTable = {
        ...open,
        busy: false,
        refusal: codeMessage("draft.out_of_date"),
      };
      return;
    }
    const choices = event.detail.cancellations;
    if (
      choices.length !== open.dishes.length ||
      new Set(choices.map((row) => row.lineId)).size !== choices.length ||
      open.dishes.some((dish) => {
        const choice = choices.find((row) => row.lineId === dish.lineId);
        return (
          choice === undefined ||
          choice.quantity !== dish.quantity ||
          choice.expectedBillRevision !== dish.billRevision ||
          !sameFinishContext(choice.expectedContext, dish.context) ||
          (choice.refundHandoff === true &&
            open.refunds[dish.lineId] === undefined &&
            !Object.hasOwn(open.freeItems, dish.lineId))
        );
      })
    )
      return;
    const command = open.command ?? {
      submissionId: crypto.randomUUID(),
      ...structuredClone(event.detail),
    };
    if (open.unconfirmed && open.retryApproverId !== undefined) {
      this.host.finishingTable = { ...open, command, busy: true, refusal: "" };
      await this.#askFinishApprover({ ...open, command }, open.approverRights!);
    } else await this.#sendFinishTable({ ...open, command });
  }

  async #sendFinishTable(
    open: FinishingTable,
    approver?: { personId: string; pin: string },
  ): Promise<void> {
    const asked = open.composition;
    if (!this.host.finishCurrent(asked)) return;
    if (!open.unconfirmed && !this.host.billCompositionUnchanged(asked)) {
      this.host.finishingTable = {
        ...open,
        busy: false,
        approval: undefined,
        command: undefined,
        refusal: codeMessage("draft.out_of_date"),
      };
      return;
    }
    this.host.finishingTable = { ...open, busy: true, refusal: "", refusalField: null };
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const answer = await this.host.resend(
        (signal) =>
          asked.api.finishTable(
            asked.partyId,
            open.partyRevision,
            asked.expectedEdits,
            approver === undefined ? open.command! : { ...open.command!, approver },
            { signal },
          ),
        limit.signal,
        () => this.host.finishCurrent(asked),
      );
      if (!this.host.finishCurrent(asked)) return;
      this.closeFinishTable();
      if (answer.state === "open")
        return void (await this.#refundThenFinish(asked, answer.refunds));
      const bills = (answer.refunds ?? []).map((bill) => ({
        ...bill,
        label:
          this.host.paymentBillLabel(bill.billId) ??
          open.dishes.find((dish) => dish.billId === bill.billId)?.name ??
          "",
      }));
      await this.host.onTableClosed(asked.partyId, asked.visit, asked.sent);
      if (
        bills.length > 0 &&
        this.host.isConnected &&
        this.host.api === asked.api &&
        this.host.operatorSession === asked.session &&
        this.host.orderParty === null
      ) {
        this.host.finishRefunds = {
          api: asked.api,
          session: asked.session,
          visit: this.host.orderVisit(),
          tab: this.host.activeTabKey(),
          bills,
          busy: false,
          refusal: "",
        };
        if (bills.length === 1) await this.#openFinishRefund(bills[0]!);
      }
    } catch (error) {
      if (!this.host.finishCurrent(asked) || this.host.finishingTable?.composition !== asked)
        return;
      const code = (error as { code?: string })?.code ?? "server.internal";
      const lacking = finishRightLacking(error);
      if (isPartyOutOfDate(error) || code === "party.not_open") {
        await this.#changedTable(asked, error);
      } else if (code === "party.bill_outstanding" || isPaymentsReceived(error)) {
        this.closeFinishTable();
        if (code === "party.bill_outstanding") await this.#openOverpaid(asked, true);
        else {
          this.host.errorKey = "table.finish_bill_holds_money";
          await this.#readAfterFinishRefused(asked.visit, true);
        }
      } else if (code === "party.unserved_dishes" || code === "tab.free_item_with_dish") {
        const opening = { composition: asked, controller: new AbortController() };
        this.#finishOpening = opening;
        this.host.finishingTable = null;
        try {
          await this.#readFinishDishes(
            opening,
            open.partyRevision,
            code === "party.unserved_dishes"
              ? (error as { dishes: UnservedDish[] })
              : { dishes: open.dishes },
          );
        } finally {
          if (this.#finishOpening === opening) this.#finishOpening = undefined;
        }
        const reread = this.host.finishingTable as FinishingTable | null;
        if (code === "tab.free_item_with_dish" && reread?.composition === asked)
          this.host.finishingTable = {
            ...reread,
            refusal: freeItemAtFinishMessage((error as { reason?: unknown }).reason),
          };
      } else if (
        lacking !== undefined &&
        approver === undefined &&
        open.command!.cancellations.some((row) => row.refundHandoff)
      ) {
        await this.#askFinishApprover(open, [lacking]);
      } else if (
        lacking !== undefined &&
        open.approval !== undefined &&
        open.approverRights?.includes(lacking) === false
      ) {
        await this.#askFinishApprover(open, [...open.approverRights, lacking]);
      } else if (
        approver !== undefined &&
        APPROVER_REFUSALS.has(code) &&
        open.approval !== undefined
      ) {
        this.host.finishingTable = afterApproverRefused(
          open,
          this.host.finishingTable.approval !== undefined,
          code,
          error,
          approver.personId,
          { command: open.unconfirmed ? open.command : undefined },
        );
      } else {
        const field = refusalField(code, "cancel", false);
        const booked = code === "advance.exceeds_bill";
        const blocked = isTakePaymentRefusal(error) ? t("take_payment.not_permitted") : undefined;
        this.host.finishingTable = {
          ...open,
          busy: false,
          allowKeepCharge: blocked !== undefined || booked || open.allowKeepCharge === true,
          refusalField: booked ? "answers" : field === "reason" || field === "note" ? field : null,
          reasons:
            code === "adjustment.note_required"
              ? (open.reasons?.map((reason) =>
                  open.command!.cancellations.some((row) => row.reasonId === reason.id)
                    ? { ...reason, noteRequired: true }
                    : reason,
                ) ?? null)
              : open.reasons,
          command: isNetworkFailure(error) ? open.command : undefined,
          approval: undefined,
          unconfirmed: isNetworkFailure(error),
          retryApproverId: isNetworkFailure(error)
            ? (approver?.personId ?? open.retryApproverId)
            : undefined,
          refusal: isNetworkFailure(error)
            ? t("adjust.unconfirmed")
            : (blocked ??
              codeMessage(refusalForDisplay(code, approver !== undefined), undefined, {
                ...(booked && (error as { advances?: unknown; mealTotal?: unknown })),
                reason: booked ? "finish" : (error as { reason?: unknown } | undefined)?.reason,
              })),
        };
        if (DRAFT_REFUSALS.has(code)) await this.host.refreshBillDraft();
      }
    } finally {
      limit.done();
    }
  }

  closeFinishRefunds(): void {
    this.host.finishRefunds = null;
  }

  async #askFinishApprover(open: FinishingTable, rights: FinishRight[]): Promise<void> {
    const asked = open.composition;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const all = await asked.api.listApprovers(rights.length === 1 ? rights[0]! : rights, {
        signal: limit.signal,
      });
      if (this.host.finishingTable?.composition !== asked || !this.host.finishCurrent(asked))
        return;
      const authorizers =
        open.retryApproverId === undefined
          ? all
          : all.filter((row) => row.personId === open.retryApproverId);
      this.host.finishingTable = {
        ...open,
        busy: false,
        approverRights: rights,
        approval: { authorizers, error: null },
      };
    } catch {
      if (this.host.finishingTable?.composition === asked && this.host.finishCurrent(asked))
        this.host.finishingTable = {
          ...open,
          busy: false,
          approverRights: rights,
          command: open.unconfirmed ? open.command : undefined,
          refusal: codeMessage("server.internal"),
        };
    } finally {
      limit.done();
    }
  }

  async #approveFinishTable(
    event: CustomEvent<{ personId: string; pin: string }>,
    offered: FinishingTable,
  ): Promise<void> {
    event.stopPropagation();
    const open = this.host.finishingTable;
    if (
      open === null ||
      open.composition !== offered.composition ||
      open.approval === undefined ||
      open.approval !== offered.approval ||
      open.busy ||
      (open.retryApproverId !== undefined && open.retryApproverId !== event.detail.personId)
    )
      return;
    await this.#sendFinishTable(
      { ...open, approval: { ...open.approval, error: null } },
      event.detail,
    );
  }

  #finishRefundsCurrent(open: FinishRefunds): boolean {
    return (
      this.host.isConnected &&
      this.host.api === open.api &&
      this.host.operatorSession === open.session &&
      this.host.orderVisit() === open.visit &&
      this.host.activeTabKey() === open.tab &&
      this.host.orderParty === null
    );
  }

  async #openFinishRefund(bill: FinishRefunds["bills"][number]): Promise<void> {
    const open = this.host.finishRefunds;
    if (open === null || open.busy || !this.#finishRefundsCurrent(open)) return;
    this.host.finishRefunds = { ...open, busy: true, refusal: "" };
    this.host.errorKey = undefined;
    const opened = await this.host.openFoundRefund(
      bill.overpaid,
      {
        surface: "counter",
        billId: bill.billId,
        visit: open.session,
        printed: true,
        found: { ...bill, expectedEdit: null, table: true },
      },
      () => this.#finishRefundsCurrent(open),
    );
    if (this.host.finishRefunds === null || !this.#finishRefundsCurrent(open)) return;
    const bills = open.bills.filter((row) => row.billId !== bill.billId);
    const refusal = this.#takeError("server.internal");
    this.host.finishRefunds = opened
      ? bills.length === 0
        ? null
        : { ...open, bills, busy: false, refusal: "", refunded: undefined }
      : { ...open, busy: false, refusal };
  }

  render(): TemplateResult | typeof nothing {
    const open = this.host.finishingTable;
    const handoff = this.host.finishRefunds;
    return html`${leavingSheet(this.#renderOverpaid())}${
      open === null
        ? nothing
        : html`<till-finish-table-dialog
            .table=${this.host.tableTitle()}
            .dishes=${open.dishes}
            .refunds=${open.refunds}
            .menuBills=${open.menuBills}
            .preview=${menuPricing(open)}
            .changedTable=${(error: unknown) => this.#changedTable(open.composition, error)}
            .freeItems=${open.freeItems}
            .allowKeepCharge=${open.allowKeepCharge === true}
            .bills=${this.host.partyBills}
            .refundAtTill=${open.refundAtTill}
            .reasons=${open.reasons}
            .defaultReasonId=${open.reasons?.find((reason) => reason.startsFinishTable)?.id ?? ""}
            .reasonsLoading=${open.reasonsLoading}
            .busy=${open.busy}
            .refusal=${open.refusal}
            .confirmationLocked=${open.unconfirmed === true}
            .refusalField=${open.refusalField ?? null}
            @finish-table-choice=${(event: CustomEvent<FinishTableChoice>) => void this.#confirmFinishTable(event)}
            .reasonsFailure=${open.reasonsFailure}
            .retryReasons=${() => this.#loadFinishReasons()}
            @finish-table-close=${() => this.closeFinishTable()}
            .approval=${open.approval}
            @override-confirm=${(event: CustomEvent<{ personId: string; pin: string }>) => void this.#approveFinishTable(event, open)}
            @override-cancel=${(event: Event) => {
              event.stopPropagation();
              if (this.host.finishingTable?.approval === open.approval)
                this.host.finishingTable = {
                  ...open,
                  approval: undefined,
                  command: open.unconfirmed ? open.command : undefined,
                };
            }}
          ></till-finish-table-dialog>`
    }
    ${
      handoff === null || this.host.billRefundOpen()
        ? nothing
        : html`<wt-dialog
            ${trackDialog()}
            .open=${true}
            .heading=${t("find_page.refund")}
            .beforeClose=${async () => !this.host.finishRefunds?.busy}
            @wt-close=${(event: Event) => {
              event.stopPropagation();
              this.closeFinishRefunds();
            }}
          >
            ${refundOutcomeLine(handoff.refunded)}
            <div class="finish-refund-list">
              ${handoff.bills.map(
                (bill) =>
                  html`<wt-button
                    data-finish-refund=${bill.billId}
                    .disabled=${handoff.busy}
                    .loading=${handoff.busy}
                    @click=${() => void this.#openFinishRefund(bill)}
                    >${bill.label}</wt-button
                  >`,
              )}
            </div>
            <wt-form-actions slot="footer" .error=${handoff.refusal}>
              <wt-button
                slot="cancel"
                variant="secondary"
                .disabled=${handoff.busy}
                @click=${() => {
                  if (!this.host.finishRefunds?.busy) this.closeFinishRefunds();
                }}
                >${t("action.back")}</wt-button
              >
            </wt-form-actions>
          </wt-dialog>`
    }`;
  }
}
