import type { TillApi } from "../api/client.js";
import type { SplitSources } from "../api/drafts-api.js";
import type { PartyBill, SplitSelection, TableParty, TableState } from "../api/floor-api.js";
import type { TillZoneMenu } from "../api/menu-api.js";
import type { BillEditExpected, BillEditState } from "../api/order-types.js";
import type { BillBalance } from "../api/payments-api.js";
import type {
  SplitRefusal,
  SplitRefusalDeclinedDetail,
  SplitTableDetail,
  TillTableOrderScreen,
} from "../screens/till-table-order-screen.js";
import { t } from "../i18n/t.js";
import { guestField, type ReadBills } from "../till-app-helpers.js";
import { errorText } from "../widgets/counter-error-message.js";
import type { BillDiscountsController } from "./bill-discounts-controller.js";
import { billLabel, billsSeen, billToShow, owing } from "./bill-state.js";
import type { PartyComposition, Sent } from "./bill-windows.js";
import type { CounterError } from "./counter-error.js";
import { checkWording } from "./discount-check-words.js";
import { limited, pause, type DraftReadBounds, type DraftSync } from "./draft-sync.js";
import { carryRevisions, type CarriedRevision } from "./floor-today.js";
import { billWriteError, refusedBillIn, tableWriteError } from "./refusal-errors.js";
import { refusedSplitSide, selectedBills } from "./split-selection.js";
import { SPLIT_BILL_REFUSALS } from "./table-refusals.js";
import type { OwnBillsHold, SplitRefusalReads, SplitSent } from "./till-app-types.js";

/** Why a refused press's reads ended when the till left the page: they run again once it is back. */
const SPLIT_READS_OFF_PAGE = "off the page";

interface TillTableSplitHost {
  api(): TillApi;
  isConnected(): boolean;
  orderParty(): TableParty | null;
  partyBills(): readonly PartyBill[];
  tables(): readonly TableState[];
  tableMenus(): readonly TillZoneMenu[];
  checkTimeOffered(): boolean;
  activeTabId(): string | undefined;
  activeTableId(): string | undefined;
  orderVisit(): number;
  operatorSession(): number;
  sessionPersonId(): string | undefined;
  draftSync(): DraftSync | undefined;
  splitRead(): SplitSources | "failed" | null;
  splitRefusal(): SplitRefusal | null;
  floorCarried(): ReadonlyMap<string, CarriedRevision>;
  setActiveTabId(value: string | undefined): void;
  setActiveTableId(value: string | undefined): void;
  setSplitRead(value: SplitSources | "failed" | null): void;
  setSplitRefusal(value: SplitRefusal | null): void;
  setSplitRowsUnread(value: SplitRefusal | null): void;
  setErrorKey(value: CounterError | undefined): void;
  setFloorCarried(value: ReadonlyMap<string, CarriedRevision>): void;
  setBillGone(value: null): void;
  setBillAfterSplit(value: { partyId: string; visit: number; billId?: string }): void;
  partyComposition(billIds: string[]): PartyComposition | null;
  billCompositionCurrent(asked: PartyComposition): boolean;
  billCompositionUnchanged(asked: PartyComposition): boolean;
  billEditIfReady(billId: string): BillEditExpected | null;
  billChoiceMatches(expected: BillEditExpected): boolean;
  ownBillsChange(run: (hold: OwnBillsHold) => Promise<void>): Promise<void>;
  askDifferentPeople(
    proceed: () => Promise<void>,
    billIds: readonly string[],
    cancelled: () => void,
  ): Promise<boolean>;
  hasLeftParty(partyId: string, sent: Sent): boolean;
  copiedBillRefused(error: unknown, billId: string | undefined): boolean;
  askBillDiscounts: BillDiscountsController["ask"];
  refusedBill(
    error: unknown,
    billIds: readonly string[],
    codes: ReadonlySet<string>,
  ): string | undefined;
  onPartyOutOfDate(
    error: unknown,
    live: () => boolean,
    say: (said: CounterError) => void,
  ): Promise<void>;
  reloadTables(splitRead?: boolean): Promise<void>;
  rememberOrderParty(): void;
  loadPartyBills(
    balance?: BillBalance,
    follow?: boolean,
    background?: boolean,
    splitRead?: boolean,
  ): Promise<ReadBills>;
  loadLinesAndBills(
    balance?: BillBalance,
    follow?: boolean,
    splitRead?: boolean,
  ): Promise<[boolean, ReadBills]>;
  followBillsRead(
    answer: ReadBills,
    before: readonly PartyBill[],
    opening?: boolean,
    splitRead?: boolean,
  ): Promise<void>;
  refreshBillDraft(splitRead?: boolean): Promise<void>;
  scheduleBillDraftRefresh(): void;
  chooseBill(billId: string): void;
}

