import type { DraftScope, LeaveController } from "@waitron/ui";
import type { TillApi } from "../api/client.js";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { BillBalance, TillSaleResult } from "../api/payments-api.js";
import type { FormFactor } from "../layout.js";
import type { OtherDraft, TakeOverDraftDetail } from "../screens/till-table-order-screen.js";
import type { ReadBills } from "../till-app-helpers.js";
import { localBill, type LocalBill, type ReleasedBill } from "./bar-tables.js";
import { NO_LONGER_APPLIES } from "./bill-discounts-controller.js";
import { billEditChanged } from "./bill-edit-changed.js";
import type { CounterError } from "./counter-error.js";
import { fromDraftLine } from "./draft-lines.js";
import {
  DraftSync,
  TABLE_REQUEST_LIMIT_MS,
  type DraftRefused,
  type DraftSaveOutcome,
  type RetainedDraftCandidate,
} from "./draft-sync.js";
import { draftRefusalError, lostNothing, takeOverRefusalError } from "./refusal-errors.js";
import {
  placeCarriedLines,
  wireDraftPlacement,
  type draftPlacementContext,
} from "./table-draft-placement.js";
import { BILL_LEFT_REFUSALS } from "./table-refusals.js";
import type { OpenedDraft } from "./till-app-types.js";
import type { TillMenuOffers } from "./till-menu-offers.js";
import type { TillTableSplit } from "./till-table-split.js";
import type { OrderLine, WorkingOrderStore } from "./working-order.js";

interface TillTableDraftHost {
  api(): TillApi;
  operatorSession(): number;
  sessionPersonId(): string;
  orderVisit(): number;
  isConnected(): boolean;
  operatorName(): string;
  formFactor(): FormFactor | undefined;
  activeTableId(): string | undefined;
  activeTabId(): string | undefined;
  orderParty(): TableParty | null;
  partyBills(): readonly PartyBill[];
  billBalance(): BillBalance | null;
  tableProducts(): readonly TillProduct[];
  tableZoneId(): string | undefined;
  tableMenuActive(): boolean;
  menuOffers(): TillMenuOffers;
  coordinator(): LeaveController["coordinator"];
  redraw(): void;
  errorKey: CounterError | undefined;
  resetPartylessDraft(): void;
  endingRefusals(tableOrder: WorkingOrderStore): void;
  clearUnlistedDraftStations(): void;
  draftPlacementContext(lines: readonly OrderLine[]): ReturnType<typeof draftPlacementContext>;
  live(): boolean;
  pollWithoutDraft(): boolean;
  rereadBillsOnTimer(): Promise<void>;
  rereadOpenTableOrder(live: boolean): Promise<void>;
  splitOpen(): boolean;
  draftReadBounds: TillTableSplit["draftReadBounds"];
  observeSplitTakeover: TillTableSplit["observeAnew"];
  clearTakeoverRefusal(): void;
  refuseTakeover(said: CounterError, billId: string | undefined): void;
  takeoverAnswered(): void;
  showSavedInvoice(billId: string, invoice: TillSaleResult): void;
  recoverSettlingEdit(billId: string, error: unknown, current: () => boolean): Promise<boolean>;
  discountQuestionOpen(): boolean;
  readBillsToFollow(): Promise<ReadBills>;
  ownBillsChanges(): number;
  leftBillRetained(sync: DraftSync): boolean | undefined;
  latestTablesRead(): number;
  refreshTables(): Promise<boolean>;
  holdingReload<T>(work: () => Promise<T>): Promise<T>;
}

export class TillTableDraft {
  constructor(
    private readonly floorLimitMs: number,
    private readonly host: TillTableDraftHost,
  ) {}

  get sync(): DraftSync | undefined {
    return this.#draftSync;
  }

  get ready(): boolean {
    return this.#draftReady;
  }

  get readDone(): Promise<void> | undefined {
    return this.#billDraftReadDone;
  }

  get resolvingCandidate(): DraftSync | null {
    return this.#resolvingCandidate;
  }

