import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { html, nothing, type TemplateResult } from "lit";
import { formMessage } from "@waitron/ui";
import type { PartyBill, TableState } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { countText, currentLocale, fill, t } from "../i18n/t.js";
import { billLabel, billLabelInText, billNumberLabel } from "../state/bill-state.js";
import { compareDecimal, decimal, type PlacedDish } from "@waitron/shared";
import { shownName as shownTableName } from "../state/floor-today.js";
import {
  freePickRows,
  pickRows,
  pickedLineIds,
  pickedCount,
  samePicks,
  tidyPicks,
  type PickGroups,
  type PickRow,
  type Picks,
} from "../state/portion-selection.js";
import { setMenuNameOf } from "../state/set-menus.js";
import { sameSources, type DishSources } from "./table-order-sources.js";
import type {
  ActionStep,
  ActionVerb,
  MoveDishesDetail,
  TillTableOrderScreen,
} from "./till-table-order-screen.js";
import { counterTarget } from "../widgets/table-picker.js";
import { tableTarget } from "../widgets/table-targets.js";
import { tableActionStep } from "./table-action-panel.js";

export function billTargetPicker(
  targets: readonly PartyBill[],
  kept: string | undefined,
  busy: boolean,
  money: (amount: string) => string,
  onPick: (bill: PartyBill, event: Event) => void,
): TemplateResult {
  const body =
    targets.length === 0
      ? emptyReadMessage(t("table.no_other_bills"))
      : html`<div class="action-options">
          ${targets.map(
            (bill) =>
              html`<wt-choice-tile
                check-position="none"
                data-target=${bill.workingOrderId}
                .label=${billLabel(bill)}
                .hint=${money(bill.total)}
                @click=${(event: Event) => onPick(bill, event)}
              ></wt-choice-tile>`,
          )}
        </div>`;
  return tableActionStep(
    "target",
    {
      title: t("table.action_merge_bills"),
      subtitle: kept ?? "",
      label:
        kept === undefined
          ? t("table.actions_title")
          : fill(t("table.merge_into"), {
              bill: currentLocale() === "es-ES" ? billLabelInText(kept) : kept,
            }),
      showLabel: targets.length > 0,
    },
    body,
    busy,
  );
}

interface TableTargetPicker {
  targets: readonly TableState[];
  moveBill: boolean;
  moveDishes: boolean;
  partyId: string | undefined;
  busy: boolean;
  refusal: string;
  label: string;
  /** Draws `label` as the list's small-capitals line; else it only names the list. */
  showLabel: boolean;
  title: string;
  subtitle: string;
  closed: (zoneId: string | null) => boolean;
  counterClosed: () => boolean;
  onCounter: () => void;
  onPick: (table: TableState) => void;
}

export function tableTargetPicker({
  targets,
  moveBill,
  moveDishes,
  partyId,
  busy,
  refusal,
  label,
  showLabel,
  title,
  subtitle,
  closed,
  counterClosed,
  onCounter,
  onPick,
}: TableTargetPicker): TemplateResult {
  const body = html`${
    targets.length === 0 && !moveBill
      ? emptyReadMessage(t("table.no_other_tables"))
      : html`<div class="action-options">
          ${moveBill ? counterTarget(counterClosed(), onCounter) : nothing}
          ${targets.map((table) => {
            const guests = table.party?.guestCount;
            const occupiedHint =
              guests == null
                ? t("floor.status_seated")
                : countText(guests, "table.menu_guests", "table.menu_guest");
            return tableTarget(
              table,
              partyId,
              onPick,
              closed(table.zoneId),
              moveDishes ? occupiedHint : undefined,
            );
          })}
        </div>`
  }`;
  return tableActionStep(
    "target",
    {
      title,
      subtitle,
      label,
      showLabel,
    },
    body,
    busy,
    refusal === ""
      ? nothing
      : html`<div class="table-action-message" ?data-move-bill-refusal=${moveBill}>
          ${formMessage(refusal)}
        </div>`,
  );
}

