import { removedNotice } from "./pending-card-watch.js";
import type { PartyAllergyRead } from "@waitron/module";
import { isBoxUnreachable, type TillApi } from "../api/client.js";
import type { TableAllergy } from "../screens/table-allergy.js";
import type { BillPaymentResults } from "./bill-payment-results.js";
import type { TillTableOpening } from "./till-table-opening.js";
import { noticeAfterGone, reopenedTo, type BillNotice } from "./reopened-bill.js";
import { decimal, MONEY_SCALE, sumDecimals, toScale } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { CurrentOrders, OrderGroup, PrintProblemRead, TabLine } from "../api/kitchen-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type { ReadBills } from "../till-app-helpers.js";
import { billToShow, owing, outstandingAmountsSeen, readsBalance } from "./bill-state.js";
import type { Sent } from "./bill-windows.js";
import { type DraftSync, TABLE_REQUEST_LIMIT_MS } from "./draft-sync.js";
import type { FloorRead } from "./floor-read.js";
import type { GuestBillLinesRead } from "./guest-bill.js";
import type { settlementFlow } from "./paid-settlement.js";
import type { BillPaying } from "./table-pay-quote.js";
import type { CardOutcomeMark } from "./presented-reader.js";
import { readWindowCards, settleWindowCards } from "./settled-cards.js";
import { emptyPrintStatus, type TablePrintStatus } from "./table-print-status.js";
import type { BillRefunding, OwnBillsHold, SettlementDocument } from "./till-app-types.js";
import type { TableBillNavigationHost } from "./till-table-bill-navigation.js";
import type { TillTableDraft } from "./till-table-draft.js";
import type { TillTableSplit } from "./till-table-split.js";
import type { CounterError } from "./counter-error.js";

interface ReadHost {
  tableSplit: TillTableSplit;
  tablePrint: TablePrintStatus;
  floorRead: FloorRead;
  tableDraftFlow: TillTableDraft;
  settlement: ReturnType<typeof settlementFlow>;
  billPaying(): BillPaying | null;
  settlementDocument(): SettlementDocument | null;
  operatorName(): string;
  closing(): boolean;
  error(): CounterError | undefined;
  requestUpdate(): void;
  setLines(lines: TabLine[]): void;
  setRevision(revision: number): void;
  setGroups(groups: OrderGroup[]): void;
  setOrders(orders: CurrentOrders | null): void;
  setOrdersUnread(unread: boolean): void;
  setBills(bills: PartyBill[]): void;
  refreshOpenPayLines(billId: string): void;
  hasLeftOrder(orderId: string, visit: number): boolean;
  hasLeftParty(partyId: string, sent: Sent): boolean;
  sentNow(): Sent;
  tableAllergy: Pick<TableAllergy, "request">;
  unknownCardOutcome: Map<string, CardOutcomeMark>;
  payResults: Pick<BillPaymentResults, "pendingReread" | "nextTick" | "showBillPayingBalance">;
  tableOpener: Pick<TillTableOpening, "writeTableAddress" | "openTableFromEvent">;
  billRefunding(): BillRefunding | null;
  billPaymentHeld(id: string): boolean;
  setBillGone(value: BillNotice | null): void;
  setBillBalance(value: BillBalance | null): void;
  setFailedBillBalanceFor(value: string | null): void;
  closeBillPaying(): void;
  leaveTable(): void;
  forgetSeenAnswer(id: string): void;
}

export class TillTableReads {
  constructor(
    private readonly nav: TableBillNavigationHost,
    private readonly host: ReadHost,
  ) {}
  /** The party whose groups the list holds, once a read of them has finished. */
  groupsReadFor: string | null = null;
  #tabLinesRead = 0;
  #tabLinesLoad = 0;
  /** A foreground read supersedes earlier reads on start. A background read does so on success. */
  #tabLinesCurrent = 0;
  /** Only the latest requested list of bills may replace the one shown. */
  partyBillsRead = 0;
  /** This till's own merges, moves and splits holding the window ({@link ownBillsChange}), and how
   * many times one has taken it: a background bills read neither starts while one holds it nor
   * counts if one took it while the read was out, so it cannot say the bill this till itself moved
   * has gone. */
  ownBillsChanges = 0;
  #ownBillsStarted = 0;
  /** Group and printing answers each keep their own sequence, so an older read cannot replace either. */
  groupsRead = 0;
  #groupsShown = 0;
  #ordersShown = 0;
  /** Identifies the latest {@link rereadAmounts} or the settlement read, so once a
   * newer one has started, an older one works out no "Still to pay" from its bills and says nothing. */
  amountsReread = 0;
  /** The last read of the party's groups failed, so the list is empty for want of an answer. */
  groupsUnread = false;
  linesRead: GuestBillLinesRead | null = null;

