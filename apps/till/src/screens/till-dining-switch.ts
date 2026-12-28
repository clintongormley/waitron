import type { LitElement } from "lit";
import type { Dining } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { DiningChoice } from "../api/menu-api.js";
import { t } from "../i18n/t.js";
import * as customRates from "../state/custom-item-rates.js";
import { counterError } from "../state/refusal-errors.js";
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
  partyBills(): PartyBill[];
  renderRoot(): LitElement["renderRoot"];
}

export class TillDiningSwitch {
  constructor(private readonly options: Options) {}

  tableBillDining(billId: string | undefined): Dining {
    return (
      this.options.partyBills().find((bill) => bill.workingOrderId === billId)?.dining ?? "eat_in"
    );
  }

  #diningSwitching = false;

  onDiningChange(event: CustomEvent<{ dining: Dining }>): Promise<void> {
    event.stopPropagation();
    return this.switchCounterDining(event.detail.dining);
  }

  /** A refused switch leaves the screen's control on the way the order still has. */
  #redrawDining(): void {
    for (const screen of this.options
      .renderRoot()
      .querySelectorAll<LitElement>("till-counter-screen"))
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
