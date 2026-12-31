import type { PendingDiscountView } from "@waitron/shared";
import { isNetworkFailure } from "../api/client.js";
import type { LateSend } from "../api/drafts-api.js";
import type { PartyBill } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { BillEditExpected, ChangedDishFields } from "../api/order-types.js";
import type { BillParty, TillSaleResult } from "../api/payments-api.js";
import {
  sentDishRefusal,
  sentDishRefusalText,
  stationNameOf,
  type SentItemRefusal,
} from "../i18n/sent-item-refusal.js";
import { isBillMoneyRefusal } from "../state/bill-payment.js";
import type { BillComposition } from "../state/bill-windows.js";
import type { ChangedDishQuestion } from "../state/changed-dish-question.js";
import { checkWording, type CheckWording } from "../state/discount-check-words.js";
import { DRAFT_REFUSALS, limited, pause } from "../state/draft-sync.js";
import { shownUnder } from "../state/floor-today.js";
import { closedZoneQuestionOf, lateSendApprovalAsked, lateSendAsked } from "../state/late-send.js";
import { billWriteError, draftRefusalError } from "../state/refusal-errors.js";
import { lateExtrasDish } from "../state/sent-line-change.js";
import { namedLineError } from "../state/table-action-checks.js";
import type { EditDeadEnds } from "../state/till-app-types.js";
import type { TillMenuOffers } from "../state/till-menu-offers.js";
import { closedZonePrompt } from "../widgets/late-send-prompts.js";
import type { TableDraftSendHost } from "./table-draft-send.js";
import type { ChangeLineDetail } from "./till-table-order-screen.js";

export type SentLineRefusal = { lineNo: number; message: string; banner: SentItemRefusal };

export interface TableSentLineChangeHost extends Pick<
  TableDraftSendHost,
  | "api"
  | "activeTabId"
  | "activeTableId"
  | "operatorSession"
  | "orderVisit"
  | "draftReady"
  | "draftSync"
  | "errorKey"
  | "setResult"
  | "tables"
  | "askLateSendApproval"
  | "openLateSend"
  | "presentLateSend"
  | "loadTabLines"
  | "hasLeftOrder"
  | "showTicket"
  | "rereadAmounts"
> {
  readonly operatorPersonId: string;
  readonly tabLines: readonly TabLine[];
  readonly partyBills: readonly PartyBill[];
  readonly menuOffers: Pick<TillMenuOffers, "tableOffers">;
  readonly changedDish: Pick<ChangedDishQuestion, "taken" | "done" | "ask">;
  setChangeRefusal(value: SentLineRefusal | null): void;
  setEditDeadEnds(value: EditDeadEnds): void;
  setTabRevision(value: number): void;
  billChoiceCurrent(expected: BillEditExpected): boolean;
  billComposition(billIds: string[]): BillComposition | null;
  discountsOn(billId: string, counter: boolean): readonly PendingDiscountView[];
  loadLinesAndBills(): Promise<unknown>;
  noteBillParty(party: BillParty): void;
  recoverSettlingEdit(
    billId: string,
    error: unknown,
    surface: "table",
    current: () => boolean,
    wording: CheckWording,
  ): Promise<boolean>;
  refreshBillDraft(): Promise<void>;
}

export class TableSentLineChange {
  constructor(private readonly host: TableSentLineChangeHost) {}

