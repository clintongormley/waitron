import { type ReactiveControllerHost, type TemplateResult, css, html, nothing } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import type { TillApi } from "../api/client.js";
import type { OrderGroup } from "../api/kitchen-api.js";
import { t } from "../i18n/t.js";
import type { OrderSelection } from "../state/order-selection.js";
import type { LayoutGroup } from "../state/draft-layout.js";
import type { Place } from "../state/draft-place.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { groupNumberText } from "../widgets/group-name.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { trackDialog } from "../widgets/track-dialog.js";
import { placeInGap } from "./draft-drag.js";
import { type OrderSheetInsets, orderSheetPlacement } from "./table-action-panel-placement.js";

/** What the Move window reads from the order screen. */
export interface DraftMoveScreen {
  canDrag(store: WorkingOrderStore): boolean;
  scope(): string;
  groups(): string;
  api(): TillApi | undefined;
  epoch(): number;
  layout(store: WorkingOrderStore): LayoutGroup[];
  names(
    store: WorkingOrderStore,
    layout: readonly LayoutGroup[],
  ): ReadonlyMap<string, { name: string; markLabel: string }>;
  heldGroupIds(): ReadonlySet<string> | undefined;
  heldInOrder(): readonly OrderGroup[];
  endSelecting(): void;
  sheetInsets(): OrderSheetInsets;
  /** The selection foot's Move, which the sheet is placed beside when it is drawn as a panel. */
  moveButton(): Element | null;
}

interface Opening {
  scope: string;
  groups: string;
  api: TillApi | undefined;
  epoch: number;
  selected: readonly OrderLine[];
}

/** The draft's "Move to" sheet: where the ticked new dishes go. */
export class DraftMove {
  #store: WorkingOrderStore | null = null;
  #opening?: Opening;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly screen: DraftMoveScreen,
    private readonly selected: OrderSelection,
  ) {}

  close(): void {
    if (this.#store !== null) {
      this.#store = null;
      this.host.requestUpdate();
    }
    this.#opening = undefined;
  }

  /** Closes the window when the arrangement it was opened over has changed. */
  closeIfStale(): void {
    const move = this.#opening;
    if (
      move !== undefined &&
      (move.scope !== this.screen.scope() ||
        move.groups !== this.screen.groups() ||
        move.api !== this.screen.api() ||
        move.epoch !== this.screen.epoch())
    )
      this.close();
  }

  open(store: WorkingOrderStore): void {
    if (!this.screen.canDrag(store)) return;
    this.#opening = {
      scope: this.screen.scope(),
      groups: this.screen.groups(),
      api: this.screen.api(),
      epoch: this.screen.epoch(),
      selected: store.lines.filter((line) => this.selected.has(line)),
    };
    if (this.#store !== store) {
      this.#store = store;
      this.host.requestUpdate();
    }
  }

  #move(store: WorkingOrderStore, target: Place | "new", opening: Opening | undefined): void {
    if (
      opening === undefined ||
      opening !== this.#opening ||
      !this.screen.canDrag(store) ||
      store !== this.#store ||
      opening.scope !== this.screen.scope() ||
      opening.groups !== this.screen.groups() ||
      opening.api !== this.screen.api() ||
      opening.epoch !== this.screen.epoch()
    )
      return;
    const indexes = store.lines.flatMap((line, index) => (this.selected.has(line) ? [index] : []));
    if (
      indexes.length === 0 ||
      indexes.length !== opening.selected.length ||
      indexes.some((index, at) => store.lines[index] !== opening.selected[at])
    )
      return;
    if (target === "new") {
      const layout = this.screen.layout(store);
      placeInGap(store, layout, layout.length, indexes);
    } else {
      if (target.kind === "join" && !this.screen.heldGroupIds()?.has(target.groupId)) return;
      if (
        target.kind === "new" &&
        !store.lines.some(
          ({ place }) =>
            place?.kind === "new" &&
            place.slot === target.slot &&
            place.afterGroupId === target.afterGroupId &&
            place.beforeGroupId === target.beforeGroupId,
        )
      )
        return;
      store.setLinePlaces(indexes, target);
    }
    this.close();
    this.screen.endSelecting();
  }

  dialog(store: WorkingOrderStore): TemplateResult {
    const opening = this.#opening;
    const layout = this.screen.layout(store);
    const names = this.screen.names(store, layout);
    const holding = layout.filter((group) =>
      group.sections.some((section) =>
        section.indexes.some((index) => this.selected.has(store.lines[index]!)),
      ),
    );
    const current = holding.length === 1 ? holding[0]!.key : undefined;
    const option = (key: string, fallback: string, place: Place | "new") => {
      const name = names.get(key);
      return html`<button
        type="button"
        data-row-choice
        data-draft-move-to=${key}
        aria-current=${key === current ? "true" : nothing}
        @click=${() => this.#move(store, place, opening)}
      >
        ${
          place === "new"
            ? html`<wt-icon name="plus" size="lg" aria-hidden="true"></wt-icon>`
            : html`<wt-icon data-row-check name="check" size="lg" aria-hidden="true"></wt-icon>`
        }
        <wt-menu-row label=${name?.name ?? fallback} value=${name?.markLabel ?? ""}></wt-menu-row>
      </button>`;
    };
    const open = this.#store === store && !store.editsLocked && !store.sending;
    // Measuring the order column lays the page out, so only an open sheet does it.
    const insets = open ? this.screen.sheetInsets() : { start: 0, end: 0 };
    return html`<wt-step-sheet
      ${trackDialog()}
      data-draft-move-sheet
      heading=${t("table.move_to")}
      ?open=${open}
      .anchor=${open ? this.screen.moveButton() : null}
      style=${styleMap(orderSheetPlacement(insets))}
      @wt-step-sheet-dismiss=${(event: Event) => {
        event.stopPropagation();
        this.close();
      }}
    >
      ${option("fire", t("table.destination_fire_now"), { kind: "fire" })}
      ${layout
        .filter((group) => group.kind === "new")
        .map((group) => {
          const place = store.lines[group.sections[0]!.indexes[0]!]!.place!;
          return option(group.key, "", place);
        })}
      ${this.screen
        .heldInOrder()
        .map((group) =>
          option(
            `join:${group.id}`,
            t("table.draft_joins_group").replace("{n}", groupNumberText(group)),
            { kind: "join", groupId: group.id },
          ),
        )}
      ${option("new", t("table.new_course"), "new")}
    </wt-step-sheet>`;
  }
}

/** The Move to sheet's rows, as the bills sheet's: a teal check before the course the ticked dishes
 * are in, and New course teal, its plus in the same column. */
export const draftMoveStyles = css`
  [data-row-choice][data-draft-move-to] {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0;
  }
  [data-row-choice][data-draft-move-to]:not([aria-current]) > [data-row-check] {
    visibility: hidden;
  }
  [data-row-choice][data-draft-move-to] > wt-menu-row {
    grid-column: 2;
    color: inherit;
  }
  [data-row-choice][data-draft-move-to="new"] {
    color: var(--wt-color-primary-text);
  }
  [data-row-choice][data-draft-move-to] > wt-icon {
    --wt-action-native-icon-color: var(--wt-color-primary);
    margin-inline-start: var(--wt-menu-row-padding-start);
    color: var(--wt-action-native-icon-color);
    inline-size: max(calc(var(--wt-space-4) + var(--wt-space-1)), var(--wt-font-size-lg));
    block-size: max(calc(var(--wt-space-4) + var(--wt-space-1)), var(--wt-font-size-lg));
  }
`;
