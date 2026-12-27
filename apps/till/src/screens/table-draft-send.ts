import type { AllergyCommand } from "@waitron/module";
import type { Dining } from "@waitron/shared";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { TillCourse } from "../api/device-session-api.js";
import {
  draftSubmissionGroups,
  type DeadEndAnswer,
  type DraftSubmission,
  type LateSend,
  type SubmittedDraft,
} from "../api/drafts-api.js";
import type { TableParty, TableState } from "../api/floor-api.js";
import type { CurrentOrders, OrderGroup } from "../api/kitchen-api.js";
import type { MenuStateAnswer } from "../api/menu-api.js";
import type { TillSaleResult } from "../api/payments-api.js";
import { newOrderItems } from "../state/new-order-count.js";
import { t } from "../i18n/t.js";
import { paidOpenBill } from "../state/bill-state.js";
import type { BillDiscountsController } from "../state/bill-discounts-controller.js";
import type { CounterError } from "../state/counter-error.js";
import {
  DRAFT_REFUSALS,
  TABLE_REQUEST_LIMIT_MS,
  asRefusal,
  limited,
  pause,
  type AnsweredAllergy,
  type DraftFollowUp,
  type DraftRefused,
  type DraftSync,
} from "../state/draft-sync.js";
import { goneGroupsText } from "../state/fire-group-name.js";
import type { TablesRead } from "../state/floor-table-opening.js";
import {
  closedZoneQuestionOf,
  joinedAgreement,
  lateSendApprovalAsked,
  lateSendAsked,
  type LateSendAsked,
} from "../state/late-send.js";
import { isVersionRefusal } from "../state/menu-refresh.js";
import {
  draftRefusalError,
  isGroupGone,
  isPartyOutOfDate,
  UNSELLABLE_LINE_REFUSALS,
} from "../state/refusal-errors.js";
import { replaceInvalidDraftPlaces } from "../state/table-draft-placement.js";
import type { BillPaying } from "../state/table-pay-quote.js";
import type { TablePrintStatus } from "../state/table-print-status.js";
import { BILL_LEFT_REFUSALS } from "../state/table-refusals.js";
import type { SettlementDocument } from "../state/till-app-types.js";
import type { TillMenuOffers } from "../state/till-menu-offers.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { dishesKey, type ReadBills } from "../till-app-helpers.js";
import type { PayLine } from "../widgets/bill-pay-dialog.js";
import type { LateSendPurpose } from "../widgets/late-send-dialog.js";
import {
  askedPrompt,
  closedZonePrompt,
  showMarkedLateSend,
  withRest,
  type LateSendPrompt,
} from "../widgets/late-send-prompts.js";
import { restOfDraft } from "./table-draft-rest.js";
import type { ApproverRefusal } from "../widgets/supervisor-override-dialog.js";
import type { TableAllergy } from "./table-allergy.js";
import type { PartyKitchenNote } from "./till-party-kitchen-note.js";
import type { SubmitDraftDetail, TillTableOrderScreen } from "./till-table-order-screen.js";

