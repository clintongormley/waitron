import { decimal, MONEY_SCALE, sumDecimals, toScale } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { CurrentOrders, OrderGroup, PrintProblemRead, TabLine } from "../api/kitchen-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type { ReadBills } from "../till-app-helpers.js";
import { outstandingAmountsSeen } from "./bill-state.js";
import type { Sent } from "./bill-windows.js";
import { TABLE_REQUEST_LIMIT_MS } from "./draft-sync.js";
import type { FloorRead } from "./floor-read.js";
import type { GuestBillLinesRead } from "./guest-bill.js";
import type { settlementFlow } from "./paid-settlement.js";
import type { BillPaying } from "./table-pay-quote.js";
import { emptyPrintStatus, type TablePrintStatus } from "./table-print-status.js";
import type { OwnBillsHold, SettlementDocument } from "./till-app-types.js";
import type { TableBillNavigationHost } from "./till-table-bill-navigation.js";
import type { TillTableDraft } from "./till-table-draft.js";
import type { TillTableSplit } from "./till-table-split.js";

interface ReadHost {
  tableSplit: TillTableSplit;
  tablePrint: TablePrintStatus;
  floorRead: FloorRead;
  tableDraftFlow: TillTableDraft;
  settlement: ReturnType<typeof settlementFlow>;
  billPaying(): BillPaying | null;
  settlementDocument(): SettlementDocument | null;
  operatorName(): string;
  hasError(): boolean;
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
  followBillsRead(
    answer: ReadBills,
    before: readonly PartyBill[],
    opening: boolean,
    splitRead: boolean,
  ): Promise<void>;
  loadBillBalance(balance?: BillBalance, background?: boolean): Promise<boolean>;
  reloadTables(): Promise<void>;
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
    this.host.setOrdersUnread(partyId !== null && orders === null);
  }

  showGroups(read: number, groups: OrderGroup[], orders: CurrentOrders | null): boolean {
    if (read <= this.#groupsShown) return false;
    this.#groupsShown = read;
    this.host.setGroups(groups);
    this.host.setOrders(orders);
    return true;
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

  async rereadOpenTableOrder(timed = false, printOnly = false): Promise<void> {
    const partyId = this.nav.orderParty()?.id;
    const billId = this.nav.activeTabId();
    if (
      partyId === undefined ||
      billId === undefined ||
      !this.nav.isConnected() ||
      !(printOnly ? this.nav.orderScreenShown() : this.nav.tableMenuActive()) ||
      this.host.operatorName() === "" ||
      document.hidden ||
      (timed && this.nav.orderScreen()?.dishActionOpen === true)
    )
      return;
    const visit = this.nav.orderVisit();
    const sent = this.host.sentNow();
    const current = () =>
      this.nav.isConnected() &&
      !this.host.hasLeftOrder(billId, visit) &&
      !this.host.hasLeftParty(partyId, sent);
    const read = ++this.groupsRead;
    if (printOnly) {
      const answer = await this.#readGroups();
      if (current()) {
        if (answer.groups === null) this.host.tablePrint.missed(read);
        else this.host.tablePrint.show(read, answer);
      }
      return;
    }
    const floor = timed ? undefined : this.host.floorRead.poll();
    const payment = this.host.billPaying();
    const paying = payment?.surface === "table" && payment.billId === billId;
    const lines = paying ? undefined : this.refreshTableLines(current);
    const [groups, orders] = await Promise.all([this.#readGroups(), this.#readCurrentOrders()]);
    if (current() && groups.groups !== null && orders !== null)
      this.#applyTabGroups(read, partyId, groups, orders);
    await Promise.all([floor, lines]);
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
    if ((!floorRead || bills.bills === null) && !this.host.hasError())
      this.nav.setErrorKey("table.reread_failed");
  }

  /** Takes the order's party from the floor just read, before the order's lines and bills are read
   * after it. A floor that does not list the table keeps the party known, and so does one listing
   * the same party at a lower revision, as a Tables snapshot kept after a failed read can. */
  rememberOrderParty(): void {
    const row = this.nav.tables().find((table) => table.id === this.nav.activeTableId());
    const floor = row?.party ?? null;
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
    await this.host.reloadTables();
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

  /** A read overtaken by a later one leaves the list alone, and only its generation,
   * compared with {@link partyBillsRead},
   * tells a caller so. Unless `follow` is false, a read that no longer shows the bill on screen
   * moves the screen off it (followBillsRead); a caller choosing the bill itself passes
   * false. */
  async loadPartyBills(
    balance?: BillBalance,
    follow = true,
    background = false,
    splitRead = false,
    retainOnFailure = background,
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
        () => this.nav.api().getPartyBills(party.id),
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
        answer.balance = this.host.loadBillBalance(balance, background);
        if (follow) await this.host.followBillsRead(answer, before, false, splitRead);
      }
      return answer;
    } catch {
      if (read === this.partyBillsRead) this.host.settlement.billsRead(settlement, "failed");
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
}