  async onChangeLine(event: Event, lateSend?: LateSend, closedZoneId?: string): Promise<void> {
    const change = (event as CustomEvent<ChangeLineDetail>).detail;
    const { lineNo, lineName, patch, revision } = change;
    const orderId = this.host.activeTabId;
    if (orderId === undefined) return;
    const composition = this.host.billComposition([orderId]);
    if (composition === null) return;
    if (
      change.expectedEdit == null ||
      change.expectedEdit.billId !== orderId ||
      !this.host.billChoiceCurrent(change.expectedEdit)
    ) {
      this.host.errorKey = { code: "draft.out_of_date" };
      return;
    }
    const identity = () =>
      this.host.api === composition.api && this.host.operatorSession === composition.session;
    const visit = this.host.orderVisit;
    const left = () => this.host.hasLeftOrder(orderId, visit);
    const tableId = this.host.activeTableId;
    // The screen that sent the change, which alone can reopen its window.
    const sender = event.target as Element | null;
    this.host.errorKey = undefined;
    this.host.setChangeRefusal(null);
    let outcome:
      | { saved: { revision: number; party: BillParty; invoice?: TillSaleResult } }
      | { error: unknown };
    const changed = this.host.changedDish.taken();
    try {
      outcome = {
        saved: await composition.api.updateOrderLine(
          orderId,
          lineNo,
          patch,
          revision,
          change.expectedEdit,
          lateSend,
          ...((changed.changedDishDiscounts !== undefined
            ? [closedZoneId, changed]
            : closedZoneId === undefined
              ? []
              : [closedZoneId]) as [string?, ChangedDishFields?]),
        ),
      };
    } catch (error) {
      outcome = { error };
    }
    if (!identity()) return;
    if (
      this.host.activeTabId === orderId &&
      this.host.draftReady &&
      !this.host.billChoiceCurrent(change.expectedEdit)
    ) {
      if (
        "saved" in outcome &&
        this.host.draftSync === composition.sync &&
        this.host.draftSync?.edit?.editorId === this.host.operatorPersonId
      )
        await this.host.rereadAmounts(orderId, visit);
      return;
    }
    if ("saved" in outcome) {
      this.host.changedDish.done();
      if (this.host.activeTabId !== orderId) return;
      this.host.noteBillParty(outcome.saved.party);
      this.host.setTabRevision(outcome.saved.revision);
      if (outcome.saved.invoice !== undefined) {
        this.host.setResult(outcome.saved.invoice);
        this.host.showTicket(orderId, true, { surface: "table", cashChange: null });
      }
      await this.host.rereadAmounts(orderId, visit);
      return;
    }
    const code = (outcome.error as { code?: string } | undefined)?.code;
    const resend = () => this.onChangeLine(event, lateSend, closedZoneId);
    const current = () => identity() && !left();
    const held = () => this.host.discountsOn(orderId, false);
    if (this.host.changedDish.ask(outcome.error, { request: "change", resend, current, held }))
      return;
    if (
      !left() &&
      (await this.host.recoverSettlingEdit(
        orderId,
        outcome.error,
        "table",
        () => identity() && !left(),
        checkWording("change"),
      ))
    )
      return;
    if (left()) {
      const table = this.host.tables.find((each) => each.id === tableId);
      const tableLabel = table === undefined ? undefined : shownUnder(table);
      this.host.errorKey = {
        lateChange: {
          lineName,
          unanswered: isNetworkFailure(outcome.error),
          stationName: stationNameOf(outcome.error),
          ...(tableLabel === undefined ? {} : { tableLabel }),
          ...(code === undefined ? {} : { code }),
        },
      };
      return;
    }
    const dish = lateExtrasDish(change, this.host.tabLines, this.host.menuOffers.tableOffers);
    const zone = closedZoneQuestionOf(outcome.error);
    if (zone !== undefined) {
      this.host.presentLateSend(
        closedZonePrompt(zone, dish === undefined ? [] : [dish], "extras", (confirmed) => {
          if (identity() && !left()) return this.onChangeLine(event, confirmed, zone.zoneId);
        }),
      );
      return;
    }
    const asked =
      dish === undefined
        ? undefined
        : lateSendAsked(outcome.error, [dish], new Set([dish.workingOrderLineId!]));
    const retry = (confirmed: LateSend) => this.onChangeLine(event, confirmed, closedZoneId);
    if (asked !== undefined) {
      // Don't add them only abandons the change: the dish was never changed, so Sent is read as it
      // stands.
      this.host.openLateSend(asked, "extras", retry, () => {
        if (identity() && !left()) void this.host.loadTabLines();
      });
      return;
    }
    const approval = lateSendApprovalAsked(outcome.error, lateSend);
    if (approval !== undefined) {
      await this.host.askLateSendApproval(
        approval.lateSend,
        approval.pinError,
        retry,
        () => identity() && !left(),
      );
      return;
    }
    if (code === "station.no_replacement" && change.saleLine !== undefined) {
      const question = limited(3_000);
      try {
        const answer = await Promise.race([
          composition.api.askSaleDeadEnds([change.saleLine], orderId),
          pause(question.signal).then(() => undefined),
        ]);
        if (!identity() || left()) return;
        if (answer !== undefined && answer.deadEnds.length > 0) {
          this.host.setEditDeadEnds({ answer, change, composition, orderId, visit });
          return;
        }
      } catch {
        // The original refusal remains available below when the question has no answer.
      } finally {
        question.done();
      }
    }
    if (!identity()) return;
    const stationName = stationNameOf(outcome.error);
    if (code === "ticket.already_started" && sender?.isConnected === true)
      this.host.setChangeRefusal({
        lineNo,
        banner: { key: "table.change_dish_started_void", dish: lineName, stationName },
        message: sentDishRefusalText({
          key: "table.change_dish_started",
          dish: lineName,
          stationName,
        }),
      });
    else {
      const sentDish = sentDishRefusal(code, lineName, stationName);
      this.host.errorKey =
        sentDish !== undefined
          ? { sentDishRefused: sentDish }
          : code !== undefined && DRAFT_REFUSALS.has(code)
            ? draftRefusalError({
                refused: code,
                ownerName: (outcome.error as { ownerName?: string }).ownerName,
              })
            : code === "working_order.out_of_date"
              ? "held.changed_elsewhere"
              : code === "bill.received_exceeds_total"
                ? billWriteError(outcome.error, "line")
                : namedLineError(outcome.error, orderId, this.host.partyBills);
    }
    if (isNetworkFailure(outcome.error)) await this.host.rereadAmounts(orderId, visit);
    else if (isBillMoneyRefusal(outcome.error)) await this.host.loadLinesAndBills();
    else await this.host.loadTabLines();
    if (!identity()) return;
    if (code !== undefined && DRAFT_REFUSALS.has(code)) await this.host.refreshBillDraft();
  }
}