interface MoveDishesStep {
  rows: readonly PickRow[];
  picks: Picks;
  chosen: string | null | { toTableId: string } | undefined;
  canMove: boolean;
  bills: readonly PartyBill[];
  count: string;
  to: string;
  heading: Parameters<typeof tableActionStep>[1];
  busy: boolean;
  nameOf: (line: TabLine) => string;
  markOf: (line: TabLine) => string;
  contentsOf: (line: TabLine) => string;
  menuOf: (line: TabLine) => string;
  freeOf: (row: PickRow) => boolean;
  money: (amount: string) => string;
  hasTableTargets: () => boolean;
  tableName: string | undefined;
  onDestination: (to: string | null, event: Event) => void;
  onPicks: (event: CustomEvent<{ picks: string[] }>) => void;
  onTable: (event: Event) => void;
  onConfirm: (event: Event) => void;
}

export function moveDishesStep({
  rows,
  picks,
  chosen,
  canMove,
  bills,
  count,
  to,
  heading,
  busy,
  nameOf,
  markOf,
  contentsOf,
  menuOf,
  freeOf,
  money,
  hasTableTargets,
  tableName,
  onDestination,
  onPicks,
  onTable,
  onConfirm,
}: MoveDishesStep): TemplateResult {
  const destination = (key: string, label: string, to: string | null) =>
    html`<wt-choice-tile
      variant="pill"
      data-move-dishes-to=${key}
      .label=${label}
      .selected=${chosen === to}
      ?disabled=${busy}
      @click=${(event: Event) => onDestination(to, event)}
    ></wt-choice-tile>`;
  const body = html`<till-portion-picker
      mode="quantity"
      .rows=${rows}
      .picks=${picks}
      .nameOf=${nameOf}
      .markOf=${markOf}
      .contentsOf=${contentsOf}
      .menuOf=${menuOf}
      .freeOf=${freeOf}
      .money=${money}
      @portion-picks=${onPicks}
    ></till-portion-picker>
    <h2 class="table-action-list-label" id="move-dishes-to-heading" data-move-dishes-to-heading>
      ${t("table.move_dishes_to")}
    </h2>
    <div class="move-dishes-destinations" role="group" aria-labelledby="move-dishes-to-heading">
      ${bills.map((bill) => destination(bill.workingOrderId, billLabel(bill), bill.workingOrderId))}
      ${destination("new", t("table.new_bill_menu"), null)}
      ${
        !hasTableTargets()
          ? nothing
          : html`<wt-choice-tile
              variant="pill"
              data-move-dishes-to="table"
              .label=${tableName === undefined ? t("table.move_dishes_another_table") : tableName}
              .selected=${tableName !== undefined}
              ?disabled=${busy}
              @click=${onTable}
            ></wt-choice-tile>`
      }
    </div>`;
  const footer = html`<wt-foot-button-bar>
    <wt-button
      data-move-dishes-confirm
      variant=${canMove ? "primary" : "secondary"}
      ?disabled=${!canMove || busy}
      @click=${onConfirm}
    >
      <span class="move-dishes-action-label">
        ${
          !canMove
            ? t("table.move_dishes_confirm")
            : fill(t("table.move_dishes_action"), { count, to })
        }
      </span>
    </wt-button>
  </wt-foot-button-bar>`;
  return tableActionStep("move-dishes", heading, body, busy, footer);
}

export type DishDestination = string | null | { toTableId: string; prompt: object };

export interface TableOrderMoveOptions {
  host: TillTableOrderScreen;
  moveDishesPicks: Picks;
  moveDishesTo: DishDestination | undefined;
  actionVerb: ActionVerb | null;
  actionStep: ActionStep;
  shownBillLabel: () => string | undefined;
  dishSources: () => DishSources;
  dishGroupsFor: (sources: DishSources) => PickGroups;
  actionsChanged: () => void;
  actionControlCurrent: (event: Event) => boolean;
  tableTargets: () => TableState[];
  otherOpenBills: () => PartyBill[];
  nameForLine: (line: TabLine) => string;
  waitingMark: (line: TabLine) => string;
  pickContents: (line: TabLine, dishes: readonly PlacedDish[], lines: readonly TabLine[]) => string;
  money: (amount: string) => string;
  focusStep: () => void;
  clearRelocation: () => void;
  closeActions: () => void;
  watchActions: () => void;
  dispatch: (type: string, detail: unknown) => void;
}