  releasedBills(): LocalBill[] {
    return this.#released.map((each) => each.bill);
  }

  tablesAnswered(number: number): void {
    this.#forgetReleased((each) => (each.savedBefore ?? number) < number);
  }

  dropOnDisconnect(): void {
    this.#draftSync?.drop();
  }

  forgetCandidateScope(): void {
    this.#candidateScope = undefined;
  }

  disconnect(): void {
    clearTimeout(this.#billDraftTimer);
    this.#candidateScope?.dispose();
    this.forgetCandidateScope();
  }

  #draftSync?: DraftSync;
  /** Drafts left for another party's table, each settling once its save has answered. */
  #leavingDrafts = new Map<DraftSync, Promise<void>>();
  /** Left drafts whose save got no answer, by party. Each is shown again, and saved, only when its
   * party opens for the person who made it; a sign-out sends that person's and drops the rest; a
   * sign-in by someone else and a server switch drop them. */
  #unsavedDrafts = new Map<string, DraftSync>();
  /** D10: bills left for another table, in release order, each keeping its answer for the bar until
   * a floor read started after its save answered (`savedBefore`) has been applied, or while its
   * failed save sits in the unsaved drafts. */
  #released: ReleasedBill[] = [];
  /** Each released draft's record, so a record does not keep its draft, store and client alive. */
  readonly #releasedRecords = new WeakMap<DraftSync, ReleasedBill>();
  readonly candidates = new Map<string, RetainedDraftCandidate>();
  #resolvingCandidate: DraftSync | null = null;
  #draftReady = false;
  #leftBillWaiting?: { sync: DraftSync; refusal: DraftRefused };
  #billDraftTimer?: ReturnType<typeof setTimeout>;
  #billDraftReading?: DraftSync;
  #billDraftReadDone?: Promise<void>;
  readonly candidateOwner = {};
  #candidateScope?: DraftScope<string>;
  #candidateObserved = "[]";

  syncCandidateProtection(): void {
    if (!this.host.isConnected()) return;
    if (this.#candidateScope === undefined) {
      this.#candidateScope = this.host.coordinator().register({
        id: this.candidateOwner,
        current: () => JSON.stringify([...this.candidates.keys()]),
        snapshot: (value) => value,
        equal: (a, b) => a === b,
        restore: () => undefined,
      });
      this.#candidateScope.commit("[]");
      this.#candidateObserved = "[]";
    }
    const current = JSON.stringify([...this.candidates.keys()]);
    if (current !== this.#candidateObserved) {
      this.#candidateObserved = current;
      this.#candidateScope.changed();
    }
  }

  /** Takes the draft off the screen and lets its save answer in the background. Its own `onRefused`
   * no longer speaks once it is not the shown draft, so the outcome is said here. */
  release(sync: DraftSync): void {
    this.#draftSync = undefined;
    this.#draftReady = false;
    this.host.redraw();
    if (sync.edit === null) {
      sync.drop();
      return;
    }
    const session = this.host.operatorSession();
    const ownEditWaiting = sync.ownEditWaiting;
    const tableId = this.host.activeTableId();
    if (tableId !== undefined) {
      const record = {
        personId: sync.personId,
        bill: localBill({ partyId: sync.partyId, tableId, billId: sync.billId }, sync.store, sync),
      };
      this.#releasedRecords.set(sync, record);
      this.#released.push(record);
    }
    this.#leavingDrafts.set(
      sync,
      sync.flush().then((saved) => {
        if (!this.#leavingDrafts.delete(sync)) return;
        if (saved === "failed" && session === this.host.operatorSession())
          this.#unsavedDrafts.set(sync.partyId, sync);
        if (session === this.host.operatorSession()) this.#settleReleased(sync, saved);
        sync.drop();
        if (
          session !== this.host.operatorSession() ||
          saved === "saved" ||
          lostNothing(saved, ownEditWaiting)
        )
          return;
        if (saved === "failed") {
          if (this.host.errorKey === undefined) this.host.errorKey = "table.draft_save_failed";
        } else if (saved.refused !== "session.required")
          this.host.errorKey = draftRefusalError(saved);
      }),
    );
  }

  /** Keep a saved bill on the bar until a tables read started after the save answers. */
  #settleReleased(sync: DraftSync, saved: DraftSaveOutcome): void {
    const record = this.#releasedRecords.get(sync);
    if (record === undefined || !this.#released.includes(record) || saved === "failed") return;
    if (saved === "saved") record.savedBefore = this.host.latestTablesRead();
    else this.#forgetReleased((each) => each === record);
    if (this.host.formFactor() !== "till") void this.host.refreshTables();
  }

  #forgetReleased(gone: (record: ReleasedBill) => boolean): void {
    const kept = this.#released.filter((each) => !gone(each));
    if (kept.length === this.#released.length) return;
    this.#released = kept;
    this.host.redraw();
  }

  async savesOutFor(partyId: string | undefined): Promise<void> {
    await Promise.all(
      [...this.#leavingDrafts].filter(([sync]) => sync.partyId === partyId).map(([, out]) => out),
    );
  }

  async open(session: number, splitRead = false): Promise<OpenedDraft> {
    this.drop();
    this.host.resetPartylessDraft();
    if (session !== this.host.operatorSession()) return undefined;
    const party = this.host.orderParty();
    const billId = this.host.activeTabId();
    if (party === null || billId === undefined) return { sync: undefined, read: true };
    const kept = this.#unsavedDrafts.get(party.id);
    this.#unsavedDrafts.delete(party.id);
    kept?.drop();
    if (kept !== undefined) {
      const record = this.#releasedRecords.get(kept);
      this.#forgetReleased((each) => each === record);
    }
    const sync: DraftSync = new DraftSync({
      api: this.host.api(),
      partyId: party.id,
      billId,
      personId: this.host.sessionPersonId(),
      candidates: this.candidates,
      rebuild: (lines) => {
        const lookup = this.host.menuOffers().tableSetMenuLookup(billId);
        return lines.map((line) =>
          fromDraftLine(
            line,
            this.host.menuOffers().tableOffers.byId,
            this.host.menuOffers().tableOffers.versions,
            lookup,
          ),
        );
      },
      onSaved: (snapshot) => {
        if (sync !== this.#draftSync || !this.host.isConnected()) return;
        if (snapshot.invoice !== undefined) this.host.showSavedInvoice(billId, snapshot.invoice);
        this.host.redraw();
      },
      onSaveFailed: (error) => {
        const current = () => sync === this.#draftSync && this.host.activeTabId() === billId;
        void this.host.recoverSettlingEdit(billId, error, current).then((asking) => {
          const code = (error as { code?: unknown } | null)?.code;
          if (!asking && current() && code === NO_LONGER_APPLIES) this.host.errorKey = { code };
        });
      },
      onReplaced: () => {
        if (sync !== this.#draftSync) return;
        this.host.menuOffers().markDraftRefreshDue();
        this.host.menuOffers().reconcileDraft();
      },
      onRefused: (code, ownerName) =>
        this.#onDraftRefused(sync, {
          refused: code,
          ...(ownerName === undefined ? {} : { ownerName }),
        }),
      requestLimitMs: TABLE_REQUEST_LIMIT_MS,
    });
    wireDraftPlacement(sync.store, (lines) => this.host.draftPlacementContext(lines));
    this.#draftSync = sync;
    this.host.endingRefusals(sync.store);
    this.syncBillStatus();
    // Subscribed before any screen, so a line's mark is set before the draft is drawn.
    sync.store.subscribe(() => {
      if (sync === this.#draftSync) {
        this.host.redraw();
        this.host.menuOffers().markDraft(undefined, false);
        if (this.host.menuOffers().tableMenuPending) this.host.menuOffers().followTableMenu();
      }
    });
    return { sync, read: await sync.load(this.host.draftReadBounds(splitRead)) };
  }

  syncBillStatus(): void {
    const sync = this.#draftSync;
    const bill = this.host
      .partyBills()
      .find((row) => row.partyId === sync?.partyId && row.workingOrderId === sync.billId);
    if (sync === undefined) return;
    // Either read can fail after the cancel, so the mark on one is enough.
    const balance = this.host.billBalance();
    const waiting =
      balance?.workingOrderId === sync.billId && balance.cancelled === true ? balance : undefined;
    const known = bill ?? waiting;
    if (known === undefined) return;
    // The box takes no dish on a cancelled bill, and one with no receipt stays open while it holds
    // money.
    const cancelled = bill?.cancelled === true || waiting !== undefined;
    sync.billStatus = known.status === "open" && cancelled ? "abandoned" : known.status;
  }

  resume(): void {
    const session = this.host.operatorSession();
    const party = this.host.orderParty()?.id;
    if (![...this.#leavingDrafts.keys()].some((sync) => sync.partyId === party)) {
      void this.open(session).then((opened) => this.show(opened));
      return;
    }
    void this.savesOutFor(party).then(async () => {
      if (
        session !== this.host.operatorSession() ||
        this.host.orderParty()?.id !== party ||
        this.#draftSync !== undefined
      )
        return;
      this.show(await this.open(session));
    });
  }

  /** A draft that could not be read is not shown, so an empty one never stands in for it. A draft
   * another open has since replaced is left alone. */
  show(opened: OpenedDraft): void {
    if (opened === undefined || opened.sync !== this.#draftSync) return;
    this.#draftReady = opened.read;
    if (opened.sync !== undefined) this.scheduleRefresh();
    if (opened.read) this.host.clearUnlistedDraftStations();
    this.host.redraw();
    // Split a table's panel reads this in the background, and the next timed read tries again.
    if (!opened.read && !this.host.splitOpen()) this.host.errorKey = "table.draft_read_failed";
    else if (opened.read) this.host.menuOffers().reconcileDraft();
  }

  dropOthers(personId: string): void {
    if (this.#draftSync !== undefined && this.#draftSync.personId !== personId) this.drop();
    this.#forgetReleased((each) => each.personId !== personId);
    for (const sync of [...this.#leavingDrafts.keys()])
      if (sync.personId !== personId) {
        sync.drop();
        this.#leavingDrafts.delete(sync);
      }
    for (const [party, sync] of [...this.#unsavedDrafts])
      if (sync.personId !== personId) {
        sync.drop();
        this.#unsavedDrafts.delete(party);
      }
  }

  dropLeaving(): void {
    for (const sync of [...this.#leavingDrafts.keys(), ...this.#unsavedDrafts.values()])
      sync.drop();
    this.#leavingDrafts.clear();
    this.#unsavedDrafts.clear();
    this.#forgetReleased(() => true);
  }

  scheduleRefresh(): void {
    clearTimeout(this.#billDraftTimer);
    this.#billDraftTimer = setTimeout(() => {
      const refresh = this.host.live()
        ? this.host.rereadOpenTableOrder(true)
        : Promise.all([
            this.refresh(),
            this.host.rereadBillsOnTimer(),
            this.host.rereadOpenTableOrder(false),
          ]);
      void refresh.finally(() => {
        if (
          this.host.isConnected() &&
          (this.#draftSync !== undefined || this.host.pollWithoutDraft())
        )
          this.scheduleRefresh();
      });
    }, 15_000);
  }

  async refresh(splitRead = false): Promise<void> {
    const sync = this.#draftSync;
    if (
      sync === undefined ||
      this.#billDraftReading === sync ||
      !this.host.tableMenuActive() ||
      this.host.operatorName() === "" ||
      document.hidden
    )
      return;
    const session = this.host.operatorSession();
    const visit = this.host.orderVisit();
    const before = sync.edit;
    this.#billDraftReading = sync;
    let complete!: () => void;
    this.#billDraftReadDone = new Promise<void>((resolve) => {
      complete = resolve;
    });
    try {
      const loaded = await sync.load(
        this.host.draftReadBounds(splitRead) ?? { waitLimitMs: this.floorLimitMs },
      );
      if (
        !loaded ||
        sync !== this.#draftSync ||
        session !== this.host.operatorSession() ||
        visit !== this.host.orderVisit()
      )
        return;
      this.#draftReady = true;
      const edit = sync.edit;
      if (
        sync.candidate !== null &&
        edit?.editorId != null &&
        edit.editorId !== sync.personId &&
        (before?.editorId !== edit.editorId || before.editorVersion !== edit.editorVersion)
      ) {
        this.#onDraftRefused(sync, {
          refused: "draft.taken_over",
          ...(edit.editorName === null ? {} : { ownerName: edit.editorName }),
        });
      }
      this.host.redraw();
    } finally {
      if (this.#billDraftReading === sync) {
        this.#billDraftReading = undefined;
        this.#billDraftReadDone = undefined;
      }
      complete();
    }
  }

  /** Replaces a read already out, which may have been answered before the caller's change. A bill's
   * first read is left to answer: replaced, it would say the dishes could not be read. */
  async rereadNow(): Promise<void> {
    if (this.#draftReady) await this.#draftSync?.load({ waitLimitMs: this.floorLimitMs });
  }

  drop(): void {
    clearTimeout(this.#billDraftTimer);
    this.#draftSync?.drop();
    this.#draftSync = undefined;
    this.#draftReady = false;
    this.host.redraw();
  }

  /** At a point the person leaves the draft: an edit no save reached is said, unless the operator
   * session has ended by the time the save answers, since the next person may have signed in. */
  async flush(leaving = false): Promise<boolean> {
    const sync = this.#draftSync;
    if (sync === undefined) return true;
    const session = this.host.operatorSession();
    const ownEditWaiting = sync.ownEditWaiting;
    const saved = await sync.flush();
    if (leaving && lostNothing(saved, ownEditWaiting)) return true;
    if (
      saved !== "saved" &&
      (saved === "failed" ||
        (saved.refused !== "session.required" && !this.#billLeft(sync, saved))) &&
      session === this.host.operatorSession() &&
      sync === this.#draftSync
    )
      this.host.errorKey = saved === "failed" ? "table.draft_save_failed" : this.refusal(saved);
    return saved === "saved";
  }

  /** Relocation invalidates the old party's write scope; retain its candidate for review. */
  async followParty(splitRead = false): Promise<void> {
    const sync = this.#draftSync;
    if (
      sync === undefined ||
      (sync.partyId === this.host.orderParty()?.id && sync.billId === this.host.activeTabId())
    )
      return;
    const session = this.host.operatorSession();
    if (
      sync.partyId === this.host.orderParty()?.id &&
      this.#draftReady &&
      !(await this.flush(true))
    )
      return;
    if (this.#draftSync !== sync) return;
    const party = this.host.orderParty()?.id;
    await this.savesOutFor(party);
    if (this.#draftSync !== sync || this.host.orderParty()?.id !== party) return;
    this.show(await this.open(session, splitRead));
  }

  #onDraftRefused(sync: DraftSync, refusal: DraftRefused): void {
    const saidElsewhere =
      refusal.refused === "session.required" || refusal.refused === NO_LONGER_APPLIES;
    if (sync !== this.#draftSync || saidElsewhere) return;
    if (this.#billLeft(sync, refusal)) {
      void this.#followLeftBill(sync, refusal);
      return;
    }
    this.host.errorKey = draftRefusalError(refusal);
    const zoneId = this.host.tableZoneId();
    if (refusal.refused === "product.not_sold_separately" && zoneId !== undefined)
      void this.host.menuOffers().reloadTableOffers(zoneId);
  }

  /** A refusal the Check the discount sheet asks about is said there alone. */
  refusal(refusal: DraftRefused): CounterError | undefined {
    const asked = refusal.refused === NO_LONGER_APPLIES && this.host.discountQuestionOpen();
    return asked ? this.host.errorKey : draftRefusalError(refusal);
  }

  #billLeft(sync: DraftSync, { refused }: DraftRefused): boolean {
    return (
      BILL_LEFT_REFUSALS.has(refused) &&
      sync.billId === this.host.activeTabId() &&
      sync.partyId === this.host.orderParty()?.id
    );
  }

  /** The refusal may be the first sign that another till merged or moved the bill on screen: the
   * bills read lets the till move the screen and keep the unsaved lines for review.
   * A read that still shows the bill, or fails, says the refusal instead; one set aside for this
   * till's own change to the bills waits for that change to end. A draft the read drops whose lines
   * could not be kept for review says the refusal too. */
  async #followLeftBill(sync: DraftSync, refusal: DraftRefused): Promise<void> {
    const { setAside } = await this.host.readBillsToFollow();
    if (setAside !== undefined) {
      this.#leftBillWaiting = { sync, refusal };
      if (this.host.ownBillsChanges() === 0) this.followWaitingLeftBill();
      return;
    }
    if (
      (sync === this.#draftSync && sync.billId === this.host.activeTabId()) ||
      this.host.leftBillRetained(sync) === false
    )
      this.host.errorKey = draftRefusalError(refusal);
  }

  followWaitingLeftBill(): void {
    const waiting = this.#leftBillWaiting;
    this.#leftBillWaiting = undefined;
    if (waiting === undefined) return;
    if (waiting.sync !== this.#draftSync) {
      // As when the own change's refusal handling read the bills itself and dropped this draft.
      if (this.host.leftBillRetained(waiting.sync) === false)
        this.host.errorKey = draftRefusalError(waiting.refusal);
      return;
    }
    if (this.#billLeft(waiting.sync, waiting.refusal))
      void this.#followLeftBill(waiting.sync, waiting.refusal);
  }

  otherDrafts(shown: WorkingOrderStore | null): readonly OtherDraft[] {
    const sync = this.#draftSync;
    if (sync === undefined || shown !== sync.store) return [];
    const bill = this.host.partyBills().find((row) => row.workingOrderId === sync.billId);
    const copies = bill?.setMenuCopies;
    const key = {
      others: sync.others,
      offers: this.host.tableProducts(),
      copies: copies?.length ? copies : undefined,
    };
    const cached = this.#otherDraftViews;
    if (
      cached !== undefined &&
      cached.key.others === key.others &&
      cached.key.offers === key.offers &&
      cached.key.copies === key.copies
    )
      return cached.views;
    const lookup = this.host.menuOffers().tableOffers.setMenuLookup(bill);
    const views = sync.others.map((other) => ({
      id: other.id,
      revision: other.revision,
      ownerName: other.ownerName,
      takenFromYou: other.takenOverFrom?.personId === sync.personId,
      lines: other.lines.map((line) =>
        fromDraftLine(line, this.host.menuOffers().tableOffers.byId, undefined, lookup),
      ),
    }));
    this.#otherDraftViews = { key, views };
    return views;
  }

  #otherDraftViews?: {
    key: { others: unknown; offers: unknown; copies: unknown };
    views: readonly OtherDraft[];
  };

  async takeOver({ draftId, revision, billId, prompt }: TakeOverDraftDetail): Promise<void> {
    const sync = this.#draftSync;
    this.host.clearTakeoverRefusal();
    const refuse = (said: CounterError) => this.host.refuseTakeover(said, billId);
    try {
      if (sync === undefined) {
        refuse("table.error");
        return;
      }
      this.host.errorKey = undefined;
      const outcome =
        billId === undefined || billId === sync.billId
          ? await sync.takeOver(draftId, revision)
          : await sync.takeOverOn(billId, draftId, revision);
      if (sync !== this.#draftSync) return;
      if (outcome === "taken" || (typeof outcome === "object" && "taken" in outcome)) {
        if (billId !== undefined && prompt !== undefined)
          this.host.observeSplitTakeover(prompt, billId);
        return;
      }
      if (outcome === "unsaved") refuse(this.host.errorKey ?? "table.error");
      else if (outcome === "failed") refuse("table.error");
      else refuse(takeOverRefusalError(outcome.refused));
    } finally {
      this.host.takeoverAnswered();
    }
  }

  async resolveCandidate({
    candidate,
    apply,
  }: {
    candidate: RetainedDraftCandidate;
    apply: boolean;
  }): Promise<void> {
    const sync = this.#draftSync;
    if (sync === undefined || sync.candidate !== candidate || this.#resolvingCandidate === sync)
      return;
    if (!apply) {
      sync.resolveCandidate(null);
      this.host.redraw();
      return;
    }
    const expected = sync.expectedEdit;
    const session = this.host.operatorSession();
    const visit = this.host.orderVisit();
    this.#resolvingCandidate = sync;
    this.host.redraw();
    try {
      const read = await sync.load();
      if (
        session !== this.host.operatorSession() ||
        visit !== this.host.orderVisit() ||
        sync !== this.#draftSync ||
        sync.candidate !== candidate
      )
        return;
      if (!read) {
        this.host.errorKey = "table.draft_recovery_failed";
        return;
      }
      const current = sync.expectedEdit;
      if (expected === null || current === null || billEditChanged(expected, current)) {
        this.#onDraftRefused(sync, { refused: "draft.out_of_date" });
        return;
      }
      sync.resolveCandidate(candidate.lines);
    } finally {
      if (this.#resolvingCandidate === sync) this.#resolvingCandidate = null;
      this.host.redraw();
    }
  }

  /** A vanished bill's lines join any existing review; only the waiter applies them. */
  carryCandidate(personId: string, from: string, to: string): boolean {
    const fromKey = JSON.stringify([personId, from]);
    const toKey = JSON.stringify([personId, to]);
    const kept = this.candidates.get(fromKey);
    if (kept === undefined) return false;
    const destination = this.candidates.get(toKey);
    const lines = structuredClone([...(destination?.lines ?? [])]);
    const carried = structuredClone(kept.lines);
    placeCarriedLines(
      lines,
      carried,
      this.host.draftPlacementContext([...lines, ...carried]),
      destination !== undefined,
    );
    this.candidates.delete(fromKey);
    this.candidates.set(toKey, {
      ...(destination ?? kept),
      lines,
      billId: to,
      base: { billId: to, editorVersion: 0, draftId: null, draftRevision: null },
    });
    return true;
  }

  readonly #floorDraftSaves = new Map<string, { session: number; done: Promise<boolean> }>();

  readonly pendingFloorDraft = (partyId: string): Promise<boolean> | undefined => {
    const save = this.#floorDraftSaves.get(partyId);
    return save?.session === this.host.operatorSession() ? save.done : undefined;
  };

  flushForFloor(): Promise<boolean> {
    const sync = this.#draftSync;
    const partyId = sync?.ownEditWaiting ? sync.partyId : undefined;
    const done = this.flush(true).finally(() => {
      if (partyId !== undefined && this.#floorDraftSaves.get(partyId)?.done === done)
        this.#floorDraftSaves.delete(partyId);
    });
    if (partyId !== undefined)
      this.#floorDraftSaves.set(partyId, { session: this.host.operatorSession(), done });
    return done;
  }

  closeForSignOut(): Promise<void> | undefined {
    const sync = this.#draftSync;
    const unsaved = [...this.#unsavedDrafts.values()];
    this.#unsavedDrafts.clear();
    this.#forgetReleased(() => true);
    const own = unsaved.filter((each) => each.personId === this.host.sessionPersonId());
    for (const each of unsaved) if (!own.includes(each)) each.drop();
    const leaving = [...this.#leavingDrafts.keys(), ...own];
    if (sync !== undefined || leaving.length > 0) {
      this.#draftSync = undefined;
      this.#draftReady = false;
      return this.host
        .holdingReload(() => Promise.all([sync?.close(), ...leaving.map((each) => each.close())]))
        .then(() => {
          sync?.drop();
          for (const each of own) each.drop();
        });
    }
    return undefined;
  }
}