  reset(): void {
    this.#tabLinesLoad = ++this.#tabLinesRead;
    this.#tabLinesCurrent = this.#tabLinesLoad;
    this.partyBillsRead++;
    this.#groupsShown = ++this.groupsRead;
    this.host.tablePrint.show(this.#groupsShown, emptyPrintStatus);
    this.host.setLines([]);
    this.linesRead = null;
    this.host.setGroups([]);
    this.host.setOrders(null);
    this.host.setOrdersUnread(false);
    this.groupsUnread = false;
    this.host.setBills([]);
  }

  async refreshTableLines(isCurrent?: () => boolean): Promise<void> {
    const billId = this.nav.activeTabId();
    if (billId === undefined) return;
    const read = ++this.#tabLinesRead;
    try {
      const tab = await this.nav.api().getTabLines(billId);
      if (
        read < this.#tabLinesCurrent ||
        billId !== this.nav.activeTabId() ||
        isCurrent?.() === false
      )
        return;
      this.#tabLinesCurrent = read;
      const { receiptTradingName, settled } = tab;
      this.host.setLines(tab.lines);
      this.host.setRevision(tab.revision);
      this.linesRead = { billId, receiptTradingName, settled };
      this.host.refreshOpenPayLines(billId);
    } catch {
      if (
        isCurrent === undefined &&
        read === this.#tabLinesRead &&
        billId === this.nav.activeTabId()
      )
        this.nav.menuOffers().forgetTableLiveFields();
    }
  }

  /** A failed read, or no tab id, leaves an empty tab rather than blocking the operator. */
  async loadTabLines(splitRead = false): Promise<boolean> {
    await this.host.tableDraftFlow.followParty(splitRead);
    const read = ++this.#tabLinesRead;
    this.#tabLinesLoad = read;
    this.#tabLinesCurrent = read;
    const refusal = this.host.tableSplit.splitRefusalReading;
    const partyId = this.nav.orderParty()?.id ?? null;
    const groupsRead = ++this.groupsRead;
    const billId = this.nav.activeTabId();
    if (billId === undefined) {
      this.host.setLines([]);
      this.linesRead = null;
      this.showGroups(groupsRead, [], null);
      this.host.tablePrint.show(groupsRead, emptyPrintStatus);
      this.host.setOrdersUnread(false);
      this.groupsUnread = false;
      this.groupsReadFor = partyId;
      return true;
    }
    let readLines = false;
    const groups = this.#readGroups(splitRead);
    const orders = this.#readCurrentOrders(splitRead);
    try {
      const tab = await this.host.tableSplit.splitRefusalRead(
        () => this.nav.api().getTabLines(billId),
        undefined,
        splitRead,
      );
      if (read === this.#tabLinesCurrent) {
        readLines = true;
        const { receiptTradingName, settled } = tab;
        this.host.setLines(tab.lines);
        this.host.setRevision(tab.revision);
        this.linesRead = { billId, receiptTradingName, settled };
        this.host.refreshOpenPayLines(billId);
      }
    } catch {
      if (read === this.#tabLinesCurrent && !refusal?.ended.signal.aborted) {
        this.host.setLines([]);
        this.linesRead = { billId, receiptTradingName: null, failed: true };
      }
    }
    const groupAnswer = await groups;
    const partyOrders = await orders;
    if (read !== this.#tabLinesLoad || refusal?.ended.signal.aborted) return false;
    this.host.requestUpdate();
    this.#applyTabGroups(groupsRead, partyId, groupAnswer, partyOrders);
    return readLines;
  }

  #applyTabGroups(
    read: number,
    partyId: string | null,
    answer: { groups: OrderGroup[] | null } & PrintProblemRead,
    orders: CurrentOrders | null,
  ): void {
    const { groups } = answer;
    this.host.tablePrint.show(read, answer);
    if (!this.showGroups(read, groups ?? [], orders)) return;
    this.groupsUnread = groups === null;
    this.groupsReadFor = partyId;
    if (read === this.#ordersShown) this.host.setOrdersUnread(partyId !== null && orders === null);
  }

  showGroups(read: number, groups: OrderGroup[], orders: CurrentOrders | null): boolean {
    if (read <= this.#groupsShown) return false;
    this.#groupsShown = read;
    this.host.setGroups(groups);
    this.#showOrders(read, orders);
    return true;
  }

  // A later order-only refresh leaves the older reply’s groups and printing information useful.
  #showOrders(read: number, orders: CurrentOrders | null): void {
    if (read <= this.#ordersShown) return;
    this.#ordersShown = read;
    this.host.setOrders(orders);
  }

  /** A failed read answers null: the screen then offers nothing to mark served. */
  async #readCurrentOrders(splitRead = false): Promise<CurrentOrders | null> {
    const party = this.nav.orderParty();
    if (party === null) return null;
    try {
      return await this.host.tableSplit.splitRefusalRead(
        () => this.nav.api().readCurrentOrders(party.id),
        undefined,
        splitRead,
      );
    } catch {
      return null;
    }
  }

  /** The groups' revision is not kept: a command sends the revision the party was shown at. A failed
   * read answers null groups and no printing problem. */
  async #readGroups(
    splitRead = false,
  ): Promise<{ groups: OrderGroup[] | null } & PrintProblemRead> {
    const party = this.nav.orderParty();
    if (party === null) return { groups: [], ...emptyPrintStatus };
    try {
      return await this.host.tableSplit.splitRefusalRead(
        () => this.nav.api().listGroups(party.id),
        undefined,
        splitRead,
      );
    } catch {
      return { groups: null, ...emptyPrintStatus };
    }
  }

  async rereadOpenTableOrder(timed = false, printOnly = false, waitsOnly = false): Promise<void> {
    const partyId = this.nav.orderParty()?.id;
    const billId = this.nav.activeTabId();
    if (
      partyId === undefined ||
      !this.nav.isConnected() ||
      !(printOnly ? this.nav.orderScreenShown() : this.nav.tableMenuActive()) ||
      this.host.operatorName() === "" ||
      document.hidden ||
      (timed && this.nav.orderScreen()?.dishActionOpen === true)
    )
      return;
    // While trading, the bills timer already polls the floor on a change of amount.
    // Finishing a settled table changes no amount.
    const checkFloor =
      !timed ||
      billId === undefined ||
      this.nav
        .partyBills()
        .some((bill) => bill.workingOrderId === billId && bill.status === "settled");
    const floor = checkFloor && !printOnly && !waitsOnly ? this.host.floorRead.poll() : undefined;
    if (billId === undefined) return floor;
    const visit = this.nav.orderVisit();
    const sent = this.host.sentNow();
    const current = () =>
      this.nav.isConnected() &&
      !this.host.hasLeftOrder(billId, visit) &&
      !this.host.hasLeftParty(partyId, sent);
    if (waitsOnly) {
      const shown = this.nav.orderScreen()?.currentOrders;
      if (
        !shown ||
        ![...shown.ungrouped, ...shown.groups.flatMap((group) => group.rows)].some(
          (row) => row.servedAt === null && (row.released || row.requestedAt !== null),
        )
      )
        return;
      const read = ++this.groupsRead;
      const orders = await this.#readCurrentOrders();
      if (
        orders &&
        current() &&
        read === this.groupsRead &&
        shown === this.nav.orderScreen()?.currentOrders
      )
        this.#showOrders(read, orders);
      return;
    }
    const read = ++this.groupsRead;
    if (printOnly) {
      const answer = await this.#readGroups();
      if (current()) {
        if (answer.groups === null) this.host.tablePrint.missed(read);
        else this.host.tablePrint.show(read, answer);
      }
      return;
    }
    const payment = this.host.billPaying();
    const paying = payment?.surface === "table" && payment.billId === billId;
    const lines = paying ? undefined : this.refreshTableLines(current);
    const [groups, orders] = await Promise.all([this.#readGroups(), this.#readCurrentOrders()]);
    if (current() && groups.groups !== null && orders !== null)
      this.#applyTabGroups(read, partyId, groups, orders);
    await Promise.all([floor, lines]);
  }

  afterWindowChange(changed: ReadonlyMap<PropertyKey, unknown>): void {
    const error = changed.get("errorKey");
    if (
      (changed.has("billPaying") && !this.host.billPaying()) ||
      (changed.has("billRefunding") && !this.host.billRefunding()) ||
      (error !== null && typeof error === "object" && "unprintedReceipt" in error)
    )
      void this.followFloor();
  }

  async followFloor(): Promise<void> {
    const partyId = this.nav.orderParty()?.id;
    if (partyId === undefined) return;
    const printingFailed = () => {
      const error = this.host.error();
      return typeof error === "object" && "unprintedReceipt" in error;
    };
    const sent = this.host.sentNow();
    const billId = this.nav.activeTabId();
    const visit = this.nav.orderVisit();
    const table = () => this.nav.tables().find((row) => row.id === this.nav.activeTableId());
    const canLeave = () =>
      this.nav.isConnected() &&
      this.nav.orderVisit() === visit &&
      !this.host.hasLeftParty(partyId, sent) &&
      this.nav.activeTabId() === billId &&
      this.host.floorRead.tablesAnswered &&
      !this.host.floorRead.failed &&
      !this.nav.tableOpening() &&
      this.nav.orderScreenShown() &&
      !this.host.billPaying() &&
      !this.host.closing() &&
      !this.host.billRefunding() &&
      !printingFailed() &&
      !this.host.tableSplit.panel &&
      !this.ownBillsChanges &&
      !this.nav.draftSync()?.ownEditWaiting &&
      !this.nav.draftSync()?.store.lines.length;
    const row = table();
    if (!row || (row.party ?? this.nav.newlySeated(row))?.id === partyId || !canLeave()) return;
    if (row.party && billId !== undefined) {
      const replacement = await this.nav
        .api()
        .getPartyBills(row.party.id)
        .catch(() => null);
      if (!replacement || !canLeave() || table()?.party?.id !== row.party.id) return;
      const reopened = replacement.find((bill) => bill.reopenedFrom === billId && owing(bill));
      if (reopened)
        return this.host.tableOpener.openTableFromEvent({
          tableId: row.id,
          seated: true,
          billId: reopened.workingOrderId,
        });
    }
    this.host.leaveTable();
  }

  /** After a command that moved the party on, or may have: the floor is read again, and its party
   * taken while the open table still holds that party and the floor's revision is not lower than
   * the one held. A failed read leaves the last floor, which can be older. */
  async retakePartyFromFloor(): Promise<boolean> {
    const partyId = this.nav.orderParty()?.id;
    const read = await this.host.floorRead.refresh();
    const row = this.nav.tables().find((table) => table.id === this.nav.activeTableId());
    const held = this.nav.orderParty();
    if (
      partyId !== undefined &&
      row?.party?.id === partyId &&
      held?.id === partyId &&
      row.party.revision >= held.revision
    )
      this.nav.setOrderParty(row.party);
    return read;
  }

  async rereadAmounts(
    orderId: string,
    visit: number,
    balance?: BillBalance,
    readLines = true,
  ): Promise<void> {
    const reread = ++this.amountsReread;
    const floorRead = await this.retakePartyFromFloor();
    if (this.nav.activeTabId() !== orderId || reread !== this.amountsReread) return;
    const bills = readLines
      ? (await this.loadLinesAndBills(balance))[1]
      : await this.loadPartyBills(balance);
    if (this.host.hasLeftOrder(orderId, visit) || reread !== this.amountsReread) return;
    const party = this.nav.orderParty();
    if (
      !floorRead &&
      bills.read === this.partyBillsRead &&
      bills.bills !== null &&
      party?.id === bills.partyId
    ) {
      const outstanding = sumDecimals(
        bills.bills.filter((bill) => !bill.leftUnpaid).map((bill) => decimal(bill.outstanding)),
      );
      this.nav.setOrderParty({
        ...party,
        outstanding: toScale(outstanding, MONEY_SCALE),
      });
    }
    if ((!floorRead || bills.bills === null) && this.host.error() === undefined)
      this.nav.setErrorKey("table.reread_failed");
  }

  /** Takes the order's party from the floor just read, before the order's lines and bills are read
   * after it. A floor that does not list the table keeps the party known, and so does one listing
   * the same party at a lower revision, as a Tables snapshot kept after a failed read can. */
  rememberOrderParty(): void {
    const row = this.nav.tables().find((table) => table.id === this.nav.activeTableId());
    const floor = row ? (row.party ?? this.nav.newlySeated(row)) : null;
    const held = this.nav.orderParty();
    const older = floor !== null && floor.id === held?.id && floor.revision < held.revision;
    if (row !== undefined && !older) this.nav.setOrderParty(floor);
    void this.host.tableDraftFlow.followParty();
  }

  async rereadBillsOnTimer(checkFloor = false): Promise<void> {
    const paying = this.host.billPaying();
    const partyId =
      this.nav.draftSync()?.partyId ??
      this.host.tableSplit.panel?.partyId ??
      (paying?.surface === "table" && paying.billId === this.nav.activeTabId()
        ? this.nav.orderParty()?.id
        : undefined);
    if (
      partyId === undefined ||
      partyId !== this.nav.orderParty()?.id ||
      !this.nav.tableMenuActive() ||
      this.host.operatorName() === "" ||
      document.hidden
    )
      return;
    const before = this.nav.partyBills();
    const { read, bills } = await this.loadPartyBills(undefined, true, true);
    const amountsChanged =
      checkFloor &&
      bills !== null &&
      read === this.partyBillsRead &&
      outstandingAmountsSeen(before) !== outstandingAmountsSeen(bills);
    const floor =
      checkFloor &&
      this.nav.orderParty()?.id === partyId &&
      this.nav.tableMenuActive() &&
      this.host.tableSplit.panel?.reloading !== true &&
      (amountsChanged || this.host.floorRead.failed)
        ? this.host.floorRead.poll()
        : undefined;
    const current = this.host.billPaying();
    if (current?.surface === "table" && current.billId === this.nav.activeTabId())
      await this.refreshTableLines();
    await floor;
  }

  /** Holds the window for this till's own change to the bills while `run` is under way. Move this
   * bill lets go of it around its dead-end check, question included (`release`, then `take`), and
   * the hold lapses {@link TABLE_REQUEST_LIMIT_MS} after it is taken, so neither a question left on
   * screen nor a request with no answer keeps the background bills read away for good. */
  async ownBillsChange(run: (hold: OwnBillsHold) => Promise<void>): Promise<void> {
    let held = false;
    let lapse: ReturnType<typeof setTimeout> | undefined;
    const release = () => {
      if (!held) return;
      held = false;
      clearTimeout(lapse);
      if (--this.ownBillsChanges === 0) this.host.tableDraftFlow.followWaitingLeftBill();
    };
    const take = () => {
      if (held) return;
      held = true;
      this.ownBillsChanges++;
      this.#ownBillsStarted++;
      lapse = setTimeout(release, TABLE_REQUEST_LIMIT_MS);
    };
    take();
    try {
      await run({ take, release });
    } finally {
      release();
    }
  }

  async reloadOrder(): Promise<void> {
    const refusal = this.host.tableSplit.splitRefusalReading;
    await this.reloadTables();
    if (refusal?.ended.signal.aborted) return;
    this.rememberOrderParty();
    await this.loadLinesAndBills();
  }

  async loadLinesAndBills(
    balance?: BillBalance,
    follow = true,
    splitRead = false,
  ): Promise<[boolean, ReadBills]> {
    return Promise.all([
      this.loadTabLines(splitRead),
      this.loadPartyBills(balance, follow, false, splitRead),
    ]);
  }

  /** An older reply can still return bills without replacing the list. Compare its
   * `read` with {@link partyBillsRead} before relying on them. A caller choosing the
   * bill itself passes `follow = false` to skip {@link followBillsRead}. */
  async loadPartyBills(
    balance?: BillBalance,
    follow = true,
    background = false,
    splitRead = false,
    retainOnFailure = background,
    signal?: AbortSignal,
  ): Promise<ReadBills> {
    const party = this.nav.orderParty();
    const settlement = this.host.settlementDocument();
    if (background && this.ownBillsChanges > 0)
      return {
        read: -1,
        partyId: party?.id ?? null,
        bills: null,
        setAside: true,
      };
    const read = ++this.partyBillsRead;
    const started = this.#ownBillsStarted;
    if (party === null) {
      this.host.setBills([]);
      return { read, partyId: null, bills: [] };
    }
    const refusal = this.host.tableSplit.splitRefusalReading;
    try {
      const bills = await this.host.tableSplit.splitRefusalRead(
        () =>
          signal
            ? this.nav.api().getPartyBills(party.id, { signal })
            : this.nav.api().getPartyBills(party.id),
        undefined,
        splitRead,
      );
      if (background && started !== this.#ownBillsStarted)
        return { read, partyId: party.id, bills: null, setAside: true };
      const answer: ReadBills = { read, partyId: party.id, bills };
      if (read === this.partyBillsRead) {
        const before = this.nav.partyBills();
        this.host.setBills(bills);
        this.host.settlement.billsRead(settlement, "ready");
        const billId = this.nav.activeTabId();
        if (billId !== undefined) this.host.refreshOpenPayLines(billId);
        this.host.tableSplit.followSplitBills(bills);
        this.host.tableDraftFlow.syncBillStatus();
        if (this.nav.draftSync()?.store.lines.some((line) => line.setMenuId !== undefined)) {
          this.nav.menuOffers().reshowDraftOffers();
          this.nav.menuOffers().refreshDraftDeclarations();
          this.nav.menuOffers().markDraft("bill");
        }
        answer.balance = this.loadBillBalance(balance, background);
        if (follow) await this.followBillsRead(answer, before, false, splitRead);
      }
      return answer;
    } catch (error) {
      if (read === this.partyBillsRead)
        this.host.settlement.billsRead(settlement, isBoxUnreachable(error) ? "offline" : "failed");
      if (
        read === this.partyBillsRead &&
        !retainOnFailure &&
        this.host.tableSplit.panel === undefined &&
        refusal === undefined &&
        this.host.tableSplit.splitRefusalReading === undefined
      )
        this.host.setBills([]);
      return { read, partyId: party.id, bills: null };
    }
  }
  /** Bills reads numbered up to this were sent before this till learned of the bill it chose to
   * show ({@link chooseBill}), so a bill missing from one of them has not gone. */
  #billChosenRead = 0;
  /** Failed split follow-up reads leave the shown bill's fate unknown until a successful read on
   * this visit. An explicit bill choice ends that wait. */
  billAfterSplit?: { partyId: string; visit: number; billId?: string };
  /** Drafts dropped because their bill left the party ({@link followBillsRead}), and whether their
   * unsaved lines are kept for review on the bill now shown. */
  readonly leftBillDrafts = new WeakMap<DraftSync, boolean>();
  #reprinting = false;
  #billBalanceRead = 0;
  async refreshAllergyMetadata(
    view: PartyAllergyRead,
    api: TillApi,
    current: () => boolean,
  ): Promise<void> {
    if (!current() || view.partyId !== this.nav.orderParty()?.id)
      throw { code: "party.out_of_date" };
    if (view.snapshot.revision === this.nav.orderParty()!.revision) return;
    if (view.snapshot.revision < this.nav.orderParty()!.revision)
      throw { code: "party.out_of_date" };
    const tablesRead = this.host.floorRead.startTablesRead();
    const groupsRead = ++this.groupsRead;
    const [tables, groups, orders] = await this.host.tableAllergy.request((signal) =>
      Promise.all([
        api.getTablesState({ signal }),
        api.listGroups(view.partyId, { signal }),
        api.readCurrentOrders(view.partyId, { signal }),
      ]),
    );
    if (!current()) return;
    const party = tables.find((table) => table.id === this.nav.activeTableId())?.party;
    if (
      party?.id !== view.partyId ||
      party.revision !== view.snapshot.revision ||
      groups.revision !== party.revision ||
      orders.revision !== party.revision
    )
      throw { code: "party.out_of_date" };
    if (party.revision < this.nav.orderParty()!.revision) return;
    this.host.floorRead.applyTables(tablesRead, tables);
    this.nav.setOrderParty(party);
    if (this.showGroups(groupsRead, groups.groups, orders)) {
      this.groupsUnread = false;
      this.groupsReadFor = view.partyId;
      this.host.setOrdersUnread(false);
    }
    this.host.tablePrint.show(groupsRead, groups);
  }

  reloadTables(splitRead = false): Promise<void> {
    const refusal = this.host.tableSplit.splitRefusalReading;
    return this.host.floorRead.reload(
      (api) =>
        this.host.tableSplit.splitRefusalRead(() => api.getTablesState(), undefined, splitRead),
      () =>
        this.host.tableSplit.panel === undefined &&
        refusal === undefined &&
        this.host.tableSplit.splitRefusalReading === undefined,
    );
  }

  /** Each bill's kitchen tickets are printed again in turn; the first refusal stops the rest and is
   * said. A press while one runs is ignored. The order is read again either way. */
  async onReprintKitchenTickets(event: Event): Promise<void> {
    if (this.#reprinting) return;
    this.#reprinting = true;
    const { workingOrderIds } = (event as CustomEvent<{ workingOrderIds: string[] }>).detail;
    this.nav.setErrorKey(undefined);
    try {
      for (const workingOrderId of workingOrderIds)
        await this.nav.api().reprintOrder(workingOrderId);
    } catch (error) {
      this.nav.setErrorKey({ code: (error as { code?: string }).code ?? "server.internal" });
    } finally {
      this.#reprinting = false;
    }
    await this.loadTabLines();
  }

  /** A command naming a held group, and a draft's Add to held group, act on the groups the read
   * found, so with the groups unread they send nothing: the refusal is said and the order read again
   * for the next press. */
  async refuseWithGroupsUnread(): Promise<boolean> {
    if (!this.groupsUnread) return false;
    this.nav.setErrorKey("table.error");
    await this.loadTabLines();
    return true;
  }

  /** A vanished bill's unsent lines are kept for review on the replacement, never sent to it. */
  async followBillsRead(
    answer: ReadBills,
    before: readonly PartyBill[],
    opening = false,
    splitRead = false,
  ): Promise<void> {
    const { read, partyId, bills } = answer;
    if (
      bills === null ||
      read !== this.partyBillsRead ||
      read <= this.#billChosenRead ||
      partyId === null ||
      partyId !== this.nav.orderParty()?.id
    )
      return;
    const gone = this.nav.activeTabId();
    const afterSplit =
      this.billAfterSplit?.billId === gone &&
      this.billAfterSplit?.partyId === partyId &&
      this.billAfterSplit.visit === this.nav.orderVisit();
    const paidAfterSplit =
      afterSplit &&
      gone !== undefined &&
      bills.some((bill) => bill.workingOrderId === gone && !owing(bill));
    const paying = this.host.billPaying();
    if (
      paidAfterSplit &&
      (this.host.billPaymentHeld(gone!) ||
        (paying?.surface === "table" &&
          paying.billId === gone &&
          (paying.busy ||
            paying.taken?.pending !== undefined ||
            this.host.payResults.pendingReread?.dialogId === paying.id ||
            (this.host.billRefunding()?.payId === paying.id && this.host.billRefunding()!.busy))))
    )
      return;
    const reopened = this.nav.reopenedByItems();
    const next =
      reopenedTo(reopened, gone, bills) ?? billToShow(paidAfterSplit ? undefined : gone, bills);
    if (afterSplit || gone === undefined) this.billAfterSplit = undefined;
    if (next === gone || (gone === undefined && !opening && !afterSplit)) return;
    const session = this.nav.operatorSession();
    const sync = this.nav.draftSync();
    if (gone !== undefined) {
      const paying = this.host.billPaying();
      if (
        paying?.surface === "table" &&
        paying.billId === gone &&
        !paying.busy &&
        paying.taken?.pending === undefined &&
        this.host.payResults.pendingReread?.dialogId !== paying.id &&
        !(this.host.billRefunding()?.payId === paying.id && this.host.billRefunding()!.busy) &&
        !this.host.billPaymentHeld(gone)
      )
        this.host.closeBillPaying();
    }
    this.nav.setActiveTabId(next);
    if (!this.nav.tableOpening() && this.nav.navigation().tableAddress())
      void this.host.tableOpener.writeTableAddress(null);
    this.billAfterSplit = undefined;
    if (gone !== undefined) {
      // A bill merged away is still listed, without its number; the earlier read holds the number.
      const was = [...bills, ...before].find(
        (bill) => bill.workingOrderId === gone && bill.billNumber !== null,
      );
      const shown = paidAfterSplit ? undefined : bills.find((bill) => bill.workingOrderId === next);
      const removed =
        paying?.billId === gone &&
        paying.cancellingOnline &&
        bills.some((b) => b.workingOrderId === gone && b.status === "abandoned")
          ? removedNotice(paying.cancellingOnline)
          : undefined;
      this.host.setBillGone(removed ?? noticeAfterGone(reopened, gone, bills, was, shown));
      if (sync !== undefined && sync.billId === gone) {
        this.host.tableDraftFlow.drop();
        this.leftBillDrafts.set(
          sync,
          next !== undefined && this.host.tableDraftFlow.carryCandidate(sync.personId, gone, next),
        );
      }
    }
    await this.loadTabLines(splitRead);
    if (
      next === undefined ||
      session !== this.nav.operatorSession() ||
      this.nav.activeTabId() !== next ||
      this.nav.draftSync()?.billId === next
    )
      return;
    this.host.tableDraftFlow.show(await this.host.tableDraftFlow.open(session, splitRead));
  }

  async loadBillBalance(known?: BillBalance, background = false): Promise<boolean> {
    const read = ++this.#billBalanceRead;
    const billId = this.nav.activeTabId();
    const bill = this.nav.partyBills().find((row) => row.workingOrderId === billId);
    const paying = this.host.billPaying();
    const open = paying?.surface === "table" && paying.billId === billId;
    const reads = readsBalance(bill);
    // Pay is offered on a closed bill while this stands, so a reread nobody asked for keeps it.
    if (!background && !open) this.host.setFailedBillBalanceFor(null);
    const marks = this.host.unknownCardOutcome;
    if (billId !== undefined && known === undefined) {
      // A bill whose only card failed has `hasPayments` false, so the read below is skipped for it.
      const own = reads || open ? billId : undefined;
      const watched = this.host.payResults.pendingReread?.billId;
      // Not awaited: the table's bill is shown without it.
      for (const read of readWindowCards(marks, this.nav.api(), billId, [own, watched]))
        void read.then((settled) => {
          if (settled) this.host.requestUpdate();
        });
    }
    if (billId === undefined || (!reads && !open)) {
      this.host.setBillBalance(null);
      if (known && settleWindowCards(marks, known.payments)) this.host.requestUpdate();
      return true;
    }
    if (known?.workingOrderId === billId) {
      settleWindowCards(marks, known.payments);
      this.host.setBillBalance(known);
      this.host.setFailedBillBalanceFor(null);
      return true;
    }
    const pending = this.host.payResults.pendingReread;
    // Drop a competing background answer while the pending watch reads this balance.
    if (
      background &&
      open &&
      pending?.out &&
      pending.dialogId === paying.id &&
      pending.billId === undefined
    )
      return true;
    const sentAt = this.host.payResults.nextTick();
    try {
      const balance = await this.nav.api().getBillBalance(billId);
      if (read === this.#billBalanceRead) {
        this.host.setFailedBillBalanceFor(null);
        if (open)
          await this.host.payResults.showBillPayingBalance(paying.id, billId, balance, sentAt);
        else {
          settleWindowCards(marks, balance.payments);
          this.host.setBillBalance(balance);
        }
        return true;
      }
    } catch {
      if (read === this.#billBalanceRead && !open) {
        this.host.setBillBalance(null);
        this.host.setFailedBillBalanceFor(billId);
      }
    }
    return false;
  }

  /** Shows `billId` as this till's own choice. A bill the shown bills list holds came from a read no
   * later than any read still followed; any other (a seat's, a split's, + New bill's, an answer's)
   * is unknown to every bills read sent so far. */
  chooseBill(billId: string): void {
    this.billAfterSplit = undefined;
    this.host.forgetSeenAnswer(billId);
    this.nav.setActiveTabId(billId);
    this.#billChosenRead = this.nav.partyBills().some((bill) => bill.workingOrderId === billId)
      ? 0
      : this.partyBillsRead;
  }
}