export class TillTableSplit {
  constructor(
    private readonly readLimitMs: number,
    private readonly host: TillTableSplitHost,
  ) {}

  get panel(): { readonly partyId: string; readonly reloading?: boolean } | undefined {
    return this.#splitPanel;
  }

  readonly #splitTablePrompts = new WeakMap<object, PartyComposition | null>();
  /** Each selected bill's edit state when it joined the selection, or null if it had none then. */
  readonly #splitObservations = new WeakMap<object, Map<string, BillEditExpected | null>>();
  /** The edit state a refused press was told, for a bill whose drafts have not been read. */
  readonly #splitToldEdits = new WeakMap<object, Map<string, BillEditExpected>>();
  /** A refusal that named someone else's edit, which a press does not send over (D4), and the
   * state this till knew when it came. */
  readonly #splitToldHolders = new WeakMap<
    object,
    Map<string, { name: string; edit: BillEditExpected; before: BillEditExpected | null }>
  >();
  /** Which screen a panel opened on: its send event's path is gone by the time a refusal answers. */
  readonly #splitScreens = new WeakMap<object, TillTableOrderScreen>();
  #splitRefusalSaid?: CounterError;
  /** The latest refused press's reads. They end with its visit or at the next press, and a read
   * started as one of them keeps that record, so what happens to it never reaches a later read. */
  #splitRefusalReads?: SplitRefusalReads;

  /** The refused press whose reads this screen is waiting on, if it is still looking at that party. */
  get splitRefusalReading(): SplitRefusalReads | undefined {
    const reads = this.#splitRefusalReads;
    return reads !== undefined &&
      reads.partyId === this.host.orderParty()?.id &&
      (reads.running > 0 || reads.rowsOwed)
      ? reads
      : undefined;
  }

  endSplitRefusalReads(reason?: string): void {
    this.#splitRefusalReads?.ended.abort(reason);
    this.#splitRefusalReads = undefined;
  }

  /** A refused press's reads that the till leaving the page ended, to run again once it is back. */
  #splitReadsOnPutBack?: () => void;

