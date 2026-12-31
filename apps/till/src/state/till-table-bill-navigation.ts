import { stillToPay } from "./bill-state.js";
import type { FloorOrderAction } from "./floor-job-actions.js";
import type { BillPaymentChecks } from "./bill-payment-checks.js";
import { toCorrectSignals, type FloorTable } from "./table-precedence.js";
import { afterLeaving, type LeftBill } from "./foot-amounts.js";
import { barBillToOpen, localBill, type LocalBill } from "./bar-tables.js";
import type { GuestOrder, PartyBill, TableParty, TableState } from "../api/floor-api.js";
import type { SwitchBillDetail, TillTableOrderScreen } from "../screens/till-table-order-screen.js";
import type { MenuPick } from "../widgets/menu-browser.js";
import type { TillTableOpening, TillTableOpeningHost } from "./till-table-opening.js";
import type { WorkingOrderStore } from "./working-order.js";

export interface TableBillNavigationHost extends TillTableOpeningHost {
  reviewGuestOrder(orders: GuestOrder[], id: string): void;
  setBillGone(value: import("./reopened-bill.js").BillNotice): void;
  openingTableId(): string | undefined;
  newlySeated(table: TableState): TableParty | null;
  releasedBills(): LocalBill[];
  tableDraft(): WorkingOrderStore | null;
  drilling(): boolean;
  requestLeave(proceed: () => void | Promise<void>): void;
  orderScreen(): TillTableOrderScreen | null;
  partyBills(): PartyBill[];
  showBills(bills: PartyBill[]): void;
  rereadBills(): Promise<void>;
  partyBillsRead(): number;
  newBillsOut(): ReadonlySet<string>;
  setNewBillsOut(value: ReadonlySet<string>): void;
  onTableRefusal(error: unknown, live: () => boolean): Promise<void>;
  notePartyRevision(id: string, revision: number): void;
}

export class TableBillNavigation {
  constructor(
    private readonly host: TableBillNavigationHost,
    private readonly opener: TillTableOpening,
  ) {}

  async openFloorAction(
    action: Exclude<FloorOrderAction, { kind: "fire" }>,
    current: () => boolean,
  ) {
    if (action.kind === "booking") {
      const first = this.host.partyBills().find((bill) => bill.status === "open");
      if (
        first &&
        first.workingOrderId !== this.host.activeTabId() &&
        !(await this.switchToBill(first.workingOrderId))
      )
        return;
    }
    await this.host.updated();
    if (!current()) return;
    const order = this.host.orderScreen();
    if (action.kind !== "pay") {
      await order?.updateComplete;
      if (current()) order?.openFloorPartyAction(action.kind);
      return;
    }
    const bill = this.host.partyBills().find((bill) => bill.workingOrderId === action.billId);
    if (this.host.activeTabId() === action.billId && bill !== undefined && stillToPay(bill))
      order?.openPay();
  }

