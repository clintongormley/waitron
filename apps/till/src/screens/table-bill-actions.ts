import { moveDraft } from "./move-draft.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { CounterError } from "../state/counter-error.js";
import { billWriteError } from "../state/refusal-errors.js";
import { RELOCATION_REFUSALS } from "../state/table-refusals.js";
import { otherBillRefused } from "../state/table-action-checks.js";
import { t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { BillDiscountsController } from "../state/bill-discounts-controller.js";
import { checkWording } from "../state/discount-check-words.js";
import type { BillComposition, PartyComposition, Sent } from "../state/bill-windows.js";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type { CopiedBillQuestion } from "../state/copied-bill-question.js";
import type { ReadBills } from "../till-app-helpers.js";
import { expectedEditOf } from "../state/bill-edit.js";
import { isBillMoneyRefusal, isPaymentsReceived } from "../state/bill-payment.js";
import type { BillNotice } from "../state/reopened-bill.js";
import { writeWithClosedZone, type LateSendPrompt } from "../widgets/late-send-prompts.js";
import type { StringKey } from "../i18n/strings.js";
import { otherPartyRead, type SeatedRead } from "../widgets/table-targets.js";
import { movesEveryDish, writeDishMove } from "../widgets/move-dishes-request.js";
import type {
  MoveBillDetail,
  MoveDishesDetail,
  TableRelocationOpenDetail,
  TillTableOrderScreen,
} from "./till-table-order-screen.js";
import { billLabel, billToShow, shownBills } from "../state/bill-state.js";
import { carryRevisions, type CarriedRevision } from "../state/floor-today.js";
import type {
  TableState,
  TableParty,
  PartyBill,
  MergeInvoiceChoice,
  OriginalDiscounts,
  TableActionResult,
  MoveBillResult,
} from "../api/floor-api.js";
import type { BillBalance, TillSaleResult } from "../api/payments-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { mergeInvoiceChoice, mergeInvoiceQuestion } from "../state/merge-invoice.js";
import { askOriginalDiscounts } from "../state/original-discounts.js";
import type {
  BillQuestion,
  OwnBillsHold,
  RefreshList,
  SettlementDocument,
  TableRelocation,
} from "../state/till-app-types.js";
import type { TableBillConflicts } from "./table-bill-conflicts.js";

export interface TableBillActionsHost {
  readonly api: TillApi;
  readonly operatorSession: number;
  readonly orderParty: TableParty | null;
  readonly tables: TableState[];
  loadLinesAndBills(
    balance?: BillBalance,
    follow?: boolean,
    splitRead?: boolean,
  ): Promise<[boolean, ReadBills]>;
  refreshBillDraft(): Promise<void>;
  refreshAfterWrite(list: RefreshList, messageKey: StringKey): Promise<void>;
  readonly orderVisit: number;
  readonly partyBillsRead: number;
  readonly counterServiceZoneId: string;
  readonly isConnected: boolean;
  readonly tableOpening: boolean;
  readonly tabLines: readonly TabLine[];
  readonly billDiscounts: Pick<BillDiscountsController, "ask">;
  readonly copiedBills: Pick<CopiedBillQuestion, "refused">;
  activeTabId: string | undefined;
  activeTableId: string | undefined;
  billGone: BillNotice | null;
  errorKey: CounterError | undefined;
  floorCarried: ReadonlyMap<string, CarriedRevision>;
  billQuestion: BillQuestion | null;
  partyBills: PartyBill[];
  result: TillSaleResult | undefined;
  revealOtherDrafts: number;
  set billNameRefusal(value: { billId: string; name: string; message: string } | null);
  set guestsRefusal(value: { value: string; message: string } | null);
  set nameRefusal(value: { name: string; message: string } | null);
  askDifferentPeople(proceed: () => Promise<void>): Promise<boolean>;
  askStoredDeadEnds(
    billId: string,
    asked: { api: TillApi; expectedEdit: BillEditExpected | null; current: () => boolean },
    toZoneId?: string,
  ): Promise<boolean>;
  billChoiceEdit(billId: string): BillEditExpected | null;
  billComposition(billIds: string[]): BillComposition | null;
  billCompositionCurrent(asked: PartyComposition): boolean;
  billCompositionUnchanged(asked: PartyComposition): boolean;
  chooseBill(billId: string): void;
  excessOnBill(said: CounterError, error: unknown): CounterError;
  hasLeftOrder(orderId: string, visit: number): boolean;
  hasLeftParty(partyId: string | undefined, sent: Sent): boolean;
  leaveTable(): void;
  loadPartyBills(
    balance?: BillBalance,
    follow?: boolean,
    background?: boolean,
    splitRead?: boolean,
    retainOnFailure?: boolean,
  ): Promise<ReadBills>;
  loadTabLines(): Promise<boolean>;
  notePartyRevision(partyId: string, revision: number): void;
  onTableRefusal(error: unknown, live?: () => boolean): Promise<void>;
  onTableClosed(partyId: string, visit: number, sent: Sent): Promise<void>;
  ownBillsChange(run: (hold: OwnBillsHold) => Promise<void>): Promise<void>;
  presentLateSend(prompt: LateSendPrompt): void;
  recoverSettlingEdit(
    billId: string,
    error: unknown,
    surface: "table",
    current: () => boolean,
    returnTo?: string,
  ): Promise<boolean>;
  refreshFloor(): Promise<boolean>;
  reloadOrder(): Promise<void>;
  reloadTables(): Promise<void>;
  rememberOrderParty(): void;
  /** Rewrites the current entry's address to the table and bill shown. */
  writeTableAddress(): void;
  rereadAmounts(
    orderId: string,
    visit: number,
    balance?: BillBalance,
    readLines?: boolean,
  ): Promise<void>;
  savesOutFor(partyId: string | undefined): Promise<void>;
  sentNow(): Sent;
  printOwedReceipt(id: string): void;
  showTicket(
    workingOrderId: string,
    invoiceIssuedNow: boolean,
    settlement: SettlementDocument,
  ): void;
}

export class TableBillActions {
  constructor(
    private readonly host: TableBillActionsHost,
    private readonly conflicts: TableBillConflicts,
  ) {}

  async onMoveGuests(event: Event): Promise<void> {
    const { toTableId, prompt } = (event as CustomEvent<{ toTableId: string; prompt?: object }>)
      .detail;
    const party = this.host.orderParty;
    if (party === null) return;
    const sent = this.host.sentNow();
    this.host.errorKey = undefined;
    const asked = await (prompt === undefined
      ? this.#relocationEdits(
          this.host.partyBills.map((bill) => bill.workingOrderId),
          this.host.tables.find((table) => table.id === toTableId)?.party ?? null,
        )
      : this.#relocationPrompts.get(prompt));
    if (asked == null || !this.host.billCompositionUnchanged(asked.source)) return;
    const revisions = {
      expectedPartyRevision: asked.source.revisions.expectedPartyRevision!,
      ...otherPartyRead(asked.target, asked.source.partyId),
      expectedEdits: asked.expectedEdits,
    };
    const live = () =>
      this.host.api === asked.source.api &&
      this.host.operatorSession === asked.source.session &&
      !this.host.hasLeftParty(asked.source.partyId, asked.source.sent);
    let result: TableActionResult | undefined;
    try {
      result = await writeWithClosedZone(
        (closedZoneId) =>
          asked.source.api.moveGuests(party.id, toTableId, {
            ...revisions,
            ...(closedZoneId === undefined ? {} : { closedZoneId }),
          }),
        this.host.presentLateSend,
        () => live() && this.host.billCompositionUnchanged(asked.source),
      );
    } catch (error) {
      if (!live()) return;
      if (!this.conflicts.offerBillEditConflicts(error, asked.source, asked))
        await this.#onRelocationRefusal(error, live);
      return;
    }
    if (result === undefined || !live()) return;
    this.host.floorCarried = carryRevisions(this.host.floorCarried, result.zoneRevisions);
    await this.host.refreshBillDraft();
    if (!live()) return;
    await this.host.reloadTables();
    if (!live()) return;
    this.host.activeTableId = toTableId;
    this.host.rememberOrderParty();
    await this.#followActionBills(result.billIds, sent);
    if (!live()) return;
    this.host.writeTableAddress();
  }

  /** After this till's Move guests or Join, the screen keeps its bill while the answer's `billIds`
   * hold it, and reads lines and bills together; otherwise it reads the party's bills first and
   * shows {@link billToShow}'s choice, else the answer's first bill. */
  async #followActionBills(billIds: readonly string[], sent: Sent): Promise<void> {
    const followed = this.host.orderParty?.id;
    const kept = this.host.activeTabId;
    this.host.billGone = null;
    if (kept !== undefined && billIds.includes(kept)) {
      await this.host.loadLinesAndBills();
      return;
    }
    const { bills: read } = await this.host.loadPartyBills(undefined, false);
    if (this.host.hasLeftParty(followed, sent)) return;
    this.host.chooseBill(billToShow(kept, read ?? []) ?? billIds[0]);
    await this.host.loadLinesAndBills();
  }

  async onMoveBill(event: Event, hold?: OwnBillsHold): Promise<void> {
    const { to, prompt } = (event as CustomEvent<MoveBillDetail>).detail;
    const billId = this.host.activeTabId;
    const party = this.host.orderParty;
    if (billId === undefined || party === null) return;
    const visit = this.host.orderVisit;
    this.host.errorKey = undefined;
    const toTable = "tableId" in to;
    const bills = shownBills(this.host.partyBills);
    const paid = bills.some((bill) => bill.workingOrderId === billId && bill.status === "settled");
    let last = bills.every((bill) => bill.workingOrderId === billId);
    const asked = await (prompt === undefined
      ? this.#relocationEdits([billId], toTable ? to.seated : null)
      : this.#relocationPrompts.get(prompt));
    if (asked == null || !this.host.billCompositionUnchanged(asked.source)) return;
    const revisions = {
      ...asked.source.revisions,
      ...(toTable ? otherPartyRead(asked.target, asked.source.partyId) : {}),
      expectedEdits: asked.expectedEdits,
    };
    const live = () => this.host.billCompositionCurrent(asked.source);
    let result: MoveBillResult | undefined;
    let unanswered = false;
    const confirmation = {};
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const zoneId = toTable
          ? this.host.tables.find((table) => table.id === to.tableId)?.zoneId
          : this.host.counterServiceZoneId;
        hold?.release();
        const proceed = await (
          paid
            ? Promise.resolve(true)
            : this.host.askStoredDeadEnds(
                billId,
                {
                  api: asked.source.api,
                  expectedEdit: asked.source.expectedEdits.find((edit) => edit.billId === billId)!,
                  current: () => this.host.billCompositionUnchanged(asked.source),
                },
                zoneId || undefined,
              )
        ).finally(() => hold?.take());
        if (!proceed) return;
        if (!this.host.billCompositionUnchanged(asked.source)) return;
        const target = toTable
          ? { tableId: to.tableId }
          : { counter: { zoneId: paid ? null : this.host.counterServiceZoneId || null } };
        result = await writeWithClosedZone(
          (closedZoneId) =>
            asked.source.api.moveBill(billId, target, {
              ...revisions,
              ...(closedZoneId === undefined ? {} : { closedZoneId }),
            }),
          this.host.presentLateSend,
          () => this.host.billCompositionUnchanged(asked.source),
          confirmation,
        );
        break;
      } catch (error) {
        if (!live()) return;
        if (
          attempt === 0 &&
          (error as { code?: string } | undefined)?.code === "station.no_replacement"
        )
          continue;
        if (paid && isNetworkFailure(error)) {
          unanswered = true;
          break;
        }
        const checking = this.host.billDiscounts.ask(error, {
          counter: false,
          wording: checkWording("move_bill"),
          reread: () => this.host.loadLinesAndBills(),
        });
        if (checking) return void (await checking);
        if (!this.conflicts.offerBillEditConflicts(error, asked.source, asked))
          await this.#onRelocationRefusal(error, live);
        return;
      }
    }
    if ((result === undefined && !unanswered) || !live()) return;
    if (paid) {
      const after = unanswered ? "" : "_after_move";
      void this.host.refreshAfterWrite("waiting", `refresh.waiting${after}`);
      void this.host.refreshAfterWrite("held", `refresh.held${after}`);
    }
    if (unanswered) {
      const { bills: read } = await this.host.loadPartyBills(undefined, false, false, false, true);
      if (!live()) return;
      if (read === null || read.some((bill) => bill.workingOrderId === billId)) {
        this.host.errorKey = read === null ? "adjust.unconfirmed_unread" : "adjust.unconfirmed";
        await this.host.refreshBillDraft();
        return;
      }
      last = shownBills(read).length === 0;
    }
    // The box finishes the table when its last bill, paid, has gone.
    if (paid && last) {
      await this.host.onTableClosed(asked.source.partyId, asked.source.visit, asked.source.sent);
      return;
    }
    await this.host.refreshBillDraft();
    if (!live()) return;
    if (!toTable && !paid) void this.host.refreshAfterWrite("held", "refresh.held_after_move");
    const floorRead = await this.host.refreshFloor();
    if (!live() || this.host.hasLeftOrder(billId, visit)) return;
    if (floorRead) this.host.rememberOrderParty();
    const known = this.host.partyBills;
    const { bills: read } = await this.host.loadPartyBills(undefined, false);
    if (this.host.hasLeftOrder(billId, visit)) return;
    // D11 rule 2: the rule's choice among the bills left, else back to the floor.
    const next = billToShow(
      undefined,
      (read ?? known).filter((bill) => bill.workingOrderId !== billId),
    );
    this.host.billGone = null;
    if (next === undefined) this.host.leaveTable();
    else this.host.chooseBill(next);
    if (next !== undefined) await this.host.loadTabLines();
  }

  async onJoinTables(event: Event): Promise<void> {
    const screen = event
      .composedPath()
      .find(
        (node): node is TillTableOrderScreen =>
          node instanceof HTMLElement && node.localName === "till-table-order-screen",
      );
    const { tableId, prompt } = (event as CustomEvent<{ tableId: string; prompt?: object }>).detail;
    const party = this.host.orderParty;
    if (party === null) return;
    const sent = this.host.sentNow();
    this.host.errorKey = undefined;
    const asked = await (prompt === undefined
      ? this.#relocationEdits(
          this.host.partyBills.map((bill) => bill.workingOrderId),
          this.host.tables.find((table) => table.id === tableId)?.party ?? null,
        )
      : this.#relocationPrompts.get(prompt));
    if (asked == null || !this.host.billCompositionUnchanged(asked.source)) return;
    const revisions = {
      expectedPartyRevision: asked.source.revisions.expectedPartyRevision!,
      ...otherPartyRead(asked.target, asked.source.partyId),
      expectedEdits: asked.expectedEdits,
    };
    const live = () =>
      this.host.api === asked.source.api &&
      this.host.operatorSession === asked.source.session &&
      !this.host.hasLeftParty(asked.source.partyId, asked.source.sent);
    let result: TableActionResult;
    try {
      result = await asked.source.api.joinTables(party.id, tableId, revisions);
    } catch (error) {
      if (!live()) return;
      if (!this.conflicts.offerBillEditConflicts(error, asked.source, asked))
        await this.#onRelocationRefusal(error, live);
      return;
    }
    if (!live()) return;
    const target = this.host.tables.find((t) => t.id === tableId)?.party;
    screen?.joinWarnings.joined(
      asked.source.api,
      tableId,
      party,
      target,
      () => screen.isConnected && live(),
    );
    await this.host.refreshBillDraft();
    if (!live()) return;
    await this.host.reloadTables();
    this.host.rememberOrderParty();
    await this.#followActionBills(result.billIds, sent);
  }

  /** A refusal of the name itself goes back to the screen's field, unless the waiter has left the
   * party since; any other is said on the banner. */
  async onNameParty(event: Event): Promise<void> {
    const { name } = (event as CustomEvent<{ name: string | null }>).detail;
    const party = this.host.orderParty;
    if (party === null) return;
    const visit = this.host.orderVisit;
    this.host.errorKey = undefined;
    this.host.nameRefusal = null;
    try {
      const named = await this.host.api.setPartyName(party.id, name, party.revision);
      this.host.notePartyRevision(party.id, named.revision);
    } catch (error) {
      const refused = error as { code?: string; field?: string } | undefined;
      if (refused?.code === "management.request_invalid" && refused.field === "name") {
        if (visit === this.host.orderVisit && this.host.orderParty?.id === party.id)
          this.host.nameRefusal = { name: name ?? "", message: t("table.name_too_long") };
        return;
      }
      await this.host.onTableRefusal(error);
      return;
    }
    await this.host.reloadOrder();
  }

  /** Sent with the party the screen shows, never the bill's own `partyId`: a paid bill a merged
   * party left behind still names the closed party. */
  async onNameBill(event: Event): Promise<void> {
    const { billId, name } = (event as CustomEvent<{ billId: string; name: string | null }>).detail;
    const party = this.host.orderParty;
    if (party === null) return;
    const visit = this.host.orderVisit;
    const live = () => visit === this.host.orderVisit && this.host.orderParty?.id === party.id;
    this.host.errorKey = undefined;
    this.host.billNameRefusal = null;
    const expectedEdit = this.host.billChoiceEdit(billId);
    if (expectedEdit === null) return;
    try {
      const named = await this.host.api.setBillName(billId, name, {
        expectedPartyRevision: party.revision,
        partyId: party.id,
        expectedEdit,
      });
      this.host.notePartyRevision(party.id, named.revision);
    } catch (error) {
      if (!live()) return;
      const refused = error as
        { code?: string; field?: string; ownerName?: string | null } | undefined;
      const code = refused?.code;
      const billRefusal =
        (code === "management.request_invalid" && refused?.field === "name") ||
        code === "draft.taken_over" ||
        code === "draft.out_of_date" ||
        code === "tab.not_open";
      if (!billRefusal) {
        await this.host.onTableRefusal(error, live);
        return;
      }
      // Said only against the bill it was sent for: the waiter may have moved to another bill of
      // the party while it was on its way. A bill that is gone leaves the party's list whichever
      // bill is shown.
      const onBill = () => live() && this.host.activeTabId === billId;
      if (code === "tab.not_open") {
        if (onBill()) this.host.errorKey = "table.bill_name_not_open";
        await this.host.loadPartyBills();
        return;
      }
      if (!onBill()) return;
      if (code === "management.request_invalid")
        this.host.billNameRefusal = { billId, name: name ?? "", message: t("table.name_too_long") };
      else {
        this.host.errorKey =
          code === "draft.taken_over"
            ? { billNameTakenOver: refused?.ownerName ?? "" }
            : { code: "draft.out_of_date" };
        await this.host.refreshBillDraft();
        if (onBill() && code === "draft.taken_over") this.host.revealOtherDrafts += 1;
      }
      return;
    }
    if (live()) await this.host.loadPartyBills();
  }

  /** A refusal of the count itself goes back to the screen's field, unless the waiter has left the
   * party since; any other is said on the banner. */
  async onGuestsParty(event: Event): Promise<void> {
    const { guestCount } = (event as CustomEvent<{ guestCount: number | null }>).detail;
    const party = this.host.orderParty;
    if (party === null) return;
    const visit = this.host.orderVisit;
    this.host.errorKey = undefined;
    this.host.guestsRefusal = null;
    try {
      const counted = await this.host.api.setPartyGuestCount(party.id, guestCount, party.revision);
      this.host.notePartyRevision(party.id, counted.revision);
    } catch (error) {
      const refused = error as { code?: string; field?: string } | undefined;
      if (refused?.code === "management.request_invalid" && refused.field === "guestCount") {
        if (visit === this.host.orderVisit && this.host.orderParty?.id === party.id)
          this.host.guestsRefusal = {
            value: guestCount === null ? "" : String(guestCount),
            message: t("seat.guest_count_invalid"),
          };
        return;
      }
      await this.host.onTableRefusal(error);
      return;
    }
    await this.host.reloadOrder();
  }

  /** `service_zone.mode_incompatible`'s own words are about a table; between two bills it means
   * the two are served in different ways. */
  async #onBillPairRefusal(error: unknown, cause: "move" | "merge" = "move"): Promise<void> {
    const code = (error as { code?: string } | undefined)?.code;
    if (code === "service_zone.mode_incompatible")
      this.host.errorKey = "table.bills_served_differently";
    else if (code === "draft.out_of_date" || code === "draft.taken_over")
      this.host.errorKey = { code };
    else if (cause === "merge" && code === "tab.not_open") this.host.errorKey = { code };
    else if (isBillMoneyRefusal(error)) await this.#onBillMoneyRefusal(error, cause);
    else await this.host.onTableRefusal(error);
  }

  /** {@link #onBillPairRefusal}, its words led by the other bill the refusal names, if any. */
  async #namedPairRefusal(
    error: unknown,
    asked: BillComposition,
    cause?: "move" | "merge",
  ): Promise<void> {
    const named = otherBillRefused(error, asked.billId, this.host.partyBills);
    await this.#onBillPairRefusal(error, cause);
    if (this.host.billCompositionCurrent(asked))
      this.#nameRefusedBill((error as { code?: string } | undefined)?.code, named);
  }

  #nameRefusedBill(code: string | undefined, bill: string | undefined): void {
    const said = this.host.errorKey;
    if (bill !== undefined && typeof said === "object" && "code" in said && said.code === code)
      this.host.errorKey = { ...said, bill };
  }

  async #onBillMoneyRefusal(error: unknown, cause: "move" | "merge" = "move"): Promise<void> {
    this.host.errorKey = this.host.excessOnBill(billWriteError(error, cause), error);
    const billId = this.host.activeTabId;
    if (billId !== undefined)
      await this.host.rereadAmounts(billId, this.host.orderVisit, undefined, false);
  }

  async #onRelocationRefusal(error: unknown, live: () => boolean): Promise<void> {
    if (!live()) return;
    const code = (error as { code?: string } | undefined)?.code;
    if (code !== undefined && RELOCATION_REFUSALS.has(code)) this.host.errorKey = { code };
    else await this.host.onTableRefusal(error, live);
    if (live()) await this.host.refreshBillDraft();
  }

  readonly #relocationPrompts = new WeakMap<object, Promise<TableRelocation | null>>();

  async onRelocationOpen(event: CustomEvent<TableRelocationOpenDetail>): Promise<void> {
    event.preventDefault();
    const { verb, table, prompt, ready, refused } = event.detail;
    const ids =
      verb === "move-bill" || verb === "move-dishes"
        ? this.host.activeTabId === undefined
          ? []
          : [this.host.activeTabId]
        : this.host.partyBills.map((bill) => bill.workingOrderId);
    const pending = this.#relocationEdits(
      ids,
      table?.party ?? null,
      refused,
      verb === "move-bill" ? "table.move_bill_destination_unreadable" : undefined,
    );
    this.#relocationPrompts.set(prompt, pending);
    const asked = await pending;
    if (asked !== null && this.host.billCompositionUnchanged(asked.source)) ready();
  }

  async #relocationEdits(
    sourceIds: string[],
    target: SeatedRead = null,
    refused?: (message: string) => void,
    readRefusal: StringKey = "table.reread_failed",
  ): Promise<TableRelocation | null> {
    const source = this.host.billComposition(sourceIds);
    if (source === null) return null;
    let destination: BillEditExpected[] = [];
    if (target !== undefined && target !== null && target.id !== source.partyId) {
      try {
        await this.host.savesOutFor(target.id);
        if (!this.host.billCompositionUnchanged(source)) return null;
        const snapshot = await source.api.listDrafts(target.id);
        destination = snapshot.billEdits.map(expectedEditOf);
      } catch {
        if (this.host.billCompositionCurrent(source)) {
          if (refused) refused(t(readRefusal));
          else this.host.errorKey = "table.reread_failed";
        }
        return null;
      }
    }
    if (!this.host.billCompositionUnchanged(source)) return null;
    const expectedEdits = [...source.expectedEdits, ...destination].sort((a, b) =>
      a.billId < b.billId ? -1 : a.billId > b.billId ? 1 : 0,
    );
    if (new Set(expectedEdits.map((edit) => edit.billId)).size !== expectedEdits.length) {
      if (refused) refused(codeMessage("draft.out_of_date"));
      else this.host.errorKey = { code: "draft.out_of_date" };
      return null;
    }
    return { source, destination, expectedEdits, target };
  }

  /** An answer to a question merges again with `confirmed`, the composition the question was asked
   * at, so a party changed since is refused `party.out_of_date` by the box rather than merged. */
  async onMergeBills(
    event: Event,
    confirmed?: BillComposition,
    choice?: MergeInvoiceChoice,
    originalDiscounts?: OriginalDiscounts,
  ): Promise<void> {
    const { fromBillId } = (event as CustomEvent<{ fromBillId: string }>).detail;
    if (this.host.activeTabId === undefined) return;
    this.host.errorKey = undefined;
    const asked = confirmed ?? this.host.billComposition([this.host.activeTabId, fromBillId]);
    if (asked === null) return;
    if (confirmed === undefined && this.#askMergeInvoice(event, asked, this.host.partyBills))
      return;
    const revisions = { ...asked.revisions, expectedEdits: asked.expectedEdits };
    try {
      let answer;
      if (originalDiscounts !== undefined)
        answer = await asked.api.mergeBills(
          asked.billId,
          fromBillId,
          revisions,
          choice,
          originalDiscounts,
        );
      else if (choice === undefined)
        answer = await asked.api.mergeBills(asked.billId, fromBillId, revisions);
      else answer = await asked.api.mergeBills(asked.billId, fromBillId, revisions, choice);
      if (answer?.invoice) {
        if (!this.host.billCompositionCurrent(asked))
          return this.host.printOwedReceipt(asked.billId);
        this.host.result = answer.invoice;
        this.host.showTicket(asked.billId, true, { surface: "table", cashChange: null });
      }
    } catch (error) {
      if (!this.host.billCompositionCurrent(asked)) return;
      if (this.host.copiedBills.refused(error, asked.billId)) return;
      if (this.conflicts.offerBillEditConflicts(error, asked)) return;
      const asking = askOriginalDiscounts(this.host, error, {
        verb: "merge",
        read: async () => (await this.host.loadPartyBills()).bills,
        current: () => this.host.billCompositionCurrent(asked),
        resend: (answer) =>
          this.host.ownBillsChange(() => this.onMergeBills(event, asked, choice, answer)),
      });
      if (await asking) return;
      if ((error as { code?: string } | undefined)?.code === "bill.merge_invoice_choice_required") {
        const read = await this.host.loadPartyBills();
        if (!this.host.billCompositionCurrent(asked)) return;
        if (read.bills === null || !this.#askMergeInvoice(event, asked, read.bills))
          this.host.errorKey = { code: "bill.merge_invoice_choice_required" };
      } else if (isPaymentsReceived(error)) {
        const bill = this.host.partyBills.find((row) => row.workingOrderId === fromBillId);
        this.host.errorKey = {
          code: "bill.payments_received",
          ...(bill === undefined ? {} : { bill: billLabel(bill) }),
        };
        await this.host.loadPartyBills();
      } else if (
        !(await this.host.recoverSettlingEdit(asked.billId, error, "table", () =>
          this.host.billCompositionCurrent(asked),
        ))
      )
        await this.#namedPairRefusal(error, asked, "merge");
      if (this.host.billCompositionCurrent(asked)) await this.host.refreshBillDraft();
      return;
    }
    if (!this.host.billCompositionCurrent(asked)) return;
    await this.host.reloadOrder();
    if (this.host.billCompositionCurrent(asked)) await this.host.refreshBillDraft();
  }

  /** Close this bill on the bill on screen, then show the bill {@link billToShow} picks, if any. The
   * table stays seated: only Finish table frees it (owner, 2 Dec). A failed bills read after the
   * close keeps the list last read, less the closed bill, and says the table could not be read. */
  async onCloseBill(event: Event): Promise<void> {
    const billId = (event as CustomEvent<{ workingOrderId: string }>).detail.workingOrderId;
    if (billId !== this.host.activeTabId) return;
    await this.host.ownBillsChange(async () => {
      this.host.errorKey = undefined;
      const asked = this.host.billComposition([billId]);
      if (asked === null || !this.host.billCompositionUnchanged(asked)) return;
      try {
        await asked.api.closeBill(billId, {
          ...asked.revisions,
          expectedEdits: asked.expectedEdits,
        });
      } catch (error) {
        if (!this.host.billCompositionCurrent(asked)) return;
        if (
          this.host.copiedBills.refused(error, billId) ||
          this.conflicts.offerBillEditConflicts(error, asked)
        )
          return;
        const code = (error as { code?: string } | undefined)?.code;
        if (code === "bill.not_empty" || code === "bill.last_bill") {
          this.host.errorKey = { code };
          await this.host.loadLinesAndBills();
        } else if (isPaymentsReceived(error)) {
          this.host.errorKey = "table.close_bill_paid";
          await this.host.loadLinesAndBills();
        } else await this.#namedPairRefusal(error, asked);
        return;
      }
      if (!this.host.billCompositionCurrent(asked)) return;
      const remaining = this.host.partyBills.filter((bill) => bill.workingOrderId !== billId);
      const { read, bills } = await this.host.loadPartyBills(undefined, false);
      if (!this.host.billCompositionCurrent(asked)) return;
      if (bills === null && read === this.host.partyBillsRead) {
        this.host.partyBills = remaining;
        this.host.errorKey = "table.reread_failed";
      }
      const next = billToShow(undefined, bills ?? remaining);
      if (next !== undefined) this.host.chooseBill(next);
      else this.host.activeTabId = undefined;
      await this.host.loadTabLines();
      void this.host.refreshFloor();
    });
  }

  /** Opens the full-invoice question merging the event's bill into the one on screen raises in
   * `bills`, if it raises one; an answer merges again, sending the choice built from `bills`. */
  #askMergeInvoice(event: Event, asked: BillComposition, bills: readonly PartyBill[]): boolean {
    const { fromBillId } = (event as CustomEvent<{ fromBillId: string }>).detail;
    const question = mergeInvoiceQuestion(bills, asked.billId, fromBillId);
    if (question === null) return false;
    this.host.billQuestion = {
      kind: "merge",
      question,
      answer: async (keep) => {
        if (!this.host.billCompositionCurrent(asked)) return;
        await this.host.ownBillsChange(() =>
          this.onMergeBills(event, asked, mergeInvoiceChoice(question, keep)),
        );
      },
    };
    return true;
  }

  async answerBillQuestion(keep: "into" | "from" | OriginalDiscounts | null): Promise<void> {
    const pending = this.host.billQuestion;
    this.host.billQuestion = null;
    if (pending?.kind === "original-discounts") {
      if (keep === "keep" || keep === "discard") await pending.answer(keep);
      else pending.cancel();
    } else if (pending != null && (keep === "into" || keep === "from")) await pending.answer(keep);
  }

  async onMoveDishesOpen(event: Event): Promise<void> {
    event.preventDefault();
    const { ready } = (event as CustomEvent<{ ready: () => void }>).detail;
    const billId = this.host.activeTabId;
    const api = this.host.api;
    const session = this.host.operatorSession;
    const visit = this.host.orderVisit;
    const current = () =>
      this.host.isConnected &&
      !this.host.tableOpening &&
      api === this.host.api &&
      session === this.host.operatorSession &&
      billId === this.host.activeTabId &&
      visit === this.host.orderVisit;
    if (billId === undefined || !current()) return;
    let read = await this.host.loadPartyBills(undefined, true, false, false, true);
    let balanced = await read.balance;
    if (!current()) return;
    if (read.read !== this.host.partyBillsRead) {
      read = await this.host.loadPartyBills(undefined, true, false, false, true);
      balanced = await read.balance;
    }
    if (!current() || read.read !== this.host.partyBillsRead) return;
    if (read.bills === null || balanced !== true) {
      this.host.errorKey = "table.reread_failed";
      return;
    }
    if (this.host.errorKey === "table.reread_failed") this.host.errorKey = undefined;
    ready();
  }

  async onMoveDishes(
    event: Event,
    confirmed?: BillComposition,
    choice?: MergeInvoiceChoice,
    originalDiscounts?: OriginalDiscounts,
  ): Promise<void> {
    const detail = (event as CustomEvent<MoveDishesDetail>).detail;
    const { lineIds, toBillId, review } = detail;
    if (this.host.activeTabId === undefined || (detail.draftLines ?? lineIds).length === 0) return;
    const relocation =
      detail.toTableId === undefined ? undefined : await this.#relocationPrompts.get(detail.prompt);
    if (detail.toTableId !== undefined && relocation == null) return;
    const asked =
      confirmed ??
      relocation?.source ??
      this.host.billComposition(
        toBillId === null ? [this.host.activeTabId] : [this.host.activeTabId, toBillId],
      );
    if (asked === null || !this.host.billCompositionUnchanged(asked)) return;
    if (detail.draftLines)
      return moveDraft(
        this.host,
        this.conflicts,
        asked,
        detail.draftLines,
        detail,
        relocation ?? undefined,
      );
    if (
      confirmed === undefined &&
      detail.part === undefined &&
      this.#movesEveryDish(lineIds) &&
      this.#askMoveInvoice(event, asked, this.host.partyBills)
    )
      return;
    if (
      confirmed === undefined &&
      (await this.host.askDifferentPeople(() =>
        this.host.ownBillsChange(() => this.onMoveDishes(event, asked)),
      ))
    )
      return;
    if (!this.host.billCompositionUnchanged(asked)) return;
    this.host.errorKey = undefined;
    try {
      const moved = await writeDishMove(
        asked,
        detail,
        relocation,
        choice,
        {
          show: this.host.presentLateSend,
          current: () => this.host.billCompositionUnchanged(asked),
        },
        originalDiscounts,
      );
      if (moved === undefined) return;
      const showing = this.host.billCompositionCurrent(asked);
      if (moved.destinationInvoice && (moved.invoice || !showing))
        this.host.printOwedReceipt(moved.billId);
      if (!showing) {
        if (moved.invoice) this.host.printOwedReceipt(asked.billId);
        return;
      }
      if (toBillId === null && relocation == null) this.host.chooseBill(moved.billId);
      const invoice = moved.invoice ?? moved.destinationInvoice;
      if (invoice !== undefined) {
        this.host.result = invoice;
        this.host.showTicket(moved.invoice ? asked.billId : moved.billId, true, {
          surface: "table",
          cashChange: null,
          returnTo: moved.invoice ? undefined : asked.billId,
        });
      }
    } catch (error) {
      if (!this.host.billCompositionCurrent(asked)) return;
      if (this.host.copiedBills.refused(error, asked.billId)) return;
      const checking = this.host.billDiscounts.ask(error, {
        counter: false,
        wording: checkWording("move"),
        reread: () => this.host.loadLinesAndBills(),
        closed: () => review && this.conflicts.resumeMove(asked, review),
      });
      if (checking) return void (await checking);
      if (this.conflicts.offerBillEditConflicts(error, asked, relocation ?? undefined, review))
        return;
      const asking = askOriginalDiscounts(this.host, error, {
        verb: "move",
        read: async () => (await this.host.loadLinesAndBills())[1].bills,
        current: () => this.host.billCompositionCurrent(asked),
        resend: (answer) =>
          this.host.ownBillsChange(() => this.onMoveDishes(event, asked, choice, answer)),
        cancel: () => review?.(),
      });
      if (await asking) return;
      if ((error as { code?: string } | undefined)?.code === "bill.merge_invoice_choice_required") {
        // A refusal without a choice can identify an emptied bill the till could not infer from frozen set menus.
        const [, read] = await this.host.loadLinesAndBills();
        if (!this.host.billCompositionCurrent(asked)) return;
        if (
          read.bills === null ||
          (choice !== undefined && !this.#movesEveryDish(lineIds)) ||
          !this.#askMoveInvoice(event, asked, read.bills)
        )
          this.host.errorKey = "table.move_invoice_changed";
        if (this.host.billCompositionCurrent(asked)) await this.host.refreshBillDraft();
        return;
      }
      const current = () =>
        this.host.billCompositionCurrent(asked) &&
        !this.host.hasLeftOrder(asked.billId, asked.visit);
      if (await this.host.recoverSettlingEdit(asked.billId, error, "table", current)) {
        if (toBillId !== null) this.host.printOwedReceipt(toBillId);
        return;
      }
      if (
        toBillId !== null &&
        current() &&
        (await this.host.recoverSettlingEdit(toBillId, error, "table", current, asked.billId))
      )
        return;
      const code = (error as { code?: string } | undefined)?.code;
      if (code === "tab.line_not_found" || code === "tab.not_open") {
        await this.host.loadLinesAndBills();
        // The read may have moved the screen off a bill that has gone; a bill the waiter chose
        // meanwhile clears what the screen said.
        if (
          this.host.api === asked.api &&
          !this.host.hasLeftParty(asked.partyId, asked.sent) &&
          (this.host.activeTabId === asked.billId || this.host.billGone !== null)
        )
          this.host.errorKey =
            code === "tab.line_not_found" ? "table.move_dish_gone" : "table.move_bill_gone";
      } else {
        const named = otherBillRefused(error, asked.billId, this.host.partyBills);
        if (relocation == null || isBillMoneyRefusal(error)) await this.#onBillPairRefusal(error);
        else await this.host.onTableRefusal(error, () => this.host.billCompositionCurrent(asked));
        if (this.host.billCompositionCurrent(asked)) this.#nameRefusedBill(code, named);
      }
      if (this.host.billCompositionCurrent(asked)) await this.host.refreshBillDraft();
      return;
    }
    await this.host.reloadOrder();
    if (this.host.billCompositionCurrent(asked)) await this.host.refreshBillDraft();
  }

  #movesEveryDish(lineIds: readonly string[]): boolean {
    const bill = this.host.partyBills.find((bill) => bill.workingOrderId === this.host.activeTabId);
    return movesEveryDish(lineIds, this.host.tabLines, bill?.setMenus);
  }

  /** Opens the full-invoice question moving every dish of the bill on screen raises in `bills`, if
   * it raises one; an answer moves again, sending the choice built from `bills`. */
  #askMoveInvoice(event: Event, asked: BillComposition, bills: readonly PartyBill[]): boolean {
    const { toBillId } = (event as CustomEvent<MoveDishesDetail>).detail;
    const question = mergeInvoiceQuestion(bills, toBillId, asked.billId);
    if (question === null) return false;
    this.host.billQuestion = {
      kind: "move",
      question,
      answer: async (keep) => {
        if (!this.host.billCompositionCurrent(asked)) return;
        await this.host.ownBillsChange(() =>
          this.onMoveDishes(event, asked, mergeInvoiceChoice(question, keep)),
        );
      },
    };
    return true;
  }
}