export interface TableDraftSendHost {
  readonly api: TillApi;
  readonly activeTabId: string | undefined;
  readonly activeTableId: string | undefined;
  readonly operatorSession: number;
  readonly orderVisit: number;
  readonly draftReady: boolean;
  readonly draftSync: DraftSync | undefined;
  readonly tables: readonly TableState[];
  readonly tableZoneId: string | undefined;
  readonly tableService: MenuStateAnswer["service"] | null;
  readonly courses: readonly TillCourse[];
  readonly tabGroups: readonly OrderGroup[];
  readonly handheldMode: boolean;
  readonly menuOffers: Pick<TillMenuOffers, "markUnsellable" | "refreshRound" | "closedTable">;
  readonly billDiscounts: Pick<BillDiscountsController, "ask">;
  readonly partyKitchenNote: Pick<PartyKitchenNote, "flush">;
  readonly tableAllergy: Pick<TableAllergy, "prepare" | "write" | "holdSend" | "close">;
  readonly tablePrint: Pick<TablePrintStatus, "show">;
  readonly leftBillDrafts: Pick<WeakMap<DraftSync, boolean>, "get">;
  errorKey: CounterError | undefined;
  orderParty: TableParty | null;
  setResult(value: TillSaleResult): void;
  setGroupsUnread(value: boolean): void;
  setGroupsReadFor(value: string): void;
  setCurrentOrdersUnread(value: boolean): void;
  startTablesRead(): TablesRead;
  applyTables(read: TablesRead, tables: TableState[]): void;
  nextGroupsRead(): number;
  showGroups(read: number, groups: OrderGroup[], orders: CurrentOrders | null): boolean;
  refuseWithGroupsUnread(): Promise<boolean>;
  presentLateSend: (prompt: LateSendPrompt) => void;
  askLateSendApproval(
    lateSend: LateSend,
    pinError: ApproverRefusal | undefined,
    retry: (lateSend: LateSend) => Promise<void>,
    current: () => boolean,
  ): Promise<void>;
  openLateSend(
    asked: LateSendAsked,
    purpose: LateSendPurpose,
    retry: (lateSend: LateSend) => Promise<void>,
    remove: (listed: readonly OrderLine[]) => void,
  ): void;
  removeDraftLines(store: WorkingOrderStore, listed: readonly OrderLine[]): void;
  hasLeftOrder(orderId: string, visit: number): boolean;
  orderScreen(): TillTableOrderScreen | null;
  reloadTables(): Promise<void>;
  retakePartyFromFloor(): Promise<boolean>;
  loadTabLines(): Promise<boolean>;
  loadPartyBills(): Promise<Pick<ReadBills, "bills">>;
  openBillPaying(way: "whole", lines: PayLine[]): Promise<BillPaying | null>;
  payLinesOnScreen(): PayLine[];
  returnToFloor(): void;
  draftRefusal(refusal: DraftRefused): CounterError | undefined;
  tableBillDining(billId: string): Dining;
  rereadAmounts(orderId: string, visit: number): Promise<void>;
  onPartyOutOfDate(error: unknown, live: () => boolean): Promise<void>;
  lineOrExcessError(error: unknown, cause: "send"): CounterError;
  notePartyRevision(partyId: string, revision: number): void;
  showTicket(billId: string, issued: boolean, settlement: SettlementDocument): void;
  chooseBill(billId: string): void;
  rememberOrderParty(): void;
}

export class TableDraftSend {
  #lastSend?: { partyId: string; revision: number };

  #placed?: { billId: string; visit: number };

  constructor(
    private readonly host: TableDraftSendHost,
    private readonly returnAfterPlacement: () => boolean,
  ) {}

  rememberPlacement(billId: string) {
    this.#placed = { billId, visit: this.host.orderVisit };
  }

  ordersBeforeLastSend(orders: CurrentOrders | null): boolean {
    const sent = this.#lastSend;
    return (
      sent !== undefined &&
      sent.partyId === this.host.orderParty?.id &&
      (orders === null || orders.revision < sent.revision)
    );
  }

