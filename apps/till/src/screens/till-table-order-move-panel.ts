import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { draftLinePrice } from "../state/draft-layout.js";
import { toDraftLineInput } from "../state/draft-lines.js";
import { draftDishChoices } from "../widgets/draft-row.js";
import { draftDishText } from "../widgets/dish-format.js";
import type { TillPortionPicker } from "../widgets/portion-picker.js";
import { lineProductName, soldByTheUnit } from "../widgets/product-name.js";
import { splitDraftLine, splitsIntoPortions } from "../widgets/draft-portions.js";
import { formatMoney } from "@waitron/shared";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { html, nothing, type TemplateResult } from "lit";
import { formMessage, type WtRowActions } from "@waitron/ui";
import type { MoveDishPart, PartyBill, TableState } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { countText, currentLocale, fill, t } from "../i18n/t.js";
import { billLabel, billLabelInText, billNumberLabel } from "../state/bill-state.js";
import {
  compareDecimal,
  decimal,
  divideDecimal,
  QUANTITY_SCALE,
  type PlacedDish,
} from "@waitron/shared";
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
import type { SentSlice } from "../state/sent-panel.js";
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
  draft?: TillPortionPicker["draft"];
  rows: readonly PickRow[];
  picks: Picks;
  chosen: string | null | { toTableId: string } | undefined;
  canMove: boolean;
  locked: boolean;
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
  draft,
  rows,
  picks,
  chosen,
  canMove,
  locked,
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
      .draft=${draft}
      .locked=${locked}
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

interface SelectedPortion {
  part: MoveDishPart;
  seen: SentSlice;
  sheet: WtRowActions | null;
}

export class TableOrderMoveDishes {
  constructor(private readonly options: TableOrderMoveOptions) {}

  #freePickRows = freePickRows();
  #portion: SelectedPortion | undefined;

  #draft?:
    | (NonNullable<TillPortionPicker["draft"]> & {
        split: () => OrderLine[];
        current: () => boolean;
        back: () => boolean;
        restore: (picks: Picks) => boolean;
      })
    | undefined;

