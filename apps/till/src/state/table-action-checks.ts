import { isNetworkFailure } from "../api/client.js";
import type { BillRevisions, PartyBill, TableParty } from "../api/floor-api.js";
import type { CurrentOrders } from "../api/kitchen-api.js";
import type { BillEditExpected, GroupCommand } from "../api/order-types.js";
import type { BillParty } from "../api/payments-api.js";
import type { PrintBill, PrintBillHost } from "../screens/print-bill.js";
import type { TableBillActionsHost } from "../screens/table-bill-actions.js";
import type { TableBillConflictsHost } from "../screens/table-bill-conflicts.js";
import type { CancelCreditHost } from "../screens/cancel-credit.js";
import { t } from "../i18n/t.js";
import { billLabel } from "./bill-state.js";
import type { BillComposition, PartyComposition, Sent } from "./bill-windows.js";
import type { CounterError } from "./counter-error.js";
import type { FloorJobSettled } from "./floor-job-actions.js";
import { describePartyChange, partyOf } from "./party-change.js";
import { isPartyOutOfDate, refusedBillIn, tableWriteError } from "./refusal-errors.js";
import { tableBillRequests } from "./table-bill-request.js";
import { DESTINATION_REFUSALS } from "./table-refusals.js";
import type { TableBillNavigationHost } from "./till-table-bill-navigation.js";

/** The bill a refusal in `DESTINATION_REFUSALS` names, when that is not `onScreen`: its label when
 * it is in `bills`, "Another bill" when it is not. The code's own words speak of "this order", and
 * those read as the bill on screen. */
export function otherBillRefused(
  error: unknown,
  onScreen: string | undefined,
  bills: readonly PartyBill[],
): string | undefined {
  const { code, workingOrderId } = (error ?? {}) as { code?: unknown; workingOrderId?: unknown };
  if (
    typeof workingOrderId !== "string" ||
    workingOrderId === onScreen ||
    typeof code !== "string" ||
    !DESTINATION_REFUSALS.has(code)
  )
    return undefined;
  const bill = bills.find((each) => each.workingOrderId === workingOrderId);
  return bill === undefined ? t("table.sent_other_bill") : billLabel(bill);
}

type Actions = Pick<
  PrintBillHost & TableBillActionsHost & TableBillConflictsHost & CancelCreditHost,
  | "api"
  | "orderParty"
  | "activeTabId"
  | "operatorSession"
  | "orderVisit"
  | "tableOfferRequest"
  | "tables"
  | "tableMenuActive"
  | "reloadOrder"
  | "reloadTables"
  | "errorKey"
  | "isConnected"
  | "partyBills"
  | "refreshFloor"
  | "orderScreenShown"
  | "retakePartyFromFloor"
  | "loadTabLines"
  | "leaveTable"
  | "resend"
>;

interface Host {
  readonly shownOnVisit: number;
  readonly tableOpensPending: number;
  readonly currentOrders: CurrentOrders | null;
  groupCommandBusy: boolean;
  forgetParty(): void;
  takeServed: PrintBill["takeServed"];
}

export class TableActionChecks {
  readonly billRequests;
  constructor(
    private readonly actions: Actions,
    private readonly opening: Pick<
      TableBillNavigationHost,
      "draftReady" | "draftSync" | "setOrderParty"
    >,
    private readonly host: Host,
  ) {
    this.billRequests = tableBillRequests(
      () => actions.api,
      this.partyRequest.bind(this),
      actions.resend,
      ({ api, session }) =>
        actions.isConnected && actions.api === api && actions.operatorSession === session,
    );
  }

  /** Keeps the revision a command on the party answered with, while the screen still shows that
   * party. A later revision already noted stays: answers can arrive out of order. */
  notePartyRevision(partyId: string, revision: number): void {
    const party = this.actions.orderParty;
    if (party?.id === partyId && revision > party.revision)
      this.opening.setOrderParty({ ...party, revision });
  }

  hasLeftOrder(orderId: string, visit: number): boolean {
    return this.actions.activeTabId !== orderId || this.#leftSince(visit);
  }

  /** Since `sent`, the order's party is no longer `partyId`, a table open has
   * begun and one is still under way, or the operator session has ended. A visit to the floor alone
   * is not leaving the party. */
  hasLeftParty(partyId: string | undefined, sent: Sent): boolean {
    return (
      this.actions.orderParty?.id !== partyId ||
      (sent.opens !== this.actions.tableOfferRequest && this.host.tableOpensPending > 0) ||
      sent.session !== this.actions.operatorSession
    );
  }

  sentNow(): Sent {
    return { session: this.actions.operatorSession, opens: this.actions.tableOfferRequest };
  }