  async #recoverDraftTargets(sync: DraftSync, live: () => boolean): Promise<boolean> {
    if (
      !sync.store.lines.some(
        (line) =>
          line.place?.kind === "join" ||
          (line.place?.kind === "new" &&
            (line.place.beforeGroupId ?? line.place.afterGroupId) !== undefined),
      )
    )
      return false;
    const oldGroups = this.host.tabGroups;
    const oldCourses = this.host.orderScreen()?.currentOrders?.retainedCourses ?? [];
    const partyId = sync.partyId;
    const billId = sync.billId;
    const current = () =>
      live() &&
      this.host.draftSync === sync &&
      this.host.orderParty?.id === partyId &&
      this.host.activeTabId === billId;
    const limit = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const tablesRead = this.host.startTablesRead();
      const groupsRead = this.host.nextGroupsRead();
      const refreshed = await Promise.race([
        Promise.all([
          this.host.api.getTablesState(),
          this.host.api.listGroups(partyId),
          this.host.api.readCurrentOrders(partyId),
        ]),
        pause(limit.signal).then(() => undefined),
      ]);
      if (!current()) return true;
      if (refreshed === undefined) throw new Error("refresh timed out");
      const [tables, groups, orders] = refreshed;
      const party = tables.find((table) => table.id === this.host.activeTableId)?.party;
      if (
        party?.id !== partyId ||
        party.revision < this.host.orderParty!.revision ||
        groups.revision < this.host.orderParty!.revision ||
        orders.revision < this.host.orderParty!.revision
      ) {
        this.host.errorKey = { code: "party.out_of_date" };
        return true;
      }
      const { invalid, replacements } = replaceInvalidDraftPlaces(
        sync.store.lines,
        this.host.courses,
        this.host.tableZoneId,
        orders,
        groups.groups,
      );
      if (invalid.size === 0) return false;
      const outcome = await sync.correctPlaces(replacements, limit.signal, current);
      if (!current()) return true;
      if (outcome !== "saved") {
        this.host.errorKey =
          outcome === "failed" ? "table.draft_recovery_failed" : { code: outcome.refused };
        return true;
      }
      if (party.revision < this.host.orderParty!.revision) return true;
      this.host.applyTables(tablesRead, tables);
      this.host.orderParty = party;
      this.host.tablePrint.show(groupsRead, groups);
      if (this.host.showGroups(groupsRead, groups.groups, orders)) {
        this.host.setGroupsUnread(false);
        this.host.setGroupsReadFor(partyId);
        this.host.setCurrentOrdersUnread(false);
      }
      const goneIds = new Set(invalid.values());
      const gone = oldGroups.filter((group) => goneIds.has(group.id));
      this.host.errorKey = {
        replacedGroups:
          goneGroupsText(gone, [...oldCourses, ...this.host.courses]) || t("table.group_held"),
      };
      return true;
    } catch {
      if (current()) this.host.errorKey = "table.draft_recovery_failed";
      return true;
    } finally {
      limit.done();
    }
  }

  /** Shows `prompt`, offering on a New order's send to send `others` and leave the rest. */
  #offerRest(
    prompt: LateSendPrompt,
    detail: Partial<SubmitDraftDetail> & Pick<SubmitDraftDetail, "groups" | "sent">,
    others: readonly OrderLine[],
  ): void {
    this.host.presentLateSend(
      detail.intent === undefined
        ? withRest(prompt, others, () => this.#sendDraft(restOfDraft(detail, others)))
        : prompt,
    );
  }

  onSubmitDraft(event: Event): Promise<void> {
    return this.#sendDraft((event as CustomEvent<Partial<SubmitDraftDetail>>).detail);
  }

  async #sendDraft(
    detail: Partial<SubmitDraftDetail>,
    lateSend?: LateSend,
    answered?: AnsweredAllergy,
    closed?: { zoneId: string; submissionId: string },
  ): Promise<void> {
    const { groups, joinGroupId, billId, store, sent, draft, intent } = detail;
    const tabId = this.host.activeTabId;
    const tableId = this.host.activeTableId;
    let party = this.host.orderParty;
    if (tabId === undefined || store?.sending === true) return;
    if (sent?.some((line) => line.blocked === "period_ended")) {
      this.host.errorKey = "menu.last_orders_ended";
      return;
    }
    if (party === null) {
      this.host.errorKey = "table.error";
      return;
    }
    if (
      (joinGroupId !== undefined ||
        groups?.some(
          (group) =>
            group.joinGroupId !== undefined ||
            group.afterGroupId !== undefined ||
            group.beforeGroupId !== undefined,
        )) &&
      (await this.host.refuseWithGroupsUnread())
    )
      return;
    const sync = this.host.draftSync;
    if (sync === undefined || store !== sync.store || groups === undefined || sent === undefined) {
      this.host.errorKey = "table.error";
      return;
    }
    if (store.sending || store.editsLocked) return;
    const marked = {
      answer: lateSend,
      remove: undefined as readonly OrderLine[] | undefined,
      changed: (): boolean => false,
      prompt: undefined as LateSendPrompt | undefined,
      collect: () => {
        marked.prompt = undefined;
        if (this.host.tableService?.zoneOpen !== false)
          showMarkedLateSend(
            (value) => (marked.prompt = value),
            sent,
            marked.answer,
            "send",
            async (answer) => {
              marked.answer = joinedAgreement(marked.answer, answer);
            },
            (lines) => (marked.remove = lines),
            true,
          );
      },
    };
    marked.collect();
    const partyId = party.id;
    const session = this.host.operatorSession;
    const live = () => session === this.host.operatorSession;
    store.sending = true;
    const unsent = this.host.tableAllergy.holdSend(store);
    const visit = this.host.orderVisit;
    let followUp: DraftFollowUp;
    try {
      if (
        !(await this.host.partyKitchenNote.flush()) ||
        visit !== this.host.orderVisit ||
        !live() ||
        this.host.orderParty?.id !== partyId
      )
        return;
      party = this.host.orderParty;
      followUp = await this.#submitDraft(
        tabId,
        party,
        sync,
        { groups, joinGroupId, billId, intent },
        sent,
        live,
        unsent,
        false,
        marked,
        answered,
        closed,
      );
      lateSend = marked.answer;
      // Awaited before `finally` so `store.sending` stays set while the managers are read: a second
      // Send meanwhile cannot open the late-send window under the PIN dialog.
      if (typeof followUp === "object" && "approval" in followUp) {
        const { approval, answered: carried } = followUp;
        await this.host.askLateSendApproval(
          approval.lateSend,
          approval.pinError,
          (confirmed) => this.#sendDraft(detail, confirmed, carried, closed),
          () => visit === this.host.orderVisit && this.host.orderParty?.id === partyId,
        );
        return;
      }
    } finally {
      unsent();
      store.sending = false;
      if (marked.remove && live() && this.host.draftSync === sync) {
        if (
          store.editsLocked ||
          marked.changed() ||
          marked.remove.some((line) => !store.lines.includes(line))
        )
          this.host.errorKey = "table.draft_recount";
        else this.host.removeDraftLines(store, marked.remove);
      }
    }
    if (followUp === undefined) return;
    if (typeof followUp === "object" && "closedZone" in followUp) {
      if (!live() || this.host.hasLeftOrder(tabId, visit)) return;
      const { answered: carried, closedZone, submissionId } = followUp;
      const confirmation = { zoneId: closedZone.zoneId, submissionId };
      this.host.presentLateSend(
        closedZonePrompt(closedZone, sent, "send", (confirmed) =>
          this.#sendDraft(detail, joinedAgreement(lateSend, confirmed), carried, confirmation),
        ),
      );
      return;
    }
    if (typeof followUp === "object" && "lateSend" in followUp) {
      const { answered: carried, lateSend: asked } = followUp;
      this.#offerRest(
        askedPrompt(
          asked,
          "send",
          (confirmed) =>
            this.#sendDraft(detail, joinedAgreement(lateSend, confirmed), carried, closed),
          (listed) => this.host.removeDraftLines(store, listed),
        ),
        { ...detail, groups, sent },
        sent.filter((line) => !asked.listed.includes(line)),
      );
      return;
    }
    if (followUp === "mark-unsellable") {
      await this.host.menuOffers.markUnsellable(store);
      return;
    }
    if (followUp === "recheck-dead-ends") {
      this.host.orderScreen()?.refreshDraftRouting(store, sent);
      return;
    }
    const onSentTable = () =>
      this.host.activeTabId === tabId && this.host.activeTableId === tableId;
    if (followUp === "find-tab" && onSentTable()) {
      await this.host.retakePartyFromFloor();
      if (!live()) return;
      const now = this.host.tables.find((row) => row.id === tableId)?.party;
      if (billId !== undefined && now?.id === partyId && onSentTable())
        this.#followDraft(tabId, billId);
    } else if (typeof followUp === "object" && this.host.activeTabId === tabId) {
      await this.host.reloadTables();
      if (!live()) return;
      this.#followDraft(tabId, followUp.landedOn);
    }
    await this.host.loadTabLines();
    const read = this.host.orderParty === null ? null : await this.host.loadPartyBills();
    if (!live() || store.lineCount > 0 || draft === undefined) return;
    if (followUp === "find-tab" || this.host.activeTableId !== tableId) return;
    if (intent === "pay-and-send") {
      const bill = read?.bills?.find((row) => row.workingOrderId === tabId);
      if (this.host.hasLeftOrder(tabId, visit)) return;
      if (read?.bills === null) this.host.errorKey ??= "table.reread_failed";
      else if (bill && !paidOpenBill(bill, undefined, { dishes: true, unsent: false }))
        await this.host.openBillPaying("whole", this.host.payLinesOnScreen());
      return;
    }
    if (this.#placed?.billId === tabId && this.#placed.visit === visit) {
      if (this.host.orderVisit !== visit) return;
      this.#placed = undefined;
      if (this.host.activeTabId === tabId && this.returnAfterPlacement()) return;
    }
    // Leaving re-read the floor, where the table's still-to-pay figure comes from; staying reads
    // it here.
    if (!this.host.handheldMode) {
      this.host.returnToFloor();
      return;
    }
    const floorRead = await this.host.retakePartyFromFloor();
    if (
      !floorRead &&
      live() &&
      onSentTable() &&
      !this.host.hasLeftOrder(tabId, visit) &&
      this.host.errorKey === undefined
    )
      this.host.errorKey = "table.reread_failed";
  }

  draftRoutingRevision(store: WorkingOrderStore | null): number | null {
    const sync = this.host.draftSync;
    if (
      !this.host.draftReady ||
      sync === undefined ||
      store !== sync.store ||
      sync.saving ||
      sync.draftId === null ||
      sync.lineIds(sync.store.lines.map((_, index) => index)) === null
    )
      return null;
    return sync.revision;
  }

  async onCheckDeadEnds(event: Event): Promise<void> {
    event.preventDefault();
    const { sent, checkId } = (
      event as CustomEvent<{ sent: readonly OrderLine[]; checkId: number }>
    ).detail;
    const screen = event
      .composedPath()
      .find((node) => node instanceof HTMLElement && node.tagName === "TILL-TABLE-ORDER-SCREEN") as
      TillTableOrderScreen | undefined;
    if (screen === undefined) return;
    const sync = this.host.draftSync;
    const party = this.host.orderParty;
    if (sync === undefined || party === null) {
      screen.answerDeadEnds(sent, undefined, checkId);
      return;
    }
    const session = this.host.operatorSession;
    const api = this.host.api;
    const draftId = sync.draftId;
    const revision = sync.revision;
    const current = () =>
      session === this.host.operatorSession &&
      api === this.host.api &&
      sync === this.host.draftSync &&
      party.id === this.host.orderParty?.id &&
      screen.currentDeadEndsCheck(checkId) &&
      sync.draftId === draftId &&
      sync.revision === revision &&
      this.draftRoutingRevision(sync.store) === revision &&
      !sync.store.editsLocked;
    if (!current()) return;
    const request = limited(TABLE_REQUEST_LIMIT_MS);
    try {
      const positions = sent.map((line) => sync.store.lines.indexOf(line));
      const ids = positions.includes(-1) ? null : sync.lineIds(positions);
      if (ids === null || sync.draftId === null) return;
      const question = limited(3_000, request.signal);
      let answer: DeadEndAnswer | undefined;
      try {
        answer = await Promise.race([
          api.askDraftDeadEnds(party.id, sync.draftId, ids, { signal: question.signal }),
          pause(question.signal).then(() => undefined),
        ]);
      } finally {
        question.done();
      }
      if (answer === undefined) return;
      if (!current()) return;
      const byId = new Map(ids.map((id, index) => [id, index]));
      screen.answerDeadEnds(
        sent,
        {
          ...answer,
          deadEnds: answer.deadEnds.flatMap((row) => {
            const index = byId.get(row.key);
            return index === undefined ? [] : [{ ...row, key: String(index) }];
          }),
        },
        checkId,
      );
    } catch {
      // A check may have no answer; the submit still enforces station routing.
    } finally {
      request.done();
      if (session === this.host.operatorSession) screen.answerDeadEnds(sent, undefined, checkId);
    }
  }

  /**
   * Saves the draft, then sends the `sent` lines under the ids that save answered. A refused
   * submission stays in the draft. One that got no answer is sent again as it was; if none answers,
   * the draft is read again, because the server may have taken the lines.
   */
  async #submitDraft(
    tabId: string,
    party: TableParty,
    sync: DraftSync,
    submission: Pick<SubmitDraftDetail, "groups" | "joinGroupId" | "billId" | "intent">,
    sent: readonly OrderLine[],
    live: () => boolean,
    unsent: () => void,
    retried: boolean,
    marked: {
      answer: LateSend | undefined;
      changed: () => boolean;
      prompt: LateSendPrompt | undefined;
      collect: () => void;
    },
    answered?: AnsweredAllergy,
    closed?: { zoneId: string; submissionId: string },
  ): Promise<DraftFollowUp> {
    let lateSend = marked.answer;
    const { groups, joinGroupId, billId, intent } = submission;
    this.host.errorKey = undefined;
    const saving = limited(TABLE_REQUEST_LIMIT_MS);
    let submitted: SubmittedDraft;
    let carried: AnsweredAllergy | undefined;
    let submissionId = closed?.submissionId ?? crypto.randomUUID();
    try {
      const store = sync.store;
      let prompt = marked.prompt;
      const saved = await sync.flush(saving.signal);
      if (!live()) return;
      if (saved !== "saved") {
        if (
          saved !== "failed" &&
          isGroupGone({ code: saved.refused }) &&
          (await this.#recoverDraftTargets(sync, live))
        )
          return;
        if (saved !== "failed" && BILL_LEFT_REFUSALS.has(saved.refused)) return;
        if (saved === "failed" && this.host.leftBillDrafts.get(sync) === true) return;
        this.host.errorKey = saved === "failed" ? "table.error" : this.host.draftRefusal(saved);
        return;
      }
      const positions = sent.map((line) => sync.store.lines.indexOf(line));
      const ids = positions.includes(-1) ? null : sync.lineIds(positions);
      if (ids === null || sync.draftId === null) {
        await sync.load();
        if (!live()) return;
        this.host.errorKey = "table.draft_recount";
        return;
      }
      saving.done();
      let allergy;
      while (true) {
        if (prompt) {
          const marks = sent.map((line) => line.endedPeriod);
          marked.changed = () => sent.some((line, index) => line.endedPeriod !== marks[index]);
        }
        allergy = await this.host.tableAllergy.prepare(
          party.id,
          { kind: "draft", draftId: sync.draftId, lineIds: ids },
          live,
          answered,
          prompt && { prompt, count: newOrderItems(sent) },
        );
        if (!prompt) break;
        if (!live() || this.host.draftSync !== sync || !allergy) return;
        if (store.editsLocked || sent.some((line) => !store.lines.includes(line))) {
          this.host.tableAllergy.close(allergy.key);
          this.host.errorKey = "table.draft_recount";
          return;
        }
        if (!marked.changed()) {
          await prompt.agree();
          lateSend = marked.answer;
          marked.prompt = undefined;
          break;
        }
        const view = allergy.read();
        if (allergy.patch && view)
          answered = { patch: allergy.patch, revision: allergy.revision, dishes: dishesKey(view) };
        this.host.tableAllergy.close(allergy.key);
        marked.collect();
        prompt = marked.prompt;
      }
      unsent();
      if (allergy === null) return;
      const command: Omit<DraftSubmission, keyof AllergyCommand> = {
        expectedEdit: sync.expectedEdit!,
        ...this.host.menuOffers.closedTable.confirmation,
        dining: this.host.tableBillDining(sync.expectedEdit!.billId),
        ...(closed === undefined ? {} : { closedZoneId: closed.zoneId }),
        draftRevision: sync.revision,
        groups: draftSubmissionGroups(groups, ids),
        ...(intent === undefined ? {} : { intent }),
        ...(joinGroupId === undefined ? {} : { joinGroupId }),
        ...(billId === undefined ? {} : { billId }),
        ...(lateSend === undefined ? {} : { lateSend }),
      };
      const draftId = sync.draftId;
      const written = await this.host.tableAllergy.write(
        allergy,
        (packet, signal) => {
          submissionId = packet.submissionId;
          const read = allergy.read();
          carried =
            packet.allergy === undefined || read === undefined
              ? undefined
              : {
                  patch: packet.allergy,
                  revision: packet.expectedPartyRevision,
                  dishes: dishesKey(read),
                };
          return allergy.api.submitDraft(party.id, draftId, { ...command, ...packet }, { signal });
        },
        lateSend,
        submissionId,
        sync.store,
      );
      if (written === null) return;
      submitted = written.value;
    } catch (error) {
      if (!live()) return;
      const asked = lateSendAsked(error, sent);
      const kept = carried === undefined ? {} : { answered: carried };
      const zone = closedZoneQuestionOf(error);
      if (zone !== undefined) return { closedZone: zone, submissionId, ...kept };
      if (asked !== undefined) return { lateSend: asked, ...kept };
      const approval = lateSendApprovalAsked(error, lateSend);
      if (approval !== undefined) return { approval, ...kept };
      const reread = () => this.host.rereadAmounts(sync.billId, this.host.orderVisit);
      const checking = this.host.billDiscounts.ask(error, { counter: false, reread });
      if (checking) return void (await checking);
      if (isVersionRefusal(error)) {
        const outcome = await this.host.menuOffers.refreshRound(sync.store);
        if (!live()) return;
        if (outcome === "adopted" && !retried) {
          const given = carried ?? answered;
          // A menu version change reconsiders the dishes, never the people: an answer that ticked a
          // dish is asked again, while the guests and their allergies alone may be sent again.
          return this.#submitDraft(
            tabId,
            party,
            sync,
            submission,
            sent,
            live,
            this.host.tableAllergy.holdSend(sync.store),
            true,
            marked,
            given?.patch.ticks.length === 0 ? given : undefined,
            closed,
          );
        }
        if (outcome !== "confirming") this.host.errorKey = { code: "menu.version_changed" };
        return;
      }
      if (isNetworkFailure(error)) {
        await sync.load();
        if (!live()) return;
        this.host.errorKey = "table.round_unconfirmed";
        return "find-tab";
      }
      if (
        (isGroupGone(error) ||
          (isPartyOutOfDate(error) &&
            groups.some(
              (group) =>
                group.joinGroupId !== undefined ||
                group.afterGroupId !== undefined ||
                group.beforeGroupId !== undefined,
            ))) &&
        (await this.#recoverDraftTargets(sync, live))
      )
        return;
      if (isPartyOutOfDate(error)) {
        await this.host.onPartyOutOfDate(error, live);
        return;
      }
      const refusal = asRefusal(error);
      if (refusal?.refused === "station.no_replacement") return "recheck-dead-ends";
      if (refusal !== undefined && DRAFT_REFUSALS.has(refusal.refused)) {
        await sync.load();
        if (!live()) return;
        this.host.errorKey = draftRefusalError(refusal, true);
        return;
      }
      if (isGroupGone(error)) await this.host.loadTabLines();
      if (!live()) return;
      this.host.errorKey =
        billId !== undefined && refusal?.refused === "tab.not_open"
          ? { code: "tab.not_open" }
          : this.host.lineOrExcessError(error, "send");
      return refusal !== undefined && UNSELLABLE_LINE_REFUSALS.has(refusal.refused)
        ? "mark-unsellable"
        : undefined;
    } finally {
      unsent();
      saving.done();
    }
    this.host.notePartyRevision(party.id, submitted.revision);
    if (!live()) return;
    if (
      this.host.orderParty?.id === party.id &&
      (this.#lastSend?.partyId !== party.id || submitted.revision > this.#lastSend.revision)
    )
      this.#lastSend = { partyId: party.id, revision: submitted.revision };
    sync.submitted(submitted.draft, sent, submitted.edit);
    if (this.host.draftSync === sync && !sync.store.lineCount)
      this.host.menuOffers.closedTable.clear();
    if (submitted.invoice !== undefined) {
      this.host.setResult(submitted.invoice);
      this.host.showTicket(submitted.tabId, true, { surface: "table", cashChange: null });
      if (intent === "pay-and-send") return;
    }
    return submitted.tabId === tabId ? "read-tab" : { landedOn: submitted.tabId };
  }

  /** Moves the screen from the tab a draft was sent to onto the tab it went to, only while the
   * operator is still on the first; the floor has already been read after the send. */
  #followDraft(sentTo: string, landedOn: string): void {
    if (landedOn === sentTo || this.host.activeTabId !== sentTo) return;
    this.host.chooseBill(landedOn);
    this.host.rememberOrderParty();
  }
}