  #heldBill(): LocalBill | null {
    const tableId = this.host.activeTableId();
    if (tableId === undefined) return null;
    const party = this.host.orderParty();
    const sync =
      party !== null && this.host.draftSync()?.partyId === party.id
        ? this.host.draftSync()
        : undefined;
    const store = this.host.tableDraft();
    // Until its draft is read, the bill has no answer of its own and the floor read decides for it.
    const known = store !== null || (sync?.candidate ?? null) !== null;
    const billId = party === null || !known ? null : (this.host.activeTabId() ?? null);
    return localBill({ partyId: party?.id ?? null, tableId, billId }, store, sync);
  }

  floorDraftBill(party: TableParty): string | undefined {
    const held = this.#heldBill();
    return barBillToOpen(party, this.host.sessionPersonId(), [
      ...this.host.releasedBills(),
      ...(held === null ? [] : [held]),
    ]);
  }

  #source?: TableState[];
  #shown: FloorTable[] = [];

  floorTables(tables: TableState[], orders?: GuestOrder[]): TableState[] {
    const fixed = this.host.formFactor() === "till";
    const held = fixed ? null : this.#heldBill();
    const local = fixed ? [] : this.host.releasedBills();
    if (held !== null) local.push(held);
    const floorPerson = this.host.sessionPersonId();
    const waiting = new Set(orders?.flatMap((order) => ("alert" in order ? [order.tableId] : [])));
    const shown = tables.map<FloorTable>((source) => {
      const table = waiting.has(source.id) ? { ...source, orderWaiting: true } : source;
      const party = table.party ?? (local.length ? this.host.newlySeated(table) : null);
      if (!party) return table;
      const personMatters = party.unsentDrafts.length > 0 || toCorrectSignals(table).length > 0;
      if (!local.some((bill) => bill.partyId === party.id))
        return personMatters ? { ...table, floorPerson } : table;
      // Only this person's bills can be superseded by edits on this device.
      const ownUnsent = barBillToOpen(party, floorPerson, local) !== undefined;
      if (!table.party)
        return {
          ...table,
          party,
          floorPerson,
          ownUnsent,
          state: "open-tab",
          condition: "held",
          hasOpenTab: true,
        };
      if (!ownUnsent && !personMatters) return table;
      return { ...table, floorPerson, ownUnsent };
    });
    // The map refits on a new array. Reuse it for the same read and local marks.
    if (
      this.#source === tables &&
      shown.every((row, i) => {
        const previous = this.#shown[i]!;
        return (
          row.orderWaiting === previous.orderWaiting &&
          row.party === previous.party &&
          row.floorPerson === previous.floorPerson &&
          row.ownUnsent === previous.ownUnsent
        );
      })
    )
      return this.#shown;
    this.#source = tables;
    this.#shown = shown;
    return shown;
  }

  readonly hasFloorDraft = (party: TableParty): boolean => this.floorDraftBill(party) !== undefined;

  resumeTable(tableId: string): boolean {
    if (this.host.activeTableId() !== tableId || this.host.openingTableId() !== undefined)
      return false;
    const table = this.host.tables().find((row) => row.id === tableId);
    if (!table || table.zoneId !== this.host.tableZoneId()) return false;
    const party = table.party ?? this.host.newlySeated(table);
    if (!party || party.id !== this.host.orderParty()?.id || this.host.activeTabId() === undefined)
      return false;
    if (this.host.activeTab() === this.host.tableOrderTabKey() && !this.host.drilling())
      return true;
    this.host.requestLeave(async () => {
      this.opener.showOrderScreen();
      await this.#showHeldBill(tableId);
      this.host.setShownOnVisit(this.host.orderVisit());
      await this.opener.writeTableAddress(undefined);
    });
    return true;
  }

  async #showHeldBill(tableId: string): Promise<void> {
    const party = this.host.barFloor().find((table) => table.id === tableId)?.party;
    const held = this.#heldBill();
    if (party == null || held === null) return;
    const billId = barBillToOpen(party, this.host.sessionPersonId(), [
      ...this.host.releasedBills(),
      held,
    ]);
    if (billId === undefined || billId === this.host.activeTabId()) {
      // Another till may have settled this bill while the floor was showing.
      void this.host.loadLinesAndBills(undefined, true);
      return;
    }
    if (await this.switchToBill(billId))
      await Promise.all([this.host.loadTabLines(), this.host.loadBillBalance()]);
  }

  /** The bill chosen last in the switcher while the draft's save before showing it is out. */
  #switchTo: { workingOrderId: string; menu: boolean; keepOrder: boolean } | undefined;

  async payGuestOrder(
    order: { tableId: string; submissionId: string },
    checks: BillPaymentChecks,
  ): Promise<void> {
    const party = this.host.orderParty();
    if (!party || this.host.newBillsOut().has(party.id)) return;
    const session = this.host.operatorSession();
    const visit = this.host.orderVisit();
    const live = () => this.host.operatorSession() === session && this.host.orderVisit() === visit;
    const screen = this.host.orderScreen();
    if (screen) screen.payingGuestOrder = order.submissionId;
    this.host.setErrorKey(undefined);
    this.host.setNewBillsOut(new Set([...this.host.newBillsOut(), party.id]));
    try {
      if (!(await this.#flushBeforeSwitch()) || !live()) return;
      const { billId, unavailable, review, allergy } = await this.host
        .api()
        .payGuestOrder(order.tableId, order.submissionId);
      if (!live()) return;
      await this.host.loadPartyBills(undefined, billId === null);
      if (!live()) return;
      const notice = unavailable && { kind: "unavailable" as const, dishes: unavailable };
      if (billId === null) {
        await this.host.loadTabLines();
        if (!live()) return;
        if (review) {
          const orders = await this.host.api().getGuestOrders();
          if (live()) this.host.reviewGuestOrder(orders, order.submissionId);
        } else if (allergy) this.host.setBillGone({ kind: "allergy", dishes: allergy });
        else if (notice) this.host.setBillGone(notice);
        return;
      }
      if (!(await this.switchToBill(billId))) return;
      if ((await this.host.loadTabLines()) && live() && this.host.activeTabId() === billId)
        await checks.openBillPaying("whole", checks.payLinesOnScreen());
    } catch (error) {
      if (!live()) return;
      if ((error as { code?: string } | null)?.code === "order.not_waiting")
        this.host.setErrorKey("table.no_longer_awaiting_payment");
      else await this.host.onTableRefusal(error, live);
    } finally {
      if (screen) screen.payingGuestOrder = undefined;
      this.host.setNewBillsOut(
        new Set([...this.host.newBillsOut()].filter((id) => id !== party.id)),
      );
    }
  }

  async onSwitchBill(event: Event): Promise<void> {
    const { workingOrderId, menu, pick, keepOrder } = (event as CustomEvent<SwitchBillDetail>)
      .detail;
    const current = this.opener.nextRoundPick(pick);
    const shown = await this.switchToBill(workingOrderId, menu, keepOrder);
    if (shown) {
      await Promise.all([this.host.loadTabLines(), this.host.loadBillBalance()]);
      await current?.(workingOrderId);
    }
  }

  /** Saves the draft of the bill on screen, then shows the bill chosen last, unless the waiter left
   * the table or the bill on screen changed while the save was out. */
  async switchToBill(workingOrderId: string, menu = false, keepOrder = false): Promise<boolean> {
    this.#switchTo = { workingOrderId, menu, keepOrder };
    const left = this.#billLeaving();
    if (!(await this.#flushBeforeSwitch())) return false;
    const chosen = this.#switchTo;
    this.#switchTo = undefined;
    if (chosen === undefined) return false;
    if (chosen.keepOrder) this.host.orderScreen()?.keepOrderForBill(chosen.workingOrderId);
    this.#showBill(chosen.workingOrderId, left, chosen.menu);
    return true;
  }

  #billLeaving(): LeftBill {
    const sync = this.host.draftSync();
    return {
      id: this.host.activeTabId(),
      unsent: !!sync?.ownEditWaiting || !!sync?.store.lines.length,
    };
  }

  async #flushBeforeSwitch(): Promise<boolean> {
    const session = this.host.operatorSession();
    const visit = this.host.orderVisit();
    const billId = this.host.activeTabId();
    if (this.host.draftReady() && !(await this.host.flushDraft(true))) return false;
    return (
      session === this.host.operatorSession() &&
      visit === this.host.orderVisit() &&
      billId === this.host.activeTabId()
    );
  }

  /** The floor read carries the bill just left's unsent dishes into the switcher's marks; `left`,
   * taken before its save, keeps them in the table's Still to pay ({@link afterLeaving}). */
  #showBill(workingOrderId: string, left?: LeftBill, menu = false): void {
    const adds = left && this.host.orderScreen()?.unsentAdds();
    const { bills, reread } = afterLeaving(this.host.partyBills(), left, adds);
    this.host.showBills(bills);
    this.host.chooseBill(workingOrderId);
    if (this.host.navigation().tableAddress() !== undefined)
      void this.opener.writeTableAddress(null, menu);
    if (reread) void this.host.rereadBills();
    void this.host.refreshFloor();
  }

  /** + New bill: one empty bill on the party, asked for at the revision the screen shows. A refusal
   * (another till changed the party first) is said as every party command's is, and the screen
   * stays on its bill; nothing is asked again by itself, and a tap while one is out does nothing. */
  async onNewBill(menu = false, pick?: MenuPick): Promise<void> {
    const party = this.host.orderParty();
    if (party === null || this.host.newBillsOut().has(party.id)) return;
    this.host.setNewBillsOut(new Set([...this.host.newBillsOut(), party.id]));
    try {
      await this.#askForNewBill(party, menu, this.opener.nextRoundPick(pick));
    } finally {
      this.host.setNewBillsOut(
        new Set([...this.host.newBillsOut()].filter((id) => id !== party.id)),
      );
    }
  }

  /** The new bill is shown only while the bill on screen is still the one + New bill was tapped
   * on; a bill the waiter chose since stays, and the bills read lists the new one beside it. A
   * failed bills read leaves the new bill shown and says the table could not be read again. */
  async #askForNewBill(
    party: TableParty,
    menu: boolean,
    afterOpen?: (id: string) => Promise<void>,
  ): Promise<void> {
    const visit = this.host.orderVisit();
    const live = () => visit === this.host.orderVisit() && this.host.orderParty()?.id === party.id;
    if (!(await this.#flushBeforeSwitch()) || !live()) return;
    const tappedOn = this.host.activeTabId();
    this.host.setErrorKey(undefined);
    let created: { billId: string; revision: number };
    try {
      created = await this.host.api().createPartyBill(party.id, this.host.orderParty()!.revision);
    } catch (error) {
      if (live()) await this.host.onTableRefusal(error, live);
      return;
    }
    this.host.notePartyRevision(party.id, created.revision);
    if (!live()) return;
    const { read, bills } = await this.host.loadPartyBills(undefined, false);
    if (!live() || this.host.activeTabId() !== tappedOn) return;
    this.#showBill(created.billId, undefined, menu);
    if (bills === null && read === this.host.partyBillsRead())
      this.host.setErrorKey("table.reread_failed");
    await this.host.loadTabLines();
    await afterOpen?.(created.billId);
  }
}