  #leftSince(visit: number): boolean {
    return (
      this.actions.orderVisit !== visit &&
      (this.host.shownOnVisit !== this.actions.orderVisit || this.host.tableOpensPending > 0)
    );
  }

  /** A void or line edit moves its bill's party on without a revision of its own to send. */
  noteBillParty(party: BillParty): void {
    if (party !== null) this.notePartyRevision(party.id, party.revision);
  }

  billRevisions(): BillRevisions {
    const own = this.actions.orderParty;
    return own === null ? {} : { expectedPartyRevision: own.revision, partyId: own.id };
  }

  /**
   * Another device changed a party this screen was acting on. The floor, the order and the bills are
   * read again and the message says what changed; the command is not sent again on its own, because
   * the person has to see the new state and decide. Nothing is said once `live` is false.
   */
  async onPartyOutOfDate(
    error: unknown,
    live: () => boolean = () => true,
    say: (said: CounterError) => void = (said) => {
      this.actions.errorKey = said;
    },
  ): Promise<void> {
    const named = (error as { partyId?: unknown }).partyId;
    const before = this.actions.tables;
    const shown = this.actions.tableMenuActive() ? this.actions.orderParty : null;
    const was =
      typeof named === "string" && named !== shown?.id
        ? partyOf(before, named)
        : (shown ?? undefined);
    if (this.actions.tableMenuActive()) await this.actions.reloadOrder();
    else await this.actions.reloadTables();
    if (!live()) return;
    say(
      was === undefined
        ? { code: "party.out_of_date" }
        : { partyChanged: describePartyChange(was, before, this.actions.tables) },
    );
  }

  async onTableRefusal(
    error: unknown,
    live?: () => boolean,
    words: (error: unknown) => CounterError = tableWriteError,
  ): Promise<void> {
    if (isPartyOutOfDate(error)) {
      await this.onPartyOutOfDate(error, live);
      return;
    }
    this.actions.errorKey = words(error);
  }

  async partyRequest(
    party: TableParty,
    revision: number,
    request: (command: GroupCommand) => Promise<{ revision: number }>,
    current: () => boolean = () => true,
  ): Promise<number> {
    const answer = await request({
      submissionId: crypto.randomUUID(),
      expectedPartyRevision: revision,
    });
    if (current()) this.notePartyRevision(party.id, answer.revision);
    return answer.revision;
  }

  async onRequestBill(event: Event): Promise<void> {
    const { requested } = (event as CustomEvent<{ requested: boolean }>).detail;
    const party = this.actions.orderParty;
    if (party === null || this.host.groupCommandBusy) return;
    const sent = this.sentNow();
    const live = () => sent.session === this.actions.operatorSession;
    this.host.groupCommandBusy = true;
    this.actions.errorKey = undefined;
    try {
      await this.billRequests.send(party, requested, live);
      if (this.hasLeftParty(party.id, sent)) return;
      await this.actions.retakePartyFromFloor();
    } catch (error) {
      if (this.hasLeftParty(party.id, sent)) return;
      if (isNetworkFailure(error)) {
        await this.actions.retakePartyFromFloor();
        if (this.hasLeftParty(party.id, sent)) return;
      }
      await this.onTableRefusal(error, live);
    } finally {
      this.host.groupCommandBusy = false;
    }
  }

  readonly floorJobSettled: FloorJobSettled = async ({ api, session }, partyId, answer) => {
    const current = () =>
      this.actions.isConnected &&
      api === this.actions.api &&
      session === this.actions.operatorSession;
    if (!current()) return;
    const read = this.actions.refreshFloor();
    const showing = () =>
      this.actions.orderParty?.id === partyId && this.actions.orderScreenShown();
    if (answer === undefined || !showing()) await read;
    if (answer === undefined || !current()) return;
    this.notePartyRevision(partyId, answer.revision);
    if (answer.items !== null)
      this.host.takeServed(partyId, answer.items, answer.sent, answer.revision);
    await Promise.all([read, showing() ? this.actions.loadTabLines() : undefined]);
  };

  /** An excess refusal naming another bill of the party says that bill's label and carries its id,
   * so Refund acts on that bill; one naming a bill the party does not list offers no Refund. */
  excessOnBill(said: CounterError, error: unknown): CounterError {
    if (typeof said !== "object" || !("excess" in said)) return said;
    const { billId } = refusedBillIn(error);
    if (billId === undefined || billId === this.actions.activeTabId) return said;
    const bill = this.actions.partyBills.find((each) => each.workingOrderId === billId);
    if (bill === undefined) return { code: "bill.received_exceeds_total" };
    return { ...said, billId, bill: billLabel(bill) };
  }

  billComposition(billIds: string[]): BillComposition | null {
    const billId = this.actions.activeTabId;
    if (billId === undefined) return null;
    const composition = this.partyComposition(billIds);
    return composition === null ? null : { ...composition, billId };
  }

  /** {@link billComposition} for a party that may show no bill, which a split still acts on. */
  partyComposition(billIds: string[]): PartyComposition | null {
    const party = this.actions.orderParty;
    if (party === null) return null;
    const expectedEdits: BillEditExpected[] = [];
    for (const id of [...new Set(billIds)].sort()) {
      const edit = this.billChoiceEdit(id);
      if (edit === null) return null;
      expectedEdits.push(edit);
    }
    return {
      api: this.actions.api,
      session: this.actions.operatorSession,
      visit: this.actions.orderVisit,
      sync: this.opening.draftSync(),
      sent: this.sentNow(),
      partyId: party.id,
      billId: this.actions.activeTabId,
      revisions: this.billRevisions(),
      expectedEdits,
    };
  }

  billCompositionCurrent(asked: PartyComposition): boolean {
    return (
      this.actions.api === asked.api &&
      this.actions.operatorSession === asked.session &&
      this.opening.draftSync() === asked.sync &&
      !this.hasLeftParty(asked.partyId, asked.sent) &&
      this.actions.orderParty?.id === asked.partyId &&
      this.actions.activeTabId === asked.billId
    );
  }

  billCompositionUnchanged(asked: PartyComposition): boolean {
    if (!this.billCompositionCurrent(asked) || this.actions.orderVisit !== asked.visit)
      return false;
    if (asked.expectedEdits.every((edit) => this.billChoiceCurrent(edit))) return true;
    this.actions.errorKey = { code: "draft.out_of_date" };
    return false;
  }

  /** The label of the bill among `billIds` a refusal names, when that is not the bill on screen: the
   * code's own words speak of "this order" or "this bill", and those read as the bill on screen. */
  refusedBill(
    error: unknown,
    billIds: readonly string[],
    codes: ReadonlySet<string>,
  ): string | undefined {
    const refused = error as { code?: unknown; workingOrderId?: unknown } | undefined;
    const billId = refused?.workingOrderId;
    if (
      typeof billId !== "string" ||
      !billIds.includes(billId) ||
      billId === this.actions.activeTabId ||
      typeof refused?.code !== "string" ||
      !codes.has(refused.code)
    )
      return undefined;
    const bill = this.actions.partyBills.find((each) => each.workingOrderId === billId);
    return bill === undefined ? undefined : billLabel(bill);
  }

  finishCurrent(composition: BillComposition): boolean {
    return (
      this.actions.isConnected &&
      this.billCompositionCurrent(composition) &&
      this.actions.orderVisit === composition.visit
    );
  }

  async onTableClosed(partyId: string, visit: number, sent: Sent): Promise<void> {
    // Unlike hasLeftParty, an open under way does not drop the answer: an open that fails would
    // leave the finished party on screen.
    if (sent.session !== this.actions.operatorSession || this.actions.orderParty?.id !== partyId)
      return;
    if (!this.#leftSince(visit)) {
      this.actions.leaveTable();
      return;
    }
    this.host.forgetParty();
    await this.actions.refreshFloor();
  }

  tableBillEdits(): BillEditExpected[] {
    if (!this.opening.draftReady()) return [];
    const ids = new Set([
      ...(this.actions.activeTabId === undefined ? [] : [this.actions.activeTabId]),
      ...this.actions.partyBills.map((bill) => bill.workingOrderId),
      ...(this.host.currentOrders?.groups.flatMap((group) =>
        group.rows.map((row) => row.workingOrderId),
      ) ?? []),
    ]);
    return [...ids].sort().flatMap((id) => {
      const edit = this.opening.draftSync()?.expectedEditFor(id);
      return edit == null ? [] : [edit];
    });
  }

  billChoiceEdit(billId: string): BillEditExpected | null {
    const edit = this.knownBillEdit(billId);
    if (edit === null) this.actions.errorKey = { code: "draft.out_of_date" };
    return edit;
  }

  knownBillEdit(billId: string): BillEditExpected | null {
    const sync = this.opening.draftSync();
    const ready = sync?.partyId === this.actions.orderParty?.id && this.opening.draftReady();
    return (ready ? sync?.expectedEditFor(billId) : null) ?? null;
  }

  billChoiceCurrent(expected: BillEditExpected): boolean {
    const current = this.billChoiceEdit(expected.billId);
    return (
      current !== null &&
      current.editorVersion === expected.editorVersion &&
      current.draftId === expected.draftId &&
      current.draftRevision === expected.draftRevision
    );
  }

  billEditIfReady(billId: string): BillEditExpected | null {
    const sync = this.opening.draftSync();
    return this.opening.draftReady() && sync?.partyId === this.actions.orderParty?.id
      ? (sync?.expectedEditFor(billId) ?? null)
      : null;
  }

  billChoiceMatches(expected: BillEditExpected): boolean {
    const current = this.billEditIfReady(expected.billId);
    return (
      current != null &&
      current.editorVersion === expected.editorVersion &&
      current.draftId === expected.draftId &&
      current.draftRevision === expected.draftRevision
    );
  }
}