  /** A press's refusal reads and what they say. Ended by the till leaving the page, they start again
   * once it is back, since the waiter may still be looking at that order. */
  async #pressRefusalReads<T>(
    partyId: string,
    reads: (live: () => boolean) => Promise<T>,
  ): Promise<T | undefined> {
    let offPage = false;
    const said = await this.#whileSplitRefusalReads(partyId, async (ended) => {
      const result = await reads(() => !ended.aborted);
      offPage = ended.reason === SPLIT_READS_OFF_PAGE;
      return result;
    });
    if (!offPage) return said;
    if (this.host.isConnected()) return this.#pressRefusalReads(partyId, reads);
    return new Promise((resolve) => {
      this.#splitReadsOnPutBack = () => resolve(this.#pressRefusalReads(partyId, reads));
    });
  }

  #splitRefusalReadsFor(partyId: string): SplitRefusalReads {
    if (this.#splitRefusalReads?.partyId === partyId) return this.#splitRefusalReads;
    this.endSplitRefusalReads();
    return (this.#splitRefusalReads = {
      partyId,
      running: 0,
      rowsOwed: false,
      ended: new AbortController(),
    });
  }

  async #whileSplitRefusalReads<T>(
    partyId: string,
    reads: (ended: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const own = this.#splitRefusalReadsFor(partyId);
    own.running++;
    try {
      return await reads(own.ended.signal);
    } finally {
      own.running--;
    }
  }

  /** A read still out at the limit counts as failed; its later answer cannot replace state. */
  async splitRefusalRead<T>(
    read: (signal?: AbortSignal) => Promise<T>,
    stop?: AbortSignal,
    splitRead = false,
  ): Promise<T> {
    const bounds = this.draftReadBounds(splitRead);
    if (bounds === undefined && stop === undefined) return read();
    const stopped =
      stop === undefined
        ? bounds?.stop
        : bounds?.stop === undefined
          ? stop
          : AbortSignal.any([stop, bounds.stop]);
    const limit = limited(this.readLimitMs, stopped);
    try {
      return await Promise.race([
        read(limit.signal),
        pause(limit.signal).then(() => {
          throw new DOMException("A split read ended", "AbortError");
        }),
      ]);
    } finally {
      limit.done();
    }
  }

  onSplitTableOpen(event: Event): void {
    const { prompt } = (event as CustomEvent<{ prompt: object }>).detail;
    this.#splitTablePrompts.set(prompt, this.host.partyComposition([]));
    this.#openSplitRead(event, prompt);
  }

  onSplitTableObserve(event: Event): void {
    const { prompt, billIds } = (event as CustomEvent<{ prompt: object; billIds: string[] }>)
      .detail;
    const kept = this.#splitObservations.get(prompt);
    this.#splitObservations.set(
      prompt,
      new Map(
        billIds.map((id) => [
          id,
          kept?.has(id) === true ? kept.get(id)! : this.host.billEditIfReady(id),
        ]),
      ),
    );
  }

  /** The waiter has just acted on this state or been stopped to look at it, so the next press
   * compares against it. */
  observeAnew(prompt: object, billId: string): void {
    const observed = this.#splitObservations.get(prompt);
    if (observed?.has(billId) === true) observed.set(billId, this.host.billEditIfReady(billId));
  }

  /** The first selected bill whose edit state is not what it was when the waiter ticked it. One
   * with none then has changed once its state arrives, and not while it has not. */
  #splitBillChanged(observed: Map<string, BillEditExpected | null>, ids: string[]) {
    return ids.find((id) => {
      const seen = observed.get(id);
      if (seen === null) return this.host.billEditIfReady(id) !== null;
      return seen !== undefined && !this.host.billChoiceMatches(seen);
    });
  }

  /** What a press names for a selected bill. With nothing known, the state of a bill nobody has
   * edited: the server refuses it if the bill's is another. */
  #splitPressEdit(
    prompt: object,
    observed: Map<string, BillEditExpected | null>,
    billId: string,
  ): BillEditExpected {
    return (
      observed.get(billId) ??
      this.#splitToldEdits.get(prompt)?.get(billId) ?? {
        billId,
        editorVersion: 0,
        draftId: null,
        draftRevision: null,
      }
    );
  }

  #noteSplitToldEdit(prompt: object | undefined, edit: BillEditState | undefined): void {
    if (prompt === undefined || edit === undefined) return;
    const expected: BillEditExpected = {
      billId: edit.billId,
      editorVersion: edit.editorVersion,
      draftId: edit.draftId,
      draftRevision: edit.draftRevision,
    };
    const told = this.#splitToldEdits.get(prompt) ?? new Map<string, BillEditExpected>();
    const holders =
      this.#splitToldHolders.get(prompt) ??
      new Map<string, { name: string; edit: BillEditExpected; before: BillEditExpected | null }>();
    this.#splitToldEdits.set(prompt, told);
    this.#splitToldHolders.set(prompt, holders);
    if (edit.editorId == null || edit.editorId === this.host.sessionPersonId()) {
      told.set(edit.billId, expected);
      holders.delete(edit.billId);
    } else {
      told.delete(edit.billId);
      holders.set(edit.billId, {
        name: edit.editorName ?? "",
        edit: expected,
        before: this.host.billEditIfReady(edit.billId),
      });
    }
  }

  /** The holder a refusal named on a selected bill, until a read brings a state newer than it. */
  #splitToldHolder(prompt: object, ids: string[]): string | undefined {
    const holders = this.#splitToldHolders.get(prompt);
    const same = (a: BillEditExpected | null, b: BillEditExpected | null) =>
      a === b ||
      (a !== null &&
        b !== null &&
        a.editorVersion === b.editorVersion &&
        a.draftId === b.draftId &&
        a.draftRevision === b.draftRevision);
    for (const id of ids) {
      const holder = holders?.get(id);
      const now = this.host.billEditIfReady(id);
      if (holder !== undefined && (same(now, holder.before) || same(now, holder.edit)))
        return holder.name;
    }
    return undefined;
  }

  #splitPanel?: {
    prompt: object;
    partyId: string;
    screen: TillTableOrderScreen;
    reloading?: boolean;
  };
  /** Whose answer the host's split read may hold, which outlives the panel for a refusal's reopen. */
  #splitReadParty?: string;
  /** What this till knew when the last sources read started, or nothing if that read failed or was
   * dropped. Outlives the panel: what is read while it is closed must not count as seen. */
  #splitReadAgainst?: { bills: string; revision: number | undefined };
  #splitReadGeneration = 0;
  #splitReadAbort?: AbortController;

  #openSplitRead(event: Event, prompt: object): void {
    const party = this.host.orderParty();
    this.leaveSplitRead();
    this.host.setSplitRead(null);
    const screen = event.composedPath()[0] as TillTableOrderScreen;
    // The screen draws its new step before this app's next update reaches it, and what it draws
    // from an earlier answer would stay on the panel.
    screen.splitRead = null;
    if (party === null) return;
    this.#splitScreens.set(prompt, screen);
    this.#watchSplitPanel(prompt, party.id, screen);
    void this.#readSplitSources(party.id);
  }

  #watchSplitPanel(prompt: object, partyId: string, screen: TillTableOrderScreen): void {
    this.#splitPanel = { prompt, partyId, screen };
    this.#splitReadParty = partyId;
    if (this.host.draftSync() === undefined) this.host.scheduleBillDraftRefresh();
  }

  /** Sending closed the panel, and with it the watch. Waits for the screen's answer: if it declines,
   * whatever panel it has open keeps its own watch. */
  async watchReopenedSplit(refusal: SplitRefusal): Promise<void> {
    const prompt = refusal.prompt;
    const screen = prompt === undefined ? undefined : this.#splitScreens.get(prompt);
    if (prompt === undefined || screen === undefined) return;
    await screen.updateComplete;
    const partyId = this.host.orderParty()?.id;
    if (refusal !== this.host.splitRefusal() || partyId === undefined) return;
    this.#watchSplitPanel(prompt, partyId, screen);
    const said = this.#splitRefusalSaid;
    const refusedAsStale =
      typeof said === "object" &&
      ("partyChanged" in said || ("code" in said && said.code === "party.out_of_date"));
    const read = refusedAsStale || this.#splitSeenMoved();
    this.#splitRefusalReadsFor(partyId).rowsOwed =
      read && typeof said === "object" && "partyChanged" in said;
    if (read) await this.#whileSplitRefusalReads(partyId, () => this.#readSplitSources(partyId));
  }

  /** Whether this till has been told anything the rows on the panel may not show. */
  #splitSeenMoved(): boolean {
    const against = this.#splitReadAgainst;
    if (against?.bills !== billsSeen(this.host.partyBills())) return true;
    const revision = this.host.orderParty()?.revision;
    const rows = this.host.splitRead();
    return (
      revision !== against.revision &&
      (rows === null || rows === "failed" || rows.partyRevision !== revision)
    );
  }

  /** Only ever starts a read: the host's split read is the one thing a press sends, and only a read's
   * answer writes it. */
  followSplitSeen(): void {
    const panel = this.#splitPanel;
    if (
      panel !== undefined &&
      this.host.orderParty()?.id === panel.partyId &&
      this.#splitSeenMoved()
    )
      void this.#readSplitSources(panel.partyId);
  }

  onSplitRefusalDeclined(event: Event): void {
    const { refusal } = (event as CustomEvent<SplitRefusalDeclinedDetail>).detail;
    if (refusal !== this.host.splitRefusal()) return;
    this.host.setSplitRefusal(null);
    this.host.setErrorKey(this.#splitRefusalSaid);
    if (refusal.prompt !== undefined && this.#splitPanel?.prompt === refusal.prompt)
      this.leaveSplitRead();
  }

  async #readSplitSources(partyId: string): Promise<void> {
    this.#splitReadAbort?.abort();
    const controller = (this.#splitReadAbort = new AbortController());
    const generation = ++this.#splitReadGeneration;
    this.#splitReadAgainst = {
      bills: billsSeen(this.host.partyBills()),
      revision: this.host.orderParty()?.revision,
    };
    try {
      const read = await this.splitRefusalRead(
        (signal) => this.host.api().getSplitSources(partyId, { signal }),
        controller.signal,
      );
      if (generation === this.#splitReadGeneration) {
        this.#splitReadAbort = undefined;
        this.host.setSplitRead(read);
        this.#settleSplitRows();
        this.host.setSplitRowsUnread(null);
        this.#followSplitAnswer(read);
      }
    } catch {
      if (generation === this.#splitReadGeneration) {
        this.#splitReadAbort = undefined;
        this.#splitReadAgainst = undefined;
        if (this.host.splitRead() === null) this.host.setSplitRead("failed");
        if (this.#splitRefusalReads?.rowsOwed === true)
          this.host.setSplitRowsUnread(this.host.splitRefusal());
        this.#settleSplitRows();
      }
    }
  }

  #settleSplitRows(): void {
    if (this.#splitRefusalReads !== undefined) this.#splitRefusalReads.rowsOwed = false;
  }

  leaveSplitRead(): void {
    this.#splitPanel = undefined;
    this.#settleSplitRows();
    this.#splitReadGeneration++;
    if (this.#splitReadAbort !== undefined) this.#splitReadAgainst = undefined;
    this.#splitReadAbort?.abort();
    this.#splitReadAbort = undefined;
  }

  followSplitBills(bills: readonly PartyBill[]): void {
    this.followSplitSeen();
    if (
      this.#splitPanel !== undefined &&
      this.host.activeTabId() === undefined &&
      billToShow(undefined, bills) !== undefined
    )
      void this.#reloadSplitParty();
  }

  /** An answer can be newer than the bills list, whose rows the panel's are joined with. */
  #followSplitAnswer(read: SplitSources): void {
    const known = new Set(this.host.partyBills().map((bill) => bill.workingOrderId));
    if (
      read.bills.some(({ billId }) => !known.has(billId)) ||
      (this.host.activeTabId() === undefined && read.bills.length > 0)
    )
      void this.#reloadSplitParty();
  }

  /** A party with no sync stops being a special case the moment it has a bill: this makes the sync
   * and brings the drafts, so that bill's rows are drawn as any other's (D14). A background read,
   * so a failure leaves the rows alone and the timer's next read comes back here. */
  async #reloadSplitParty(): Promise<void> {
    const panel = this.#splitPanel;
    if (panel === undefined || panel.reloading === true) return;
    panel.reloading = true;
    const visit = this.host.orderVisit();
    try {
      // A panel closed during these reads leaves a party that still needs its bill and sync. A
      // split's own reads can overtake them, which is why it asks for the bill too (#followSplit).
      await this.host.reloadTables(true);
      if (visit !== this.host.orderVisit()) return;
      this.host.rememberOrderParty();
      const before = this.host.partyBills();
      const answer = await this.host.loadPartyBills(undefined, false, true, true);
      if (visit !== this.host.orderVisit()) return;
      await this.host.followBillsRead(answer, before, true, true);
    } finally {
      panel.reloading = false;
    }
  }

  /** What a press needs of its panel. While the panel is open or a refusal has brought it back, the
   * visit, the bill on screen and its sync may have moved under it, and the press names its own bills.
   * A prompt carried anywhere else keeps what it opened with, for the comparison to refuse. */
  #splitPress(prompt: object, partyRevision: number): PartyComposition | null | undefined {
    const opened = this.#splitTablePrompts.get(prompt);
    if (opened == null) return opened;
    const revisions = { ...opened.revisions, expectedPartyRevision: partyRevision };
    return this.#splitPanel?.prompt === prompt
      ? {
          ...opened,
          revisions,
          visit: this.host.orderVisit(),
          sync: this.host.draftSync(),
          billId: this.host.activeTabId(),
        }
      : { ...opened, revisions };
  }

  /** A party gaining its first bill, or the bill on screen its first draft, moves these behind a
   * press, which names its own bills. A press made before the draft knew nothing of it, so its
   * arrival is not a change here: D20's comparison judges the edit state it brings. */
  #withFirstBill(asked: PartyComposition): PartyComposition {
    if (asked.billId === undefined)
      return { ...asked, sync: this.host.draftSync(), billId: this.host.activeTabId() };
    return asked.sync === undefined ? { ...asked, sync: this.host.draftSync() } : asked;
  }

  async onSplitTable(event: Event, confirmed?: PartyComposition): Promise<void> {
    const { tableId, selection, guestCounts, prompt, partyRevision } = (
      event as CustomEvent<SplitTableDetail>
    ).detail;
    const party = this.host.orderParty();
    if (party === null) return;
    this.endSplitRefusalReads();
    const looseIds = selection.loose.map((source) => source.billId);
    const selected = [...new Set([...selection.wholeBillIds, ...looseIds])].sort();
    const observed =
      prompt === undefined
        ? undefined
        : (this.#splitObservations.get(prompt) ?? new Map<string, BillEditExpected | null>());
    const asked =
      confirmed ??
      (prompt === undefined
        ? this.host.partyComposition([...selection.wholeBillIds, ...looseIds])
        : this.#splitPress(prompt, partyRevision));
    if (asked == null) {
      this.host.setErrorKey({ code: "draft.out_of_date" });
      return;
    }
    if (!this.host.billCompositionUnchanged(this.#withFirstBill(asked))) return;
    const stopIfChanged = async (): Promise<boolean> => {
      const changed =
        observed === undefined ? undefined : this.#splitBillChanged(observed, selected);
      if (changed === undefined) return false;
      await this.#pressRefusalReads(party.id, (live) =>
        this.#onSplitBillChanged(
          { tableId, guestCounts, prompt, selection },
          party.id,
          changed,
          "draft.out_of_date",
          live,
        ),
      );
      return true;
    };
    if (await stopIfChanged()) return;
    const holder = prompt === undefined ? undefined : this.#splitToldHolder(prompt, selected);
    if (holder !== undefined) {
      const said = { splitTaken: holder };
      this.#saySplitRefused({ tableId, guestCounts, prompt, selection }, said, said);
      return;
    }
    if (
      confirmed === undefined &&
      looseIds.length > 0 &&
      (await this.host.askDifferentPeople(
        () => this.host.ownBillsChange(() => this.onSplitTable(event, asked)),
        looseIds,
        () => this.#saySplitRefused({ tableId, guestCounts, prompt, selection }),
      ))
    )
      return;
    if (!this.host.billCompositionUnchanged(this.#withFirstBill(asked)) || (await stopIfChanged()))
      return;
    const sent = asked.sent;
    const visit = this.host.orderVisit();
    this.host.setErrorKey(undefined);
    this.host.setSplitRefusal(null);
    try {
      const answer = await asked.api.splitTable(
        party.id,
        tableId,
        selection,
        asked.revisions.expectedPartyRevision!,
        observed === undefined
          ? asked.expectedEdits
          : selected.map((id) => this.#splitPressEdit(prompt!, observed, id)),
        guestCounts,
      );
      this.host.setFloorCarried(carryRevisions(this.host.floorCarried(), answer.zoneRevisions));
    } catch (error) {
      const here = () =>
        this.host.api() === asked.api &&
        visit === this.host.orderVisit() &&
        !this.host.hasLeftParty(party.id, sent);
      if (!here()) return;
      const went = await this.#pressRefusalReads(party.id, (live) =>
        this.#onSplitRefused(
          error,
          { tableId, guestCounts, prompt, selection },
          party.id,
          () => here() && live(),
        ),
      );
      if (went !== true) return;
    }
    await this.#followSplit(asked, party, tableId, selection);
  }

  /** D17: the till stays with the staying party at its other table. */
  async #followSplit(
    asked: PartyComposition,
    party: TableParty,
    tableId: string,
    selection: SplitSelection,
  ): Promise<void> {
    const looseIds = selection.loose.map((source) => source.billId);
    const live = () => this.host.billCompositionCurrent(this.#withFirstBill(asked));
    const sent = asked.sent;
    if (!live()) return;
    if (this.host.activeTableId() === tableId)
      this.host.setActiveTableId(party.tableIds.find((id) => id !== tableId));
    await this.host.reloadTables(true);
    if (!live()) return;
    this.host.rememberOrderParty();
    const shown = this.host.activeTabId();
    if (shown === undefined)
      this.host.setBillAfterSplit({ partyId: party.id, visit: this.host.orderVisit() });
    const leftWhole = shown !== undefined && selection.wholeBillIds.includes(shown);
    let paidUnseen = false;
    if (leftWhole || (shown !== undefined && looseIds.includes(shown))) {
      const known = this.host.partyBills();
      const { bills: read } = await this.host.loadPartyBills(undefined, false, false, true);
      if (!live()) return;
      paidUnseen = !leftWhole && read === null;
      const remaining = read?.find((bill) => bill.workingOrderId === shown);
      // A bill just left paid counts as gone: `GET lines` refuses it, so its list would be empty.
      if (leftWhole || (remaining !== undefined && !owing(remaining))) {
        this.host.setBillGone(null);
        const next = billToShow(
          undefined,
          read ?? known.filter((bill) => !selection.wholeBillIds.includes(bill.workingOrderId)),
        );
        if (next !== undefined) this.host.chooseBill(next);
        else {
          this.host.setActiveTabId(undefined);
          if (read === null)
            this.host.setBillAfterSplit({ partyId: party.id, visit: this.host.orderVisit() });
        }
      }
    }
    const [, { bills: reread }] = await this.host.loadLinesAndBills(undefined, true, true);
    if (paidUnseen && live()) {
      if (reread === null)
        this.host.setBillAfterSplit({
          partyId: party.id,
          visit: this.host.orderVisit(),
          billId: shown,
        });
      const remaining = reread?.find((bill) => bill.workingOrderId === shown);
      const next = billToShow(undefined, reread ?? []);
      if (remaining !== undefined && !owing(remaining) && next !== undefined && next !== shown) {
        this.host.setBillGone(null);
        this.host.chooseBill(next);
        await this.host.loadLinesAndBills(undefined, true, true);
      }
    }
    if (
      this.host.api() === asked.api &&
      asked.session === this.host.operatorSession() &&
      !this.host.hasLeftParty(party.id, sent)
    )
      await this.host.refreshBillDraft(true);
  }

  /** D16: works out what to say, runs the row's reads, and only then says it. Answers true when the
   * reply was lost and the split went through. */
  async #onSplitRefused(
    error: unknown,
    sent: SplitSent,
    partyId: string,
    here: () => boolean,
  ): Promise<boolean> {
    const refused = error as
      | {
          code?: string;
          field?: string;
          billId?: unknown;
          tabId?: unknown;
          excess?: unknown;
          edit?: BillEditState;
        }
      | undefined;
    const code = refused?.code;
    const say = (said: CounterError, banner = said) => {
      if (here()) this.#saySplitRefused(sent, said, banner);
    };
    const side = refusedSplitSide(refused);
    if (side !== undefined) {
      this.#saySplitRefused(sent, "seat.guest_count_invalid", "seat.guest_count_invalid", side);
      return false;
    }
    if (code === undefined) {
      await this.host.reloadTables();
      if (!here()) return false;
      const row = this.host.tables().find((table) => table.id === sent.tableId);
      if (row !== undefined && row.party?.id !== partyId) return true;
      this.host.rememberOrderParty();
      await this.host.loadLinesAndBills();
      say("table.error");
      return false;
    }
    if (code === "party.out_of_date") {
      await this.host.onPartyOutOfDate(error, here, (said) => say(said));
      return false;
    }
    if (code === "draft.out_of_date" || code === "draft.taken_over") {
      this.#noteSplitToldEdit(sent.prompt, refused?.edit);
      await this.#onSplitBillChanged(sent, partyId, refused?.billId, code, here);
      return false;
    }
    if (this.host.copiedBillRefused(error, this.host.activeTabId())) {
      if (here()) this.#saySplitRefused(sent);
      return false;
    }
    const rereadBills = async () => {
      await this.host.loadPartyBills();
      if (here()) await this.#readSplitSources(partyId);
    };
    const checking = this.host.askBillDiscounts(error, {
      counter: false,
      wording: checkWording("split"),
      reread: rereadBills,
      closed: () => here() && this.#saySplitRefused(sent),
    });
    if (checking) {
      await checking;
      return false;
    }
    if (code === "tab.not_open" || code === "tab.line_not_found") {
      const bill = this.host.partyBills().find((each) => each.workingOrderId === refused?.tabId);
      await rereadBills();
      const banner = tableWriteError(error);
      say(bill === undefined ? banner : { splitChanged: billLabel(bill) }, banner);
      return false;
    }
    if (SPLIT_BILL_REFUSALS.has(code)) {
      const named = this.host.refusedBill(
        error,
        selectedBills(sent.selection),
        SPLIT_BILL_REFUSALS,
      );
      const said = billWriteError(error);
      await rereadBills();
      say(
        typeof said === "object" && "excess" in said
          ? {
              ...said,
              ...refusedBillIn(error),
              ...(named === undefined ? {} : { bill: named }),
              split: true,
            }
          : typeof said === "object" && "code" in said && named !== undefined
            ? { ...said, bill: named }
            : said,
      );
      return false;
    }
    say(tableWriteError(error));
    return false;
  }

  /** The banner only when no panel can come back: a party on one table is never offered one. */
  #saySplitRefused(
    sent: SplitSent,
    said?: CounterError,
    banner = said,
    side?: "staying" | "leaving",
  ): void {
    const { tableId, guestCounts, prompt, selection } = sent;
    const party = this.host.orderParty();
    if (party === null || party.tableIds.length < 2 || !party.tableIds.includes(tableId)) {
      this.host.setErrorKey(banner);
      return;
    }
    if (prompt !== undefined && said !== undefined && side === undefined)
      this.#splitObservations.delete(prompt);
    this.host.setErrorKey(undefined);
    this.#splitRefusalSaid = said;
    const counts = {
      tableId,
      selection,
      staying: guestField(guestCounts.staying),
      leaving: guestField(guestCounts.leaving),
      ...(prompt === undefined ? {} : { prompt }),
    };
    this.host.setSplitRefusal(
      side !== undefined
        ? { ...counts, field: side, message: t("seat.guest_count_invalid") }
        : {
            ...counts,
            message:
              said === undefined
                ? null
                : errorText(
                    said,
                    this.host.tableMenus(),
                    this.host.tables(),
                    undefined,
                    this.host.checkTimeOffered(),
                    "panel",
                  ),
          },
    );
  }

  /** D16: nothing was sent or the server refused, so the drafts are read again and the panel reopens
   * with its ticks. The waiter is now looking at the new state, so a retry compares against that. */
  async #onSplitBillChanged(
    sent: SplitSent,
    partyId: string,
    billId: unknown,
    code: "draft.out_of_date" | "draft.taken_over",
    live: () => boolean,
  ): Promise<void> {
    const visit = this.host.orderVisit();
    const bill = this.host.partyBills().find((each) => each.workingOrderId === billId);
    this.host.setErrorKey(undefined);
    this.host.setSplitRefusal(null);
    await this.host.refreshBillDraft();
    if (!live() || visit !== this.host.orderVisit() || this.host.orderParty()?.id !== partyId)
      return;
    if (bill === undefined) this.host.setErrorKey({ code });
    else this.#saySplitRefused(sent, { splitChanged: billLabel(bill) }, { code });
  }

  draftReadBounds(splitRead = false): DraftReadBounds | undefined {
    const refusal = this.splitRefusalReading;
    return refusal === undefined && !splitRead
      ? undefined
      : { limitMs: this.readLimitMs, stop: refusal?.ended.signal };
  }

  /** A new language draws a new screen, which reopens no panel for a refusal it is handed at birth.
   * One held when the language was chosen goes silently; one that landed since has only flashed by,
   * so the banner keeps it. */
  dropSplitRefusalForLanguage(asked: SplitRefusal | null): void {
    const refusal = this.host.splitRefusal();
    if (refusal === null) return;
    if (refusal !== asked) this.host.setErrorKey(this.#splitRefusalSaid);
    this.host.setSplitRefusal(null);
  }

  resumeRefusalReads(): void {
    const putBack = this.#splitReadsOnPutBack;
    this.#splitReadsOnPutBack = undefined;
    putBack?.();
  }

  endOffPage(): void {
    const panel = this.#splitPanel;
    const refusal = this.host.splitRefusal();
    if (
      panel !== undefined &&
      refusal !== null &&
      refusal.prompt === panel.prompt &&
      this.#splitReadAbort !== undefined
    ) {
      const api = this.host.api();
      this.#splitReadsOnPutBack = () => {
        if (
          this.host.api() !== api ||
          this.#splitPanel !== panel ||
          this.host.splitRefusal() !== refusal ||
          this.host.orderParty()?.id !== panel.partyId ||
          !panel.screen.isConnected
        )
          return;
        this.host.scheduleBillDraftRefresh();
        void this.watchReopenedSplit(refusal);
      };
      this.#splitReadAbort.abort();
      this.#splitReadAgainst = undefined;
    }
    this.endSplitRefusalReads(SPLIT_READS_OFF_PAGE);
  }

  resetReadIfPartyChanged(): void {
    if (this.#splitReadParty !== undefined && this.#splitReadParty !== this.host.orderParty()?.id) {
      this.leaveSplitRead();
      this.#splitReadParty = undefined;
      this.#splitReadAgainst = undefined;
      this.host.setSplitRead(null);
    }
  }

  leaveDisconnectedPanel(): void {
    // A screen out of the page cannot say it left the panel: its event no longer reaches this app.
    // Unless it holds a refusal: that waits for it to be put back, when the panel reopens.
    if (
      this.#splitPanel?.screen.isConnected === false &&
      this.#splitPanel.prompt !== this.host.splitRefusal()?.prompt
    )
      this.leaveSplitRead();
  }
}