export class TableOrderMoveDishes {
  constructor(private readonly options: TableOrderMoveOptions) {}

  #freePickRows = freePickRows();
  /** The rows Move dishes last drew, which a re-read's picks are tidied from. */
  #moveDishesDrawn?: DishSources & { rows: readonly PickRow[] };
  #moveDishesCounted: DishDestination | undefined;

  subtitle(): string {
    const bill = this.options.shownBillLabel();
    return bill === undefined
      ? ""
      : fill(t("table.move_dishes_heading"), {
          bill: currentLocale() === "es-ES" ? billLabelInText(bill) : bill,
        });
  }

  #moveDishesRows(
    picks: Picks = this.options.moveDishesPicks,
    sources: DishSources = this.options.dishSources(),
  ): PickRow[] {
    return pickRows(this.options.dishGroupsFor(sources), picks);
  }

  exactPicks(seen: ReadonlyMap<string, string>): Picks | undefined {
    const picks = new Set(seen.keys());
    if (picks.size === 0) return;
    const rows = this.#moveDishesRows(picks);
    if (pickedLineIds(rows, picks).length !== picks.size) return;
    for (const row of rows) {
      if (pickedCount(row, picks) > row.limit) return;
      for (const member of row.members) {
        const quantity = seen.get(member.id);
        if (
          quantity !== undefined &&
          compareDecimal(decimal(member.quantity), decimal(quantity)) !== 0
        )
          return;
      }
    }
    return picks;
  }

  tidyPicks(): void {
    const options = this.options;
    const drawn = this.#moveDishesDrawn;
    if (
      options.actionStep !== "move-dishes" ||
      drawn === undefined ||
      options.moveDishesPicks.size === 0
    )
      return;
    const sources = options.dishSources();
    if (sameSources(drawn, sources)) return;
    const next = tidyPicks(drawn.rows, options.dishGroupsFor(sources), options.moveDishesPicks);
    if (samePicks(next, options.moveDishesPicks)) return;
    options.moveDishesPicks = next;
    options.actionsChanged();
  }

  /** The chosen destination while it is still offered: a re-read can take a bill out of the party's
   * bills or present it after it was chosen. */
  chosen(): DishDestination | undefined {
    const to = this.options.moveDishesTo;
    if (to === null || to === undefined) return to;
    if (typeof to === "object")
      return this.options.tableTargets().some((table) => table.id === to.toTableId)
        ? to
        : undefined;
    return this.options.otherOpenBills().some((bill) => bill.workingOrderId === to)
      ? to
      : undefined;
  }

  /** A re-read that stops or starts offering the chosen destination changes what is unsaved. */
  countDestination(): void {
    const chosen = this.chosen();
    if (chosen === this.#moveDishesCounted) return;
    this.#moveDishesCounted = chosen;
    this.options.actionsChanged();
  }

  step(): TemplateResult {
    const options = this.options;
    const sources = options.dishSources();
    const rows = this.#moveDishesRows(options.moveDishesPicks, sources);
    this.#moveDishesDrawn = { ...sources, rows };
    const lineIds = pickedLineIds(rows, options.moveDishesPicks);
    const chosen = this.chosen();
    const canMove = lineIds.length > 0 && chosen !== undefined;
    const bills = options.otherOpenBills();
    const inText = (bill: string) => (currentLocale() === "es-ES" ? billLabelInText(bill) : bill);
    const toBill = bills.find((bill) => bill.workingOrderId === chosen);
    const table =
      chosen !== null && typeof chosen === "object"
        ? options.host.tables.find((table) => table.id === chosen.toTableId)
        : undefined;
    const to =
      table !== undefined
        ? fill(t("table.move_dishes_table_destination"), { table: shownTableName(table) })
        : toBill === undefined
          ? t("table.move_dishes_new_destination")
          : fill(t("table.move_dishes_destination"), { bill: inText(billNumberLabel(toBill)) });
    const picksMenu = sources.setMenus?.setMenus.some(({ lineId }) =>
      options.moveDishesPicks.has(lineId),
    );
    const count = picksMenu
      ? countText(lineIds.length, "order_counts.items", "order_counts.items_one")
      : countText(lineIds.length, "table.move_dishes_count", "table.move_dishes_count_one");
    const heading = {
      title: t("table.action_move_dishes"),
      subtitle: this.subtitle(),
      label: t("table.move_dishes_how_many"),
      showLabel: true,
    };
    return moveDishesStep({
      rows,
      picks: options.moveDishesPicks,
      chosen,
      canMove,
      bills,
      count,
      to,
      heading,
      busy: options.host.busy,
      nameOf: (line) => options.nameForLine(line),
      markOf: (line) => options.waitingMark(line),
      contentsOf: (line) =>
        options.pickContents(line, sources.setMenus?.dishes ?? [], sources.lines),
      menuOf: setMenuNameOf(sources.setMenus?.dishes ?? [], sources.lines, options.nameForLine),
      freeOf: this.#freePickRows(options.dishGroupsFor(sources), sources.lines, sources.discounts),
      money: (amount) => options.money(amount),
      hasTableTargets: () => options.tableTargets().length > 0,
      tableName: table === undefined ? undefined : shownTableName(table),
      onDestination: (to, event) => {
        if (!options.actionControlCurrent(event)) return;
        options.moveDishesTo = to;
        options.actionsChanged();
      },
      onPicks: (event: CustomEvent<{ picks: string[] }>) => {
        event.stopPropagation();
        if (!options.actionControlCurrent(event)) return;
        options.moveDishesPicks = new Set(event.detail.picks);
        options.actionsChanged();
      },
      onTable: (event: Event) => {
        if (!options.actionControlCurrent(event)) return;
        options.actionStep = "move-dishes-table";
        options.focusStep();
      },
      onConfirm: (event) => this.#confirmMoveDishes(event),
    });
  }

  backToDishes(): void {
    this.options.clearRelocation();
    this.options.actionStep = "move-dishes";
    this.options.focusStep();
  }

  #confirmMoveDishes(event: Event): void {
    const options = this.options;
    const button = event.currentTarget as HTMLElementTagNameMap["wt-button"];
    if (!options.actionControlCurrent(event) || button.disabled) return;
    const lineIds = pickedLineIds(this.#moveDishesRows(), options.moveDishesPicks);
    const destination = this.chosen();
    if (lineIds.length === 0 || destination === undefined) return;
    const rows = this.#moveDishesRows();
    const picks = options.moveDishesPicks;
    const toTable = destination !== null && typeof destination === "object";
    options.closeActions();
    const review = () => {
      if (!options.host.isConnected || options.actionStep !== "closed") return;
      options.actionVerb = "move-dishes";
      options.actionStep = "move-dishes";
      options.moveDishesPicks = tidyPicks(
        rows,
        options.dishGroupsFor(options.dishSources()),
        picks,
      );
      options.moveDishesTo = toTable ? undefined : destination;
      options.moveDishesTo = this.chosen();
      options.focusStep();
      options.watchActions();
    };
    const detail: MoveDishesDetail = toTable
      ? { lineIds, toBillId: null, ...destination, review }
      : { lineIds, toBillId: destination, review };
    options.dispatch("move-dishes", detail);
  }
  chooseTable(table: TableState, prompt: object): void {
    this.options.moveDishesTo = { toTableId: table.id, prompt };
    this.backToDishes();
    this.options.actionsChanged();
  }
}
