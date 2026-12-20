import { failedTillRead } from "../state/first-read.js";
import { paidTableFoot } from "./table-order-foot-options.js";
import { html, nothing, type TemplateResult } from "lit";
import { leavingSheet } from "../widgets/leaving-sheet.js";
import {
  MONEY_SCALE,
  cancelRefundShare,
  subtractDecimal,
  compareDecimal,
  decimal,
  sumDecimals,
  toScale,
} from "@waitron/shared";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { FinishTableResolution, UnservedDish } from "../api/finish-table-types.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { CancellationRead, RefundLink } from "../api/line-cancel-types.js";
import type { BillBalance, KeepAsTipAsk } from "../api/payments-api.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import type { BuiltInScreen } from "../built-in-screens.js";
import { finishFreeItems } from "../finish-free-items.js";
import { codeMessage, refusalForDisplay, freeItemAtFinishMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import {
  billNumberLabel,
  finishBlocker,
  owing,
  overpaidOf,
  shownBills,
  stillToPay,
} from "../state/bill-state.js";
import { isPaymentsReceived } from "../state/bill-payment.js";
import type {
  BillComposition,
  FinishRefunds,
  FinishingTable,
  Sent,
} from "../state/bill-windows.js";
import type { CounterError } from "../state/counter-error.js";
import { DRAFT_REFUSALS, limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { APPROVER_REFUSALS } from "../state/late-send.js";
import { isPartyOutOfDate } from "../state/refusal-errors.js";
import type { TenderRefundSession } from "../state/tender-refund.js";
import type { Drill, RefreshList } from "../state/till-app-types.js";
import { sameFinishContext, type ReadBills } from "../till-app-helpers.js";
import { refusalField } from "../state/adjustment-refusal-field.js";
import type { FinishTableChoice } from "../widgets/finish-table-dialog.js";
import type { GiveBackFill } from "../widgets/give-back-dialog.js";
import { afterApproverRefused } from "../widgets/supervisor-override-dialog.js";
import { trackDialog } from "../widgets/track-dialog.js";
import type { ItemCancellation } from "./item-cancellation.js";
import { finishOverpaidBlocks, finishOverpaidSheet } from "../widgets/finish-overpaid-sheet.js";
import { readRefundBalance } from "./till-bill-refund.js";
import type { HistoricalReceipt } from "./till-document-delivery.js";

export interface FinishTableHost {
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
  drill(): Drill | undefined;
  historicalReceipt(): HistoricalReceipt | null;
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
  openHistoricalReceipt(
    row: { saleId: string; workingOrderId: string; refundId: null },
    current: () => boolean,
    fill: GiveBackFill,
  ): Promise<void>;
}

interface OverpaidFinish {
  context: Pick<BillComposition, "api" | "partyId" | "session" | "visit">;
  balances: Map<string, BillBalance | undefined>;
  activity?: "reading" | "settling";
  refunding: boolean;
  error: string;
  retry: boolean;
}

/** {@link stillToPay}, or a closed bill a refund left owing: Finish table refuses over either. */
function finishWaitsOn(bill: PartyBill): boolean {
  return (
    stillToPay(bill) ||
    (bill.status === "settled" &&
      !bill.leftUnpaid &&
      compareDecimal(decimal(bill.outstanding), decimal("0")) > 0)
  );
}

export class FinishTable {
  #overpaid?: OverpaidFinish;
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
    const open: OverpaidFinish = {
      context: asked,
      balances: new Map(),
      refunding: false,
      error: "",
      retry: false,
    };
    const read = await this.host.loadPartyBills();
    if (!this.#overpaidCurrent(open)) return;
    const blocker = finishBlocker(read.bills ?? [], this.host.activeTabId);
    if (blocker === undefined || overpaidOf(blocker) === null) {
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
    const balances = await Promise.all(
      bills.map(
        async ({ workingOrderId }) =>
          [workingOrderId, await readRefundBalance(open.context.api, workingOrderId)] as const,
      ),
    );
    if (this.#overpaid !== open || !this.#overpaidCurrent(open)) return;
    open.balances = new Map(balances);
    open.retry =
      !floorRead || read.bills === null || balances.some(([, balance]) => balance === undefined);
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

  refundClosed(billId: string): void {
    const open = this.#overpaid;
    if (!open?.refunding || !open.balances.has(billId) || !this.#overpaidCurrent(open)) return;
    open.refunding = false;
    void this.#refreshOverpaid(open);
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
    const error = this.host.readError();
    if (typeof error === "string") open.error = t(error);
    else if (error !== undefined && "code" in error) open.error = codeMessage(error.code);
    if (open.error !== "") this.host.errorKey = undefined;
    await this.#refreshOverpaid(open);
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
    const canFinish =
      open.activity === undefined &&
      !open.retry &&
      !pending &&
      blocks.length === 0 &&
      !bills.some(finishWaitsOn);
    const close = () => {
      if (open.activity === "settling") return;
      this.#overpaid = undefined;
      this.host.update();
    };
    return finishOverpaidSheet({
      table: this.host.tableTitle(),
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
      busy: open.activity === "settling",
      reading: open.activity === "reading",
      canFinish,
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
        close();
        void this.onFinishTable();
      },
    });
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
    const receipts: FinishingTable["receipts"] = [];
    const budgets = new Map<string, ReturnType<typeof decimal>>();
    let refundAtTill = false;
    const consents = new Map<string, CancellationRead>();
    const unvalued = new Map<string, FinishingTable["receipts"][number]>();
    const valued: { dish: UnservedDish; consent: CancellationRead; saleId: string }[] = [];
    try {
      for (const dish of observation.dishes) {
        const consent = await asked.api.getCancellation(asked.partyId, dish.lineId, {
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
        if (
          consent.saleId === undefined ||
          consent.refundValue === undefined ||
          this.host.tenderRefundSession === undefined
        )
          continue;
        if (!budgets.has(consent.saleId)) {
          const payments = await this.host.itemCancellation.cancellationTenders(
            asked.api,
            consent,
            opening.controller.signal,
          );
          if (!current()) return;
          const available = payments.filter((row) =>
            this.host.itemCancellation.cancellationPaymentAvailable(row),
          );
          const eligible = available.filter((row) => this.host.refundMethodAllowed(row));
          refundAtTill ||= available.length > 0 && eligible.length === 0;
          budgets.set(
            consent.saleId,
            sumDecimals(eligible.map((row) => decimal(row.appliedRemaining))),
          );
        }
        const value = consent.refundValue;
        if (compareDecimal(decimal(value.quantity), decimal("0")) <= 0) continue;
        valued.push({ dish, consent, saleId: consent.saleId });
      }
      // A free item gives money back only with its paid dishes, so they take the money left first.
      valued.sort(
        (a, b) => Number(a.consent.givenFree === true) - Number(b.consent.givenFree === true),
      );
      for (const { dish, consent, saleId } of valued) {
        const gross = cancelRefundShare(
          consent.refundValue!,
          consent.context.components.find((row) => row.lineId === dish.lineId)!.cancelledQuantity,
          dish.quantity,
        );
        const budget = budgets.get(saleId)!;
        const amount = compareDecimal(gross, budget) < 0 ? gross : budget;
        const receipt = {
          saleId,
          workingOrderId: dish.billId,
          lineId: dish.lineId,
          label: this.host.paymentBillLabel(dish.billId) ?? dish.name,
        };
        if (compareDecimal(gross, decimal("0")) === 0) unvalued.set(dish.lineId, receipt);
        if (compareDecimal(amount, decimal("0")) <= 0) continue;
        refunds[dish.lineId] = toScale(amount, MONEY_SCALE);
        budgets.set(saleId, subtractDecimal(budget, amount));
        receipts.push(receipt);
      }
      // A paid dish whose own share is €0.00 still brings back a free item that gives money back.
      for (const [lineId, consent] of consents) {
        if (consent.givenFree !== true || refunds[lineId] === undefined) continue;
        for (const paid of consent.comesBackWith ?? []) {
          const receipt = unvalued.get(paid);
          if (receipt === undefined || refunds[paid] !== undefined) continue;
          refunds[paid] = toScale(decimal("0"), MONEY_SCALE);
          receipts.push(receipt);
        }
      }
      const row = (lineId: string) =>
        observation.dishes.findIndex((dish) => dish.lineId === lineId);
      receipts.sort((a, b) => row(a.lineId) - row(b.lineId));
      if (!current() || !this.host.billCompositionUnchanged(asked)) return;
      this.host.finishingTable = {
        composition: asked,
        partyRevision,
        dishes: structuredClone(observation.dishes),
        refunds,
        freeItems: finishFreeItems(observation.dishes, consents),
        receipts,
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
    if (open.command !== undefined && "collect" in open.command) return;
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
      cancellations: structuredClone(event.detail.cancellations),
    };
    if (open.unconfirmed && open.retryApproverId !== undefined) {
      this.host.finishingTable = { ...open, command, busy: true, refusal: "" };
      await this.#askFinishApprover({ ...open, command });
    } else await this.#sendFinishTable({ ...open, command });
  }

  async #collectFinishTable(event: Event): Promise<void> {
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
    if (open.command !== undefined && !("collect" in open.command)) return;
    const bills = new Map<string, number>();
    for (const dish of open.dishes)
      if (!bills.has(dish.billId)) bills.set(dish.billId, dish.billRevision);
    const command = open.command ?? {
      submissionId: crypto.randomUUID(),
      collect: {
        bills: [...bills]
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([billId, expectedBillRevision]) => ({ billId, expectedBillRevision })),
      },
    };
    await this.#sendFinishTable({ ...open, command });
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
            approver === undefined || open.command!.cancellations === undefined
              ? open.command!
              : { ...open.command!, approver },
            { signal },
          ),
        limit.signal,
        () => this.host.finishCurrent(asked),
      );
      if (!this.host.finishCurrent(asked)) return;
      this.closeFinishTable();
      if (open.command!.cancellations === undefined) {
        await this.host.onTableClosed(asked.partyId, asked.visit, asked.sent);
        if (
          !this.host.isConnected ||
          this.host.api !== asked.api ||
          this.host.operatorSession !== asked.session
        )
          return;
        void this.host.refreshAfterWrite("waiting", "refresh.waiting_after_move");
        return;
      }
      const handedOff = open.command!.cancellations.filter((row) => row.refundHandoff);
      const selected = new Set(handedOff.map((row) => row.lineId));
      const ticked = open.receipts.filter((row) => selected.has(row.lineId));
      const receipts = ticked
        .filter((row, index) => ticked.findIndex((other) => other.saleId === row.saleId) === index)
        .map((row) => ({
          ...row,
          fill: this.#finishRefundFill(
            ticked.filter((other) => other.saleId === row.saleId),
            handedOff,
            answer.refundLinks ?? [],
          ),
        }));
      await this.host.onTableClosed(asked.partyId, asked.visit, asked.sent);
      if (
        receipts.length > 0 &&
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
          receipts,
          busy: false,
          refusal: "",
        };
        if (receipts.length === 1) await this.#openFinishRefund(receipts[0]!);
      }
    } catch (error) {
      if (!this.host.finishCurrent(asked) || this.host.finishingTable?.composition !== asked)
        return;
      const code = (error as { code?: string })?.code ?? "server.internal";
      if (isPartyOutOfDate(error) || code === "party.not_open") {
        this.closeFinishTable();
        await this.host.onTableRefusal(
          error,
          () => this.host.api === asked.api && this.host.operatorSession === asked.session,
        );
        if (this.host.finishCurrent(asked)) await this.host.refreshBillDraft();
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
        code === "authorization.not_permitted" &&
        approver === undefined &&
        open.command!.cancellations?.some((row) => row.refundHandoff) === true
      ) {
        await this.#askFinishApprover(open);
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
        this.host.finishingTable = {
          ...open,
          busy: false,
          refusalField: field === "reason" || field === "note" ? field : null,
          reasons:
            code === "adjustment.note_required"
              ? (open.reasons?.map((reason) =>
                  open.command!.cancellations?.some((row) => row.reasonId === reason.id) === true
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
            : codeMessage(refusalForDisplay(code, approver !== undefined), undefined, {
                reason: (error as { reason?: unknown } | undefined)?.reason,
              }),
        };
        if (DRAFT_REFUSALS.has(code)) await this.host.refreshBillDraft();
      }
    } finally {
      limit.done();
    }
  }

  #finishRefundFill(
    lines: FinishingTable["receipts"],
    cancellations: FinishTableResolution["cancellations"],
    links: RefundLink[],
  ): GiveBackFill {
    return {
      cancellationIds: lines.flatMap((row) =>
        links.filter((link) => link.lineId === row.lineId).map((link) => link.adjustmentId),
      ),
      reasonId: cancellations.find((row) => row.lineId === lines[0]!.lineId)?.reasonId ?? "",
    };
  }

  closeFinishRefunds(): void {
    this.host.finishRefunds = null;
  }

  async #askFinishApprover(open: FinishingTable): Promise<void> {
    const asked = open.composition;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const all = await asked.api.listApprovers("sale.rectify", { signal: limit.signal });
      if (this.host.finishingTable?.composition !== asked || !this.host.finishCurrent(asked))
        return;
      const authorizers =
        open.retryApproverId === undefined
          ? all
          : all.filter((row) => row.personId === open.retryApproverId);
      this.host.finishingTable = { ...open, busy: false, approval: { authorizers, error: null } };
    } catch {
      if (this.host.finishingTable?.composition === asked && this.host.finishCurrent(asked))
        this.host.finishingTable = {
          ...open,
          busy: false,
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

  async #openFinishRefund(receipt: FinishRefunds["receipts"][number]): Promise<void> {
    const open = this.host.finishRefunds;
    if (open === null || open.busy || !this.#finishRefundsCurrent(open)) return;
    this.host.finishRefunds = { ...open, busy: true, refusal: "" };
    const origin = this.host.drill();
    await this.host.openHistoricalReceipt(
      { saleId: receipt.saleId, workingOrderId: receipt.workingOrderId, refundId: null },
      () =>
        this.host.finishRefunds !== null &&
        this.#finishRefundsCurrent(open) &&
        this.host.drill() === origin,
      receipt.fill,
    );
    if (this.host.finishRefunds === null || !this.#finishRefundsCurrent(open)) return;
    const shown = this.host.historicalReceipt();
    if (shown?.kind === "invoice" && shown.saleId === receipt.saleId) {
      const receipts = open.receipts.filter((row) => row.saleId !== receipt.saleId);
      this.host.finishRefunds =
        receipts.length === 0 ? null : { ...open, receipts, busy: false, refusal: "" };
    } else
      this.host.finishRefunds = {
        ...open,
        busy: false,
        refusal: t("find_bill.invoice_load_failed"),
      };
  }

  render(): TemplateResult | typeof nothing {
    const open = this.host.finishingTable;
    const handoff = this.host.finishRefunds;
    return html`${leavingSheet(this.#renderOverpaid())}${
      open === null
        ? nothing
        : html`<till-finish-table-dialog
              .panelInset=${this.host.renderRoot.querySelector("till-table-order-screen")?.orderPaneInset ?? 0}
              .dishes=${open.dishes}
              .refunds=${open.refunds}
              .freeItems=${open.freeItems}
              .refundAtTill=${open.refundAtTill}
              .reasons=${open.reasons}
              .defaultReasonId=${open.reasons?.find((reason) => reason.startsFinishTable)?.id ?? ""}
              .reasonsLoading=${open.reasonsLoading}
              .busy=${open.busy || open.approval !== undefined}
              .refusal=${open.refusal}
              .confirmationLocked=${open.unconfirmed === true}
              .collectPending=${open.unconfirmed === true && open.command !== undefined && "collect" in open.command}
              .refusalField=${open.refusalField ?? null}
              @finish-table-choice=${(event: CustomEvent<FinishTableChoice>) => void this.#confirmFinishTable(event)}
              @finish-table-collect=${(event: Event) => void this.#collectFinishTable(event)}
              .reasonsFailure=${open.reasonsFailure}
              .retryReasons=${() => this.#loadFinishReasons()}
              @finish-table-close=${() => this.closeFinishTable()}
            ></till-finish-table-dialog>
            ${
              open.approval === undefined
                ? nothing
                : html`<till-supervisor-override-dialog
                    data-finish-approval
                    .authorizers=${open.approval.authorizers}
                    .error=${open.approval.error}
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
                  ></till-supervisor-override-dialog>`
            }`
    }
    ${
      handoff === null || this.host.drill()?.kind === "ticket"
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
            <div class="finish-refund-list">
              ${handoff.receipts.map(
                (receipt) =>
                  html`<wt-button
                    data-finish-refund=${receipt.saleId}
                    .disabled=${handoff.busy}
                    .loading=${handoff.busy}
                    @click=${() => void this.#openFinishRefund(receipt)}
                    >${receipt.label}</wt-button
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