  offerDraftMove(
    store: WorkingOrderStore,
    family: readonly OrderLine[],
    canEdit: (line: OrderLine) => boolean,
    open: (initial: () => Picks | undefined) => void,
  ) {
    const host = this.options.host;
    const billId = host.orderId;
    const valid = () =>
      host.party !== null &&
      host.orderId === billId &&
      host.bills.some(
        (bill) =>
          bill.workingOrderId === billId &&
          bill.partyId === host.party?.id &&
          bill.status === "open",
      ) &&
      family.every((line) => line.setMenuId === undefined && canEdit(line));
    if (!valid()) return;
    return () => {
      open(() => {
        if (!valid()) return;
        let lines = [...family];
        const count = lines.reduce(
          (n, line) => n + (splitsIntoPortions(line) ? Number(line.quantity) : 1),
          0,
        );
        const ids = Array.from({ length: count }, (_, i) => String(i));
        const snapshot = () =>
          JSON.stringify(lines.map((line) => ({ ...toDraftLineInput(line), id: undefined })));
        const seen = snapshot();
        const current = () => valid() && lines.every(canEdit) && snapshot() === seen;
        const first = lines[0]!;
        const back = () => {
          if (!current()) return false;
          const index = store.lines.indexOf(first);
          const root = host.renderRoot;
          const opener =
            root.querySelector<HTMLElement>(`[data-draft-family="${index}"]`) ??
            [...root.querySelectorAll("till-basket")]
              .map((b) => b.shadowRoot?.querySelector<HTMLElement>(`[data-draft-row="${index}"]`))
              .find(Boolean);
          opener?.click();
          return !!opener;
        };
        this.#draft = {
          split: () => {
            lines = family.flatMap((line) => {
              if (!splitsIntoPortions(line)) return [line];
              splitDraftLine(store, line);
              return store.portionsOf(line) ?? [];
            });
            return lines;
          },
          ids,
          lockedQuantity: first.custom === undefined ? undefined : Number(first.quantity),
          current,
          back,
          restore: (picks) => {
            const fresh = lines.map((line) =>
              store.lines.find(
                (item) => item.draftLineId !== undefined && item.draftLineId === line.draftLineId,
              ),
            );
            if (fresh.some((line) => !line)) return false;
            const offer = this.offerDraftMove(store, fresh as OrderLine[], canEdit, (initial) => {
              if (initial()) this.options.moveDishesPicks = picks;
            });
            offer?.();
            return !!this.#draft;
          },
          name:
            first.custom === undefined && soldByTheUnit(first.product)
              ? lineProductName(first.product)
              : draftDishText(lineProductName(first.product), first),
          details: draftDishChoices(first),
          price: formatMoney(draftLinePrice(first), currentLocale()),
        };
        return new Set(ids);
      });
    };
  }

  resetPortion(): void {
    this.#draft = undefined;
    this.#portion = undefined;
  }

  returnToPortion(): boolean {
    if (this.#draft) return this.#draft.back();
    const sheet = this.#portion?.sheet;
    if (sheet == null || !sheet.checkVisibility()) return false;
    sheet.show();
    return true;
  }

  offerBillMove(
    members: readonly SentSlice[],
    open: (initial: () => Picks | undefined) => void,
  ): ((event: Event) => void) | undefined {
    const host = this.options.host;
    if (
      host.party === null ||
      !host.bills.some((bill) => bill.workingOrderId === host.orderId && bill.status === "open") ||
      members.some(({ kind }) => kind === "cancelled_charged")
    )
      return;
    const [slice] = members;
    if (
      members.length === 1 &&
      slice!.quantity === "1" &&
      slice!.row.unitPrecision === 0 &&
      slice!.row.countsWholePortions !== false &&
      Number(slice!.row.quantity) > 1
    ) {
      const part: MoveDishPart = {
        lineId: slice!.row.lineId,
        quantity: "1",
        state: slice!.kind === "served" ? "served" : "unserved",
      };
      const selection = { part, seen: slice!, sheet: null };
      if (this.#portionRows(selection, this.#sources()).length === 0) return;
      return (event) => {
        const sheet = (event.currentTarget as HTMLElement).closest<WtRowActions>("wt-row-actions");
        open(() => {
          if (this.#portionRows(selection, this.#sources()).length === 0) return;
          this.#portion = { ...selection, sheet };
          return new Set([part.lineId]);
        });
      };
    }
    const seen = new Map(members.map(({ row, quantity }) => [row.lineId, quantity]));
    if (seen.size !== members.length || this.exactPicks(seen) === undefined) return;
    return () => open(() => this.exactPicks(seen));
  }

  /** On a bill with a receipt, leaves out a dish cancelled at no charge, unless it is in a set menu:
   * the box refuses to move one a receipt lists. On a bill without one it stays, as left behind it
   * could stop Finish table. */
  #sources(): DishSources {
    const { bills, orderId } = this.options.host;
    const sources = this.options.dishSources();
    return bills.find((bill) => bill.workingOrderId === orderId)?.receiptAvailable
      ? { ...sources, freedLeftOut: true }
      : sources;
  }

  #portionRows(selection: SelectedPortion, sources: DishSources): PickRow[] {
    const { seen, part } = selection;
    const host = this.options.host;
    const current = host.currentOrders;
    const row =
      current === null
        ? undefined
        : [...current.ungrouped, ...current.groups.flatMap(({ rows }) => rows)].find(
            ({ lineId, workingOrderId }) =>
              lineId === part.lineId && workingOrderId === host.orderId,
          );
    const line = sources.lines.find(({ id }) => id === part.lineId);
    if (
      row === undefined ||
      line === undefined ||
      row.workingOrderId !== seen.row.workingOrderId ||
      Number(line.quantity) !== Number(row.quantity) ||
      row.quantity !== seen.row.quantity ||
      row.netAmount !== seen.row.netAmount ||
      row.servedQuantity !== seen.row.servedQuantity ||
      row.cancelledQuantity !== seen.row.cancelledQuantity ||
      sources.setMenus?.dishes.some(({ lineId }) => lineId === part.lineId)
    )
      return [];
    const extras = sources.lines
      .filter((extra) => extra.parentLineNo === line.lineNo)
      .map((extra) => ({
        ...extra,
        quantity: divideDecimal(decimal(extra.quantity), decimal(line.quantity), QUANTITY_SCALE),
      }));
    return pickRows(
      {
        floor: this.options.dishGroupsFor(sources).floor,
        groups: [
          {
            members: [{ ...line, quantity: part.quantity }],
            extras,
            each: decimal(seen.amount),
          },
        ],
      },
      new Set([part.lineId]),
    );
  }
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
    sources: DishSources = this.#sources(),
  ): PickRow[] {
    return this.#portion === undefined
      ? pickRows(this.options.dishGroupsFor(sources), picks)
      : this.#portionRows(this.#portion, sources);
  }

  exactPicks(seen: ReadonlyMap<string, string>): Picks | undefined {
    const picks = new Set(seen.keys());
    if (picks.size === 0) return;
    const rows = pickRows(this.options.dishGroupsFor(this.#sources()), picks);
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
    if (this.#draft) return;
    const drawn = this.#moveDishesDrawn;
    if (
      options.actionStep !== "move-dishes" ||
      drawn === undefined ||
      options.moveDishesPicks.size === 0
    )
      return;
    const sources = this.#sources();
    if (this.#portion !== undefined) {
      if (this.#portionRows(this.#portion, sources).length === 0) {
        options.moveDishesPicks = new Set();
        options.actionsChanged();
      }
      return;
    }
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
    const sources = this.#sources();
    const draft = this.#draft;
    const rows = draft ? [] : this.#moveDishesRows(options.moveDishesPicks, sources);
    this.#moveDishesDrawn = { ...sources, rows };
    const lineIds = draft
      ? [...options.moveDishesPicks]
      : pickedLineIds(rows, options.moveDishesPicks);
    const chosen = this.chosen();
    const locked = draft ? draft.ids.length === 1 : this.#portion !== undefined;
    const current = draft?.current() ?? true;
    const canMove =
      lineIds.length > 0 &&
      chosen !== undefined &&
      (draft ? current : !locked || rows[0]!.limit === 1);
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
      label: t(locked ? "table.action_move_dishes" : "table.move_dishes_how_many"),
      showLabel: !locked,
    };
    return moveDishesStep({
      draft: current ? draft : undefined,
      rows,
      picks: options.moveDishesPicks,
      chosen,
      canMove,
      locked,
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
        if (locked || !options.actionControlCurrent(event)) return;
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
    const draft = this.#draft;
    if (draft) {
      const destination = this.chosen();
      if (!draft.current() || !options.moveDishesPicks.size || destination === undefined) return;
      const toTable = destination !== null && typeof destination === "object";
      const picks = options.moveDishesPicks;
      const split = draft.split();
      if (split.length !== draft.ids.length) return;
      const draftLines = split.filter((_, i) => picks.has(draft.ids[i]!));
      options.closeActions();
      const review = () => {
        if (!options.host.isConnected || options.actionStep !== "closed" || !draft.restore(picks))
          return;
        options.actionVerb = "move-dishes";
        options.actionStep = "move-dishes";
        options.moveDishesTo = toTable ? undefined : destination;
        options.focusStep();
        options.watchActions();
      };
      const detail: MoveDishesDetail = toTable
        ? { lineIds: [], draftLines, toBillId: null, ...destination, review }
        : { lineIds: [], draftLines, toBillId: destination, review };
      options.dispatch("move-dishes", detail);
      return;
    }
    const rows = this.#moveDishesRows();
    const lineIds = pickedLineIds(rows, options.moveDishesPicks);
    const portion = this.#portion;
    const destination = this.chosen();
    if (
      lineIds.length === 0 ||
      destination === undefined ||
      (portion !== undefined && rows[0]!.limit !== 1)
    )
      return;
    const picks = options.moveDishesPicks;
    const toTable = destination !== null && typeof destination === "object";
    options.closeActions();
    const review = () => {
      if (!options.host.isConnected || options.actionStep !== "closed") return;
      const sources = this.#sources();
      if (portion !== undefined && this.#portionRows(portion, sources).length === 0) return;
      this.#portion = portion;
      options.actionVerb = "move-dishes";
      options.actionStep = "move-dishes";
      options.moveDishesPicks =
        portion === undefined ? tidyPicks(rows, options.dishGroupsFor(sources), picks) : picks;
      options.moveDishesTo = toTable ? undefined : destination;
      options.moveDishesTo = this.chosen();
      options.focusStep();
      options.watchActions();
    };
    const detail: MoveDishesDetail = toTable
      ? { lineIds, toBillId: null, ...destination, review }
      : { lineIds, toBillId: destination, review };
    if (portion !== undefined) detail.part = portion.part;
    options.dispatch("move-dishes", detail);
  }
  chooseTable(table: TableState, prompt: object): void {
    this.options.moveDishesTo = { toTableId: table.id, prompt };
    this.backToDishes();
    this.options.actionsChanged();
  }
}
