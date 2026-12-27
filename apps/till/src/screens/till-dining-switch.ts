import type { LitElement } from "lit";
import type { Dining } from "@waitron/shared";
import type { PartyBill, TableParty } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { DiningChoice, ZoneDining } from "../api/menu-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import { t } from "../i18n/t.js";
import * as customRates from "../state/custom-item-rates.js";
import { asRefusal, DRAFT_REFUSALS } from "../state/draft-sync.js";
import { counterError, draftRefusalError } from "../state/refusal-errors.js";
import { STORED_WAY_CHANGED } from "../state/table-refusals.js";
import type { UnreadDiningChoice } from "../widgets/dining-choice.js";
import type { CounterPlacementOptions, TillCounterPlacement } from "./till-counter-placement.js";
import type { TillCounterOrderLoading } from "./till-counter-order-loading.js";

interface Options extends Pick<
  CounterPlacementOptions,
  "store" | "rates" | "api" | "operatorSession" | "say" | "counterExpectedEdit"
> {
  loading: TillCounterOrderLoading;
  counterPlacement: TillCounterPlacement;
  partylessDining(): Dining | null;
  tableDining(): ZoneDining | null;
  partyBills(): PartyBill[];
  activeTabId(): string | undefined;
  orderParty(): TableParty | null;
  orderVisit(): number;
  tabLines(): TabLine[];
  renderRoot(): LitElement["renderRoot"];
  setPartylessDining(value: Dining): void;
  billChoiceEdit(id: string): BillEditExpected | null;
  onTableRefusal(error: unknown, live: () => boolean): Promise<void>;
  refreshDraft(): Promise<void>;
  loadPartyBills(): Promise<unknown>;
  requestUpdate(): void;
}

export class TillDiningSwitch {
  constructor(private readonly options: Options) {}

  /** A table bill's own way as the party's bills read it; a bill not read yet starts as the zone
   * starts a new order, and a table with no bill yet as staff chose. */
  tableBillDining(billId: string | undefined): Dining {
    return (
      (billId === undefined
        ? this.options.partylessDining()
        : this.options.partyBills().find((bill) => bill.workingOrderId === billId)?.dining) ??
      this.options.tableDining()?.startsAs ??
      "eat_in"
    );
  }

  #diningSwitching = false;

  onDiningChange(event: CustomEvent<{ dining: Dining }>): Promise<void> {
    event.stopPropagation();
    return (event.target as Element | null)?.localName === "till-table-order-screen"
      ? this.switchTableDining(event.detail.dining)
      : this.switchCounterDining(event.detail.dining);
  }

  /** A refused switch leaves the screen's control on the way the order still has. */
  #redrawDining(): void {
    for (const screen of this.options
      .renderRoot()
      .querySelectorAll<LitElement>("till-table-order-screen, till-counter-screen"))
      screen.requestUpdate();
  }

  async switchCounterDining(dining: Dining, checkingOrder = false): Promise<void> {
    const store = this.options.store;
    if (!store.persisted) {
      store.setDining(dining);
      return;
    }
    if (this.#diningSwitching) return;
    const id = store.id;
    const visit = store.loadGeneration;
    const session = this.options.operatorSession();
    const current = () =>
      store.id === id &&
      store.loadGeneration === visit &&
      session === this.options.operatorSession();
    this.options.say(undefined);
    this.#diningSwitching = true;
    try {
      const edit = this.options.counterExpectedEdit(id);
      let choseRates = false;
      const switched = await customRates.switchAskingRates(
        (rates) => {
          choseRates = rates !== undefined;
          return rates === undefined
            ? this.options.api().switchDining(id, dining, store.revision, edit)
            : this.options.api().switchDining(id, dining, store.revision, edit, rates);
        },
        (lineIds) => customRates.basketRateQuestion(lineIds, store.lines, t("custom_item.title")),
        this.options.rates.ask,
        current,
        store,
      );
      if (!current()) return;
      if (switched === undefined) return this.#redrawDining();
      const { revision } = switched;
      store.adoptSwitchedDining(dining, revision);
      const needsRead = choseRates || (dining === "takeaway" && store.editsHeldFor === "unread");
      if (needsRead && !store.dirty) {
        // Loading a new visit would cancel the Pay or Send that just chose the rates.
        if (checkingOrder && choseRates)
          await this.options.counterPlacement.readBackSaved(id, session, visit);
        else await this.options.loading.reloadCounterOrder(id, session);
      } else if (!store.dirty) this.options.counterPlacement.rereadTotal();
    } catch (error) {
      if (!current()) return;
      const code = (error as { code?: string } | undefined)?.code ?? "";
      if (code === "working_order.out_of_date") await this.options.loading.reloadChangedOrder(id);
      else {
        this.options.say(counterError(error, "dining.switch_failed"));
        if (STORED_WAY_CHANGED.has(code))
          await this.options.loading.reloadCounterOrder(id, session);
      }
      this.#redrawDining();
    } finally {
      this.#diningSwitching = false;
    }
  }

  /** A table with no bill yet holds the way until its first bill is made; a bill is switched on
   * the server under the bill's editing, and the party's bills are read again either way. */
  async switchTableDining(dining: Dining): Promise<void> {
    const billId = this.options.activeTabId();
    if (billId === undefined) {
      this.options.setPartylessDining(dining);
      this.options.requestUpdate();
      return;
    }
    const bill = this.options.partyBills().find((each) => each.workingOrderId === billId);
    const party = this.options.orderParty();
    if (bill === undefined || party === null || this.#diningSwitching) {
      this.#redrawDining();
      return;
    }
    const visit = this.options.orderVisit();
    const live = () =>
      visit === this.options.orderVisit() && this.options.orderParty()?.id === party.id;
    const expectedEdit = this.options.billChoiceEdit(billId);
    if (expectedEdit === null) {
      this.#redrawDining();
      return;
    }
    this.options.say(undefined);
    this.#diningSwitching = true;
    try {
      await customRates.switchAskingRates(
        (...rates) =>
          this.options.api().switchDining(billId, dining, bill.revision, expectedEdit, ...rates),
        (lineIds) =>
          customRates.tableRateQuestion(lineIds, this.options.tabLines(), t("custom_item.title")),
        this.options.rates.ask,
        live,
      );
    } catch (error) {
      if (!live()) return;
      const refused = asRefusal(error);
      if (refused !== undefined && DRAFT_REFUSALS.has(refused.refused)) {
        this.options.say(draftRefusalError(refused));
        await this.options.refreshDraft();
      } else await this.options.onTableRefusal(error, live);
    } finally {
      this.#diningSwitching = false;
    }
    if (live()) await this.options.loadPartyBills();
    this.#redrawDining();
  }

  /** Whether the server still lets a table bill switch its way: null while no bill is saved, and
   * `"unread"` for a saved bill the party's bills do not list (a failed read clears them). */
  tableBillDiningChoice(billId: string | undefined): DiningChoice | UnreadDiningChoice | null {
    if (billId === undefined) return null;
    return (
      this.options.partyBills().find((bill) => bill.workingOrderId === billId)?.diningChoice ??
      "unread"
    );
  }
}
