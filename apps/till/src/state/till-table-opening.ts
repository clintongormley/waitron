import type { Dining } from "@waitron/shared";
import { navigationGuardFor } from "@waitron/ui";
import type { TillApi } from "../api/client.js";
import type { TillCourse } from "../api/device-session-api.js";
import {
  seatTableRequest,
  type PartyBill,
  type TableParty,
  type TableState,
} from "../api/floor-api.js";
import type { ZoneOffers } from "../api/menu-api.js";
import type { BillBalance } from "../api/payments-api.js";
import type { BuiltInScreen } from "../built-in-screens.js";
import type { FormFactor } from "../layout.js";
import type { StationChoices } from "../screens/station-choices.js";
import type { ReadBills } from "../till-app-helpers.js";
import type { TableAddress, TillNavigation } from "../till-navigation.js";
import { writeWithClosedZone, type LateSendPrompt } from "../widgets/late-send-prompts.js";
import type { MenuPick } from "../widgets/menu-browser.js";
import { owing } from "./bill-state.js";
import type { CounterError } from "./counter-error.js";
import { placeDraftLines, type DraftPlacement } from "./draft-place.js";
import type { DraftSync, RetainedDraftCandidate } from "./draft-sync.js";
import { startFirstRead, type FirstReadView } from "./first-read.js";
import {
  newestOpeningParty,
  type FloorOrderAction,
  type OpenTableDetail,
} from "./floor-job-actions.js";
import { seatedTables } from "./floor-table-opening.js";
import { shownUnder } from "./floor-today.js";
import type { MenuStatePoll } from "./menu-state-poll.js";
import { tableWriteError } from "./refusal-errors.js";
import { reopenedTo, type ItemsReopen } from "./reopened-bill.js";
import type { LateChange } from "./sent-line-change.js";
import { draftPlacementContext } from "./table-draft-placement.js";
import type { Drill, OpenedDraft } from "./till-app-types.js";
import type { TillMenuOffers } from "./till-menu-offers.js";
import type { OrderLine, WorkingOrderStore } from "./working-order.js";

export interface TillTableOpeningHost {
  api(): TillApi;
  updated(): Promise<unknown>;
  isConnected(): boolean;
  deviceMode(): boolean;
  formFactor(): FormFactor | undefined;
  activeTabKey(): BuiltInScreen | undefined;
  activeTableId(): string | undefined;
  activeTabId(): string | undefined;
  tables(): readonly TableState[];
  barFloor(): readonly TableState[];
  orderParty(): TableParty | null;
  courses(): readonly TillCourse[];
  tableOpening(): boolean;
  tableMenuFirstRead(): FirstReadView | undefined;
  sessionPersonId(): string;
  operatorSession(): number;
  orderVisit(): number;
  nextOrderVisit(): number;
  partylessDraft(): WorkingOrderStore;
  partylessDining(): Dining | null;
  draftSync(): DraftSync | undefined;
  draftReady(): boolean;
  tableZoneId(): string | undefined;
  reopenedByItems(): ItemsReopen | undefined;
  navigation(): TillNavigation;
  menuOffers(): TillMenuOffers;
  menuPoll(): MenuStatePoll;
  stationChoices(): StationChoices;
  draftCandidates(): Map<string, RetainedDraftCandidate>;
  setActiveTabKey(value: BuiltInScreen | undefined): void;
  setDrill(value: Drill | undefined): void;
  setTableOpening(value: boolean): void;
  setOpeningTableId(value: string | undefined): void;
  setTableMenuFirstRead(value: FirstReadView | undefined): void;
  setTableSelectedMenuId(value: string): void;
  setActiveTableId(value: string | undefined): void;
  setActiveTabId(value: string | undefined): void;
  setOrderParty(value: TableParty | null): void;
  setShownOnVisit(value: number): void;
  setErrorKey(value: CounterError | undefined): void;
  clearRefusals(): void;
  tableOrderTabKey(): "order" | undefined;
  resolveScreen(requested: string | null): BuiltInScreen | undefined;
  orderScreenShown(): boolean;
  inShell(): boolean;
  onTabSelect(tab: BuiltInScreen, fromHistory: boolean): void;
  loadFloorData(replaced: () => boolean): Promise<boolean>;
  deviceZoneAllows(zoneId: string): boolean;
  activeTab(): BuiltInScreen | undefined;
  allowsFloorAction(action: FloorOrderAction): boolean;
  clearErrorKeepingLateChange(): void;
  releaseDraft(sync: DraftSync): void;
  flushDraft(leaving: boolean): Promise<boolean>;
  floorDraftBill(party: TableParty): string | undefined;
  tableMenuActive(): boolean;
  runFloorOrderAction(
    action: FloorOrderAction,
    tableId: string,
    current: () => boolean,
  ): Promise<void>;
  lateChangeShown(): LateChange | undefined;
  rememberFloorReturnZone(): void;
  savesOutFor(partyId: string | undefined): Promise<void>;
  loadPartyBills(
    balance: BillBalance | undefined,
    follow: boolean,
    background?: boolean,
  ): Promise<ReadBills>;
  loadLinesAndBills(
    balance: BillBalance | undefined,
    follow: boolean,
  ): Promise<[boolean, ReadBills]>;
  loadTabLines(): Promise<boolean>;
  loadBillBalance(): Promise<boolean>;
  openDraft(session: number): Promise<OpenedDraft>;
  showDraft(opened: OpenedDraft): void;
  followBillsRead(answer: ReadBills, before: readonly PartyBill[], opening: boolean): Promise<void>;
  presentLateSend(prompt: LateSendPrompt): void;
  chooseBill(billId: string): void;
  refreshFloor(): Promise<boolean>;
  reloadOrder(): Promise<void>;
  tableBillDining(billId: string | undefined): Dining;
  switchTableDining(dining: Dining): Promise<void>;
  loadStations(): Promise<void>;
}

export class TillTableOpening {
  constructor(private readonly host: TillTableOpeningHost) {}

  #newPartyId?: string;

  observeSeating(tables: readonly TableState[]): void {
    if (this.#newPartyId && tables.some((table) => table.party?.id === this.#newPartyId))
      this.#newPartyId = undefined;
  }

  newlySeated(table: TableState): TableParty | null {
    if (this.host.formFactor() === "till") return null;
    const party = this.host.orderParty();
    return party &&
      party.id === this.#newPartyId &&
      table.condition === "free" &&
      table.id === this.host.activeTableId()
      ? party
      : null;
  }

  nextRoundPick(pick?: MenuPick) {
    if (pick === undefined) return;
    const visit = this.host.orderVisit();
    const session = this.host.operatorSession();
    return async (id: string) => {
      await this.host.updated();
      const order = this.host.navigation().tableScreen();
      await order?.updateComplete;
      const menu = order?.shadowRoot?.querySelector("till-menu-browser");
      if (
        menu &&
        !menu.locked &&
        this.host.activeTabId() === id &&
        this.host.orderScreenShown() &&
        this.host.orderVisit() === visit &&
        this.host.operatorSession() === session
      )
        pick(menu);
    };
  }

  get retryMenuRead(): (() => void) | undefined {
    return this.#openingMenuRead?.retry;
  }

  get tableOfferRequest(): number {
    return this.#tableOfferRequest;
  }

  nextOfferRequest(): number {
    return ++this.#tableOfferRequest;
  }

  get tableOpensPending(): number {
    return this.#tableOpensPending;
  }

  get heldOpenCheck(): number | undefined {
    return this.#heldOpenCheck;
  }

  #openingMenuRead?: { cancel: () => void; retry: () => void };

  stopOpeningMenuRead(): void {
    this.#openingMenuRead?.cancel();
    this.#openingMenuRead = undefined;
    this.host.setTableMenuFirstRead(undefined);
  }

  async #readOpeningMenu(zoneId: string): Promise<ZoneOffers> {
    this.host.setTableMenuFirstRead("quiet");
    let retry = false;
    const attempt = startFirstRead(
      (signal) => this.host.menuOffers().readZoneOffers(zoneId, { signal }),
      (stage) => this.host.setTableMenuFirstRead(stage),
    );
    const current = {
      cancel: attempt.cancel,
      retry: () => {
        if (this.host.tableMenuFirstRead() !== "unreachable") return;
        retry = true;
        attempt.cancel();
      },
    };
    this.#openingMenuRead = current;
    try {
      return await attempt.result;
    } catch (error) {
      if (retry && this.#openingMenuRead === current) return this.#readOpeningMenu(zoneId);
      throw error;
    } finally {
      if (this.#openingMenuRead === current) this.stopOpeningMenuRead();
    }
  }

  /** Identifies the latest table-selection offer request so a slower prior selection cannot win. */
  #tableOfferRequest = 0;

  /** The {@link #tableOfferRequest} of the latest table open that has made its table the active one. */
  #openClaimed = 0;

  /** Table opens not yet finished. While one is, an order the waiter came back to does not count as
   * back on screen, because the open may replace it. */
  #tableOpensPending = 0;

  /** The tab a card-mount open switched away from, to go back to if the open fails. */
  #openedFrom?: BuiltInScreen;

  #heldOpenCheck: number | undefined;

  /** Write the address only once the open completes so failed opens leave no history entry. */
  showOrderScreen(openingTableId?: string): void {
    this.#openedFrom = this.host.activeTabKey();
    const orderTabKey = this.host.tableOrderTabKey();
    if (orderTabKey !== undefined) {
      this.host.setActiveTabKey(this.host.resolveScreen(orderTabKey));
      this.host.setDrill(undefined);
    } else this.host.navigation().pushDrill({ kind: "table-order" });
    this.host.setTableOpening(true);
    this.host.setOpeningTableId(openingTableId);
  }

  endTableOpening(): void {
    this.host.setTableOpening(false);
    this.host.setOpeningTableId(undefined);
  }

  #leaveFailedOpen(shownEarly: boolean, left: () => boolean, session: number): void {
    if (
      !shownEarly ||
      left() ||
      session !== this.host.operatorSession() ||
      !this.host.orderScreenShown()
    )
      return;
    this.host.nextOrderVisit();
    this.host.setActiveTabKey(this.#openedFrom);
    this.host.navigation().restoreDestination();
  }

  /** A table open is under way that has not yet put its own zone's offers on the table, so a
   * check's answer would still be about the table being left. */
  tableOpenUnclaimed(): boolean {
    return this.#tableOpensPending > 0 && this.#openClaimed < this.#tableOfferRequest;
  }

  replaceInvalidTable(): void {
    const tab = this.host.resolveScreen("floor");
    this.host.navigation().clearTable(tab);
    if (tab !== undefined && this.host.inShell()) this.host.onTabSelect(tab, true);
    else this.host.setActiveTabKey(tab);
  }

  async restoreAddressedTable(address: TableAddress): Promise<void> {
    const { tableId, billId, pane } = address;
    if (this.host.deviceMode() || this.host.formFactor() === "kds")
      return this.replaceInvalidTable();
    if (
      this.host.orderScreenShown() &&
      !this.host.tableOpening() &&
      this.host.activeTableId() === tableId &&
      this.host.activeTabId() === billId
    ) {
      const screen = this.host.navigation().tableScreen();
      if (address.fromReceipt) void this.host.loadPartyBills(undefined, true, true);
      await screen?.showHistoryPane(pane);
      return;
    }
    const guard = navigationGuardFor(window);
    const href = guard?.href;
    const session = this.host.operatorSession();
    const current = () =>
      session === this.host.operatorSession() && href === guard?.href && this.host.inShell();
    const loaded = await this.host.loadFloorData(() => !current());
    if (!current()) return;
    const table = this.host.tables().find((candidate) => candidate.id === tableId);
    if (!loaded || table?.party == null || !this.host.deviceZoneAllows(table.zoneId ?? "")) {
      this.replaceInvalidTable();
      return;
    }
    this.host.setActiveTabKey(this.host.navigation().requestedTab());
    await this.openTableFromEvent({ tableId, seated: true, billId }, address);
  }

  async writeTableAddress(
    address: TableAddress | null | undefined,
    menuAfterSwitch = false,
  ): Promise<void> {
    const tableId = this.host.activeTableId();
    const billId = this.host.activeTabId();
    this.endTableOpening();
    if (tableId === undefined || billId === undefined) return;
    const visit = this.host.orderVisit();
    await this.host
      .navigation()
      .showTable(
        tableId,
        billId,
        address,
        () =>
          visit === this.host.orderVisit() &&
          this.host.orderScreenShown() &&
          this.host.activeTabId() === billId,
        menuAfterSwitch,
      );
  }

  async openTableFromEvent(detail: OpenTableDetail, address?: TableAddress): Promise<void> {
    if (!this.host.inShell()) return;
    const {
      tableId,
      seated,
      guestCount,
      name: partyName,
      bookingId,
      withTableIds,
      billId,
      draft,
      floorAction,
    } = detail;
    const table = this.host.tables().find((row) => row.id === tableId);
    if (
      floorAction !== undefined &&
      (this.host.activeTab() !== "floor" ||
        table?.party?.id !== floorAction.partyId ||
        !this.host.deviceZoneAllows(table.zoneId ?? "") ||
        !this.host.allowsFloorAction(floorAction))
    )
      return;
    const unassigned =
      !seated && tableId === this.host.activeTableId() && this.host.orderParty() === null
        ? this.host.partylessDraft()
        : undefined;
    const unlock = unassigned?.lockEdits();
    const carried = unassigned
      ? {
          note: unassigned.kitchenNote,
          lines: unassigned.lines.slice(),
          carrier: this.host.sessionPersonId(),
          resume: this.host.menuOffers().closedTable.carry(),
          dining: this.host.partylessDining(),
        }
      : undefined;
    const offerRequest = ++this.#tableOfferRequest;
    const visit = this.host.nextOrderVisit();
    const href = navigationGuardFor(window)?.href;
    const abandoned = () =>
      this.host.orderVisit() !== visit ||
      (address !== undefined && href !== navigationGuardFor(window)?.href);
    this.host.stationChoices().dismiss();
    this.host.clearErrorKeepingLateChange();
    this.#tableOpensPending++;
    const session = this.host.operatorSession();
    const api = this.host.api();
    this.showOrderScreen(tableId);
    try {
      const leaving = this.host.draftSync();
      if (leaving !== undefined && leaving.partyId !== table?.party?.id)
        this.host.releaseDraft(leaving);
      else if (this.host.draftReady()) await this.host.flushDraft(true);
      if (abandoned() || session !== this.host.operatorSession()) return;
      await this.openTable(
        tableId,
        seated ? undefined : (guestCount ?? null),
        offerRequest,
        withTableIds,
        abandoned,
        carried,
        true,
        floorAction?.kind === "pay"
          ? floorAction.billId
          : draft && table?.party != null
            ? this.host.floorDraftBill(table.party)
            : billId,
        partyName,
        address,
        bookingId,
      );
      if (floorAction !== undefined) {
        const current = () =>
          !abandoned() &&
          session === this.host.operatorSession() &&
          api === this.host.api() &&
          this.host.isConnected() &&
          this.host.tableMenuActive() &&
          this.host.orderParty()?.id === floorAction.partyId &&
          this.host.activeTableId() === tableId &&
          this.host.deviceZoneAllows(this.host.tableZoneId() ?? "") &&
          this.host.allowsFloorAction(floorAction);
        await this.host.runFloorOrderAction(floorAction, tableId, current);
      }
    } finally {
      unlock?.();
      this.#tableOpensPending--;
      if (offerRequest === this.#tableOfferRequest) this.endTableOpening();
    }
  }

  /** An undefined guest count resumes the existing party. */
  async openTable(
    tableId: string,
    guestCount: number | null | undefined,
    offerRequest: number,
    withTableIds?: string[],
    left: () => boolean = () => false,
    carried?: {
      note: string | null;
      lines: OrderLine[];
      carrier: string;
      resume: (() => void) | undefined;
      dining: Dining | null;
    },
    shownEarly = false,
    billId?: string,
    partyName?: string,
    address?: TableAddress | null,
    bookingId?: string,
  ): Promise<void> {
    try {
      const session = this.host.operatorSession();
      const table = this.host.tables().find((candidate) => candidate.id === tableId);
      const heldZone = this.host.menuPoll().running ? (table?.zoneId ?? undefined) : undefined;
      const held =
        heldZone === undefined ? undefined : this.host.menuOffers().heldZoneOffers(heldZone);
      if (heldZone !== undefined && held !== undefined) {
        // Shown at once; the check reads the offers again if the menu moved.
        this.host.menuOffers().loadTableOffers(heldZone, held);
        this.host.setTableSelectedMenuId(
          this.host
            .menuOffers()
            .resolveZoneMenu(
              heldZone,
              held.service.periodOccurrenceKey,
              held.menus,
              this.host.menuOffers().tableDefaultMenuId,
            ),
        );
        this.#heldOpenCheck = offerRequest;
        void this.host
          .menuPoll()
          .readNow(heldZone)
          .finally(() => {
            if (this.#heldOpenCheck === offerRequest) this.#heldOpenCheck = undefined;
          });
      } else if (table?.zoneId !== null && table?.zoneId !== undefined) {
        try {
          const zoneOffers = await (shownEarly
            ? this.#readOpeningMenu(table.zoneId)
            : this.host.menuOffers().readZoneOffers(table.zoneId));
          if (
            left() ||
            offerRequest !== this.#tableOfferRequest ||
            session !== this.host.operatorSession()
          )
            return;
          this.host.menuOffers().loadTableOffers(table.zoneId, zoneOffers);
          this.host.setTableSelectedMenuId(
            this.host
              .menuOffers()
              .resolveZoneMenu(
                table.zoneId,
                zoneOffers.service.periodOccurrenceKey,
                zoneOffers.menus,
                this.host.menuOffers().tableDefaultMenuId,
              ),
          );
        } catch {
          if (
            left() ||
            offerRequest !== this.#tableOfferRequest ||
            session !== this.host.operatorSession()
          )
            return;
          if (address != null) this.replaceInvalidTable();
          else this.#leaveFailedOpen(shownEarly, left, session);
          this.host.menuOffers().loadTableOffers(
            undefined,
            {
              offers: [],
              menus: [],
              service: {
                open: false,
                zoneOpen: true,
                periodName: null,
                periodOccurrenceKey: null,
                keepOpen: null,
                closedZoneName: null,
              },
            },
            false,
          );
          this.host.setTableSelectedMenuId("");
          const late = this.host.lateChangeShown();
          this.host.setErrorKey(
            late === undefined ? "table.error" : { lateChange: late, also: "table.error" },
          );
          return;
        }
      } else {
        this.host.menuOffers().loadTableOffers(
          undefined,
          {
            offers: [],
            menus: [],
            service: {
              open: false,
              zoneOpen: true,
              periodName: null,
              periodOccurrenceKey: null,
              keepOpen: null,
              closedZoneName: null,
            },
          },
          false,
        );
        this.host.setTableSelectedMenuId("");
      }
      this.host.setActiveTableId(tableId);
      this.host.rememberFloorReturnZone();
      this.#openClaimed = Math.max(this.#openClaimed, offerRequest);
      this.host.clearRefusals();
      if (guestCount === undefined) {
        const party = newestOpeningParty(table, this.host.tables());
        if (
          address == null ||
          party?.id !== this.host.orderParty()?.id ||
          (party?.revision ?? 0) >= (this.host.orderParty()?.revision ?? 0)
        )
          this.host.setOrderParty(party);
        this.host.setActiveTabId(
          address != null
            ? undefined
            : (billId ?? this.host.orderParty()?.openingBillId ?? undefined),
        );
        await this.host.savesOutFor(this.host.orderParty()?.id);
        if (left() || session !== this.host.operatorSession() || this.#openClaimed > offerRequest)
          return;
        const addressedBills =
          address == null ? undefined : await this.host.loadPartyBills(undefined, false);
        if (address != null) {
          if (left() || session !== this.host.operatorSession()) return;
          const bills = addressedBills?.bills?.filter(owing) ?? [];
          const addressed = bills.some((bill) => bill.workingOrderId === address.billId)
            ? address.billId
            : reopenedTo(this.host.reopenedByItems(), address.billId, bills);
          if (addressed === undefined) {
            this.replaceInvalidTable();
            return;
          }
          this.host.setActiveTabId(addressed);
        }
        const [[, bills], opened] = await Promise.all([
          addressedBills === undefined
            ? this.host.loadLinesAndBills(undefined, false)
            : Promise.all([this.host.loadTabLines(), addressedBills, this.host.loadBillBalance()]),
          this.host.openDraft(session),
        ]);
        if (left() || session !== this.host.operatorSession()) return;
        this.host.showDraft(opened);
        if (this.#openClaimed > offerRequest) return;
        await this.host.followBillsRead(bills, [], true);
      } else {
        try {
          const api = this.host.api();
          const seat =
            bookingId === undefined
              ? seatTableRequest(api, tableId, guestCount, withTableIds, {
                  name: partyName,
                  kitchenNote: carried?.note,
                })
              : (closedZoneId?: string) => {
                  const kitchenNote = carried?.note;
                  return kitchenNote || closedZoneId !== undefined
                    ? api.seatBooking(tableId, bookingId, { kitchenNote, closedZoneId })
                    : api.seatBooking(tableId, bookingId);
                };
          const seated = await writeWithClosedZone(
            seat,
            this.host.presentLateSend,
            () =>
              !left() &&
              session === this.host.operatorSession() &&
              this.#openClaimed === offerRequest,
          );
          if (seated === undefined) return this.#leaveFailedOpen(shownEarly, left, session);
          const { tabId, partyId, revision } = seated;
          // Only a new operator session, or a newer open that has already claimed its table
          // (`#openClaimed`), stops this answer; a newer open that has not claimed one yet lets it
          // through. Leaving does not stop it: the party now exists, and the carried lines live
          // only here.
          if (session !== this.host.operatorSession() || this.#openClaimed > offerRequest) return;
          this.host.setActiveTableId(tableId);
          this.host.rememberFloorReturnZone();
          this.host.chooseBill(tabId);
          this.#newPartyId = partyId;
          this.observeSeating(this.host.tables());
          this.host.setOrderParty({
            id: partyId,
            revision,
            guestCount: seated.guestCount ?? guestCount,
            state: "open",
            name: seated.name ?? null,
            displayName: seated.name ?? (table === undefined ? "" : shownUnder(table)),
            openingBillId: tabId,
            outstanding: "0.00",
            billCount: 1,
            tableIds: seatedTables(this.host.tables(), [tableId, ...(withTableIds ?? [])]),
            unsentDrafts: [],
            reminder: null,
            kitchenNote: seated.kitchenNote ?? {
              scope: { partyId },
              note: null,
              revision: 0,
              ownerRevision: revision,
            },
          });
          const opened = await this.host.openDraft(session);
          if (session !== this.host.operatorSession() || this.#openClaimed > offerRequest) return;
          // A restart with no sign-out keeps the session counter, so the next person may be in by now.
          if (carried && opened?.sync?.personId === carried.carrier && carried.lines.length > 0) {
            if (!left()) carried.resume?.();
            const lines = carried.lines.map((line) => ({ ...line }));
            if (opened.read && !opened.sync.store.editsLocked)
              opened.sync.store.appendLines(lines, this.#placeNewPartyDraft);
            else {
              this.#placeNewPartyDraft(new Map(), lines);
              this.host.draftCandidates().set(JSON.stringify([carried.carrier, tabId]), {
                personId: carried.carrier,
                partyId,
                billId: tabId,
                base: { billId: tabId, editorVersion: 0, draftId: null, draftRevision: null },
                lines: structuredClone(lines),
                localGeneration: 0,
              });
              opened.sync.store.ownershipLocked = true;
            }
          }
          this.host.showDraft(opened);
        } catch (error) {
          if (session !== this.host.operatorSession()) return;
          this.#leaveFailedOpen(shownEarly, left, session);
          this.host.setErrorKey(tableWriteError(error));
          await this.host.refreshFloor();
          return;
        }
        await this.host.reloadOrder();
        if (left() || session !== this.host.operatorSession()) return;
        // The new bill was made the way a table's first bill starts; the way staff chose before
        // seating is switched on it before anything is sent.
        const chosen = carried?.dining ?? null;
        if (chosen !== null && chosen !== this.host.tableBillDining(this.host.activeTabId()))
          await this.host.switchTableDining(chosen);
        if (left() || session !== this.host.operatorSession()) return;
      }
      if (left()) return;
      if (this.host.inShell()) {
        if (!shownEarly) this.showOrderScreen();
        if (this.host.orderScreenShown()) {
          this.host.setShownOnVisit(this.host.orderVisit());
          await this.writeTableAddress(address);
        }
      }
      void this.host.loadStations();
    } finally {
      if (offerRequest === this.#tableOfferRequest) this.endTableOpening();
    }
  }

  #placeNewPartyDraft: DraftPlacement = (before, lines) =>
    placeDraftLines(
      draftPlacementContext(lines, this.host.courses(), this.host.tableZoneId(), null, [], true),
      before,
      lines,
    );
}
