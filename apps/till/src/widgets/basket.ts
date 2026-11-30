import { refreshProductDeclarations } from "../state/menu-refresh.js";
import { type BillDiscountsView, discountFoot, discountsUnder } from "./bill-discount-row.js";
import "./modifier-picker.js";
import "./order-kitchen-note.js";
import type { SaveKitchenNoteDetail } from "./order-kitchen-note.js";
import { billNoteMenu, billNoteMenuStyles } from "./bill-note-menu.js";
import { placeOrderSheet } from "../screens/table-action-panel-placement.js";
import type { ModifierConfirmDetail, StagedRemoval } from "./modifier-picker.js";
import type { ProductAllergens } from "@waitron/shared";
import {
  ContentLanguageController,
  currentContentLanguages,
  formatDecimalInput,
  Gestures,
  preventTouchContextMenu,
} from "@waitron/ui";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import { type Decimal, decimal, formatMoney, grossOf, multiplyDecimal } from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { CoursePrice } from "../state/table-set-menu-bill.js";
import { setMenuTag, setMenuTagStyles } from "./set-menu-presentation.js";
import { nutritionIcons, nutritionIconStyles } from "./nutrition-icons.js";
import { nutritionDietLabels } from "../diet-labels.js";
import { optionAnswers } from "./option-snapshot.js";
import { dishGross, extraGross, quantityLabel } from "../state/order-line.js";
import { asServedAllergens, asServedDiet } from "../state/as-served.js";
import { dietBadgeStyles, extraNutrition } from "./diet-badges.js";
import { lineExtrasEditorStyles, renderLineExtrasEditor } from "./line-extras-editor.js";
import { StoreChangeController } from "../state/store-controller.js";
import { extrasKeptForWithdrawnChoice } from "../state/working-order.js";
import type {
  LineSelection,
  OrderLine,
  SelectedExtra,
  WorkingOrderStore,
} from "../state/working-order.js";
import {
  draftRow,
  draftRowStyles,
  draftRowTap,
  lineMarks,
  notOfferedBadgeStyles,
  notOfferedMarker,
  pickQuantityBadge,
} from "./draft-row.js";
import { draftLinePrice } from "../state/draft-layout.js";
import { lineProductName, soldByTheUnit } from "./product-name.js";
import { lineTotal, priceWasStyles } from "./price-was.js";
import {
  adjustableListing,
  billGross,
  lineAdjustTarget,
  rowAdjustTarget,
  storedListing,
} from "../state/adjust-target.js";
import type { AdjustKind, AdjustTarget } from "./adjustment-dialog.js";
import type { AdjustDetail } from "../screens/till-table-order-screen.js";
import type { Station, TabLine } from "../api/kitchen-api.js";
import type { TillCourse } from "../api/device-session-api.js";
import type { TillProduct } from "../api/menu-api.js";

/** How long an edit lock lasts before the basket says so, so a quick lock does not flicker. */
const EDITS_PAUSED_NOTE_DELAY_MS = 500;

/** The stored dishes a basket line stands for: every member of a retrieved row of identical
 * portions, or its one dish. Null when the listing lacks one of them. */
function listedDishes(
  line: OrderLine,
  byId: (id: string | undefined) => TabLine | undefined,
): TabLine[] | null {
  const ids = line.portionLineIds ?? [line.workingOrderLineId];
  const dishes = ids.map(byId);
  return dishes.every((dish) => dish !== undefined) ? dishes : null;
}

const lineIdsOf = (dishes: readonly TabLine[]) =>
  dishes.length > 1 ? { lineIds: dishes.map((dish) => dish.id) } : {};

/** A stored order's lines as the server listed them, and the revision they were read at. */
export interface StoredLines {
  orderId: string;
  revision: number;
  lines: readonly TabLine[];
}

/**
 * The running order. It holds no basket state of its own, so it can never disagree with the store the
 * pay flow reads.
 */
@customElement("till-basket")
export class TillBasket extends LitElement {
  static override styles = [
    baseStyles,
    nutritionIconStyles,
    setMenuTagStyles,
    dietBadgeStyles,
    lineExtrasEditorStyles,
    priceWasStyles,
    notOfferedBadgeStyles,
    billNoteMenuStyles,
    css`
      :host {
        display: block;
        container-type: inline-size;
      }

      :host([line-details]) wt-button::part(button) {
        min-height: var(--wt-tap-min);
      }

      .line-tools:not([hidden]) {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
      }

      .entry {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
      }

      .entry-body {
        min-width: 0;
      }

      .entry-end {
        display: flex;
      }

      .line-actions,
      .bill-adjust {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--wt-space-2);
        padding: var(--wt-space-1) 0 var(--wt-space-2);
      }

      .edits-paused {
        margin: 0;
        padding: var(--wt-space-2) var(--wt-space-4);
        color: var(--wt-color-text-muted);
        text-align: center;
      }

      .empty {
        margin: 0;
        padding: var(--wt-space-4);
        color: var(--wt-color-text-muted);
        text-align: center;
      }

      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
        padding: var(--wt-space-2) 0;
        border-bottom: 1px solid var(--wt-color-border);
      }

      .line .name {
        flex: 1;
        min-width: min(100%, calc(var(--wt-tap-min) * 3));
        overflow-wrap: anywhere;
      }

      .product-name {
        hyphens: auto;
        /* No hyphen in a word under 8 letters (conventions-ui.md, "A name's language"). */
        hyphenate-limit-chars: 8 auto auto;
      }

      /* The name, or what is slotted in its place, on a row of its own above the line's controls,
         which wrap rather than run past the basket's edge when they do not fit on one row. */
      :host([stacked]) .line {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
      }

      :host([stacked]) .line .name {
        flex-basis: 100%;
      }

      :host([stacked]) .line .qty {
        margin-inline-end: auto;
      }

      :host([line-details]) .order-lines {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto max-content auto auto auto;
        column-gap: var(--wt-space-2);
      }
      :host([line-details]) .order-lines > slot {
        grid-column: 1 / -1;
      }
      :host([line-details]) .entry,
      :host([line-details]) .entry-body,
      :host([line-details]) .line,
      :host([line-details]) .option {
        display: grid;
        grid-template-columns: subgrid;
        column-gap: var(--wt-space-2);
      }
      :host([line-details]) .entry {
        grid-column: 1 / -1;
      }
      :host([line-details]) .entry-body {
        grid-column: 1 / 6;
      }
      :host([line-details]) .entry-end {
        grid-column: 6;
        grid-row: 1;
      }
      :host([line-details]) .entry-body > * {
        grid-column: 1 / -1;
      }
      :host([line-details]) .line .name {
        -webkit-user-select: none;
        user-select: none;
        grid-column: 1;
        min-width: 0;
      }
      :host([line-details]) .line .qty {
        grid-column: 2;
        margin-inline-end: 0;
      }
      /* The name column is too narrow for the mark, so a marked name takes the row and its controls
         drop to the next row, in their own columns. */
      :host([line-details]) .period-ended-entry .line .name {
        grid-column: 1 / -1;
      }
      :host([line-details]) .line-total,
      :host([line-details]) .option-total {
        grid-column: 3;
        text-align: end;
      }
      :host([line-details]) [data-line-detail] {
        grid-column: 4;
      }
      :host([line-details]) .remove,
      :host([line-details]) .remove-gap,
      :host([line-details]) [data-remove-extra] {
        grid-column: 5;
      }
      :host([line-details]) .option .name {
        grid-column: 1;
        min-width: 0;
      }
      :host([line-details]) .option .qty {
        grid-column: 2;
      }
      :host([line-details][stacked]) .line .name {
        grid-column: 1 / -1;
      }
      :host([line-details][stacked]) .line .qty {
        grid-column: 1 / 3;
        justify-self: start;
      }
      :host([line-details][stacked]) .option .name {
        grid-column: 1 / 3;
      }
      :host([line-details][stacked]) .option .qty {
        grid-column: 1 / 3;
      }
      @container (width < 360px) {
        :host([line-details]) .order-lines {
          grid-template-columns: minmax(0, 1fr) auto max-content;
        }
        :host([line-details]) .entry-body {
          grid-column: 1 / -1;
        }
        :host([line-details]) .entry-end {
          grid-column: 1 / -1;
          grid-row: auto;
        }
        :host([line-details]) .line .name {
          grid-column: 1 / -1;
        }
        :host([line-details]) .option .name {
          grid-column: 1 / 3;
        }
        :host([line-details]) .line .qty,
        :host([line-details]) .option .qty {
          grid-column: 1 / 3;
        }
        :host([line-details]) [data-line-detail] {
          grid-column: 2;
        }
        :host([line-details]) .remove,
        :host([line-details]) .remove-gap,
        :host([line-details]) [data-remove-extra] {
          grid-column: 3;
        }
      }

      .line-after {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--wt-space-2);
      }

      /* The per-line note editor (order-line customisation) — an inline expander opened by the line's
         Note button, indented under the dish like its option/allergen/diet sub-rows. */
      .line-extras-editor {
        padding: var(--wt-space-2) 0 var(--wt-space-3);
        padding-left: var(--wt-space-4);
      }

      /* The at-a-glance read-out of a line's SET note (order-line customisation) — indented under the
         dish like the allergen/diet rows, a label plus the value. */
      .line-extras {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: var(--wt-space-1) var(--wt-space-2);
        padding: var(--wt-space-1) 0 var(--wt-space-2);
        padding-left: var(--wt-space-4);
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }

      .line-extras-label {
        font-weight: var(--wt-font-weight-bold);
      }

      .qty {
        color: var(--wt-color-text-muted);
      }

      /* The stepper fits a whole-portion count in the quantity column. */
      .stepper {
        display: inline-flex;
        align-items: center;
        gap: var(--wt-space-2);
      }

      .count {
        min-width: 1.5ch;
        text-align: center;
        font-variant-numeric: tabular-nums;
      }

      .line-total {
        font-variant-numeric: tabular-nums;
      }

      /* Unseen copies of the − and × a dish the kitchen has does not offer, so its count, total and
         Note line up with the rows that keep them whatever width the font gives those buttons. */
      .step-gap,
      .remove-gap {
        visibility: hidden;
      }

      /* The price before an adjustment stands above the price now, so the column stays narrow. */
      .line-total .list-total,
      .option-total .list-total {
        display: block;
      }

      /* A pick, and a frozen options answer — indented beneath its dish, name left and any price
         right, with no quantity column and no remove control (a child is not independently
         deletable; removing the dish removes it). */
      .option {
        display: grid;
        grid-template-columns: 1fr auto;
        align-items: center;
        gap: var(--wt-space-3);
        padding: var(--wt-space-1) 0;
        padding-left: var(--wt-space-4);
        color: var(--wt-color-text-muted);
      }

      .option .name {
        overflow-wrap: anywhere;
      }

      .option-total {
        font-variant-numeric: tabular-nums;
      }

      .period-ended {
        display: inline-block;
        overflow-wrap: normal;
        color: var(--wt-color-warning);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }

      .period-ended-entry {
        padding-inline-start: var(--wt-space-2);
        border-inline-start: var(--wt-space-1) solid var(--wt-color-warning);
      }

      .allergen-chip {
        display: inline-block;
        padding: 0 var(--wt-space-2);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-full, 999px);
      }

      /* A selected extra's OWN allergens/diet (nutrition redesign, pass 1), indented under its option
         row, its own list beside the dish's own rows below — never a fold. The chip/badge look comes from
         the shared .allergen-chip and dietBadgeStyles; only the indent + spacing is basket-specific. */
      .extra-nutrition {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-1) var(--wt-space-2);
        padding: 0 0 var(--wt-space-1);
        padding-left: var(--wt-space-4);
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }

      .extra-allergens,
      .extra-diet {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-1) var(--wt-space-2);
      }
    `,
    draftRowStyles,
  ];

  /** The order this basket shows and mutates. Set before the widget connects (its lifecycle subscribes). */
  @property({ attribute: false }) store!: WorkingOrderStore;
  @property({ attribute: false }) coursePrices?: ReadonlyMap<OrderLine, CoursePrice>;
  @property({ attribute: false }) placedPrice?: (line: OrderLine) => string | undefined;
  @property({ attribute: false }) ungroupedSetMenuPrice?: (line: OrderLine) => string;

  /**
   * The lines shown, by their place in {@link store}; unset shows every line. Each shown line has three
   * slots named by that place: `lead-<n>` replaces the line's name, and `after-<n>` sits under the
   * line's row; `end-<n>` spans the row and its details at the trailing edge.
   */
  @property({ attribute: false }) lineIndexes?: readonly number[];

  @property({ type: Boolean, reflect: true }) stacked = false;
  @property({ type: Boolean, reflect: true, attribute: "line-details" }) lineDetails = false;
  /** Each unsent line as one compact row (`draft-row.ts`); sent lines keep the full row. */
  @property({ type: Boolean }) compactRows = false;
  /** The compact rows held ready to drag. */
  @property({ attribute: false }) draggedLines?: readonly OrderLine[];
  @property({ attribute: false }) openedLine?: OrderLine;
  @property({ type: Boolean }) readOnly = false;
  @property({ type: Boolean }) allowPickRemoval = false;
  @property({ attribute: false }) draftParent?: object;
  @property({ attribute: false }) courses: readonly TillCourse[] = [];

  /** The stored order the basket holds, as the server last listed it; null when not known. While it
   * is known, a dish the kitchen has shows no × and no `−`, and the adjustments are offered only
   * while the basket is exactly what the listing lists. */
  @property({ attribute: false }) storedLines: StoredLines | null = null;
  /** Collection keeps declarations visible while its adjustment listing is withheld. */
  @property({ attribute: false }) nutritionLines: StoredLines | null = null;
  @property({ attribute: false }) stationMoveLines: StoredLines | null = null;

  /** A pay, place or hold of the basket's order is out, so no adjustment is offered. */
  @property({ type: Boolean }) orderInFlight = false;
  /** The stored order's pending discounts; kept while the basket is read only (D23). */
  @property({ attribute: false }) discounts: BillDiscountsView | null = null;

  /** Built when {@link storedLines} changes, not searched for line by line on every render. */
  #listedById = new Map<string, TabLine>();
  #nutritionById = new Map<string, TabLine>();
  #nutritionExtraByPick = new Map<string, TabLine>();
  #listedExtras = new Map<number, TabLine[]>();
  #listedTotal: Decimal = decimal("0");
  @property({ attribute: false }) makeAtStations: Station[] = [];

  /** The line whose note editor is open, by the line itself rather than its place: other lines move
   * under it (a remove elsewhere, another basket showing the same order), and a note, which can
   * carry allergy information, must never reattach to the line that slid into its place. */
  @state() private editingLine: OrderLine | null = null;

  /** Assigned only through {@link #openModifierPicker} / {@link #closeModifierPicker}, which keep
   * {@link #modifierSelection} in step with it. */
  @state() private modifierLine: OrderLine | null = null;

  /** Whether the host has put tools in the open row's `detail-N` slot. */
  @state() private lineToolsSlotted = false;

  /**
   * Built once when the picker opens, not per render: Lit's default `hasChanged` is an identity check,
   * so a fresh literal in `render()` would re-render the dialog on every basket render.
   */
  #modifierSelection: LineSelection | null = null;
  #modifierProduct?: TillProduct;
  #modifierCourse?: string;
  #modifierRemoval?: StagedRemoval;
  #modifierNote = false;

  /** Detects a whole-basket swap: `clear` mints a fresh id and `loadFrom` adopts the retrieved order's,
   * while an in-basket add / remove / edit keeps it. */
  #lastStoreId?: string;
  #gestures?: Gestures;
  #pressedLine: OrderLine | null = null;
  #pausedTimer?: ReturnType<typeof setTimeout>;
  #pausedShown = false;
  readonly #clearPress = () => {
    this.#pressedLine = null;
  };

  openLineDetails(line: OrderLine, { note = false }: { note?: boolean } = {}): void {
    if (!this.isConnected || !this.store.lines.includes(line)) return;
    this.#openModifierPicker(line);
    if (this.modifierLine === line) this.#modifierNote = note;
  }

  #lineReadOnly(line: OrderLine): boolean {
    const listed = this.#listed(line, storedListing(this.store, this.storedLines));
    return (
      this.readOnly ||
      this.store.editsLocked ||
      (listed !== undefined && (listed.sentAt !== null || listed.firedAt !== null))
    );
  }

  #lineStationMove(line: OrderLine) {
    if (!this.lineDetails || !this.store.lines.includes(line)) return null;
    const listing = adjustableListing(this.store, this.stationMoveLines, this.orderInFlight);
    const dishes =
      listing === null
        ? null
        : listedDishes(line, (id) => listing.lines.find((row) => row.id === id));
    return listing !== null &&
      dishes !== null &&
      dishes.every(
        (listed) =>
          (listed.parentLineNo ?? null) === null &&
          listed.movable &&
          (listed.sentAt !== null || listed.firedAt !== null),
      )
      ? {
          workingOrderId: listing.orderId,
          lineId: dishes[0]!.id,
          ...lineIdsOf(dishes),
          name: this.#lineName(line),
          stationId: dishes[0]!.stationId,
          counter: true as const,
        }
      : null;
  }

  /** The row's tools under its course, left out of the panel's layout when there are none. */
  #lineTools(line: OrderLine) {
    const station = this.#lineStationAction(line);
    return html`<div
      slot="line-details"
      class="line-tools"
      ?hidden=${!this.lineToolsSlotted && station === nothing}
    >
      <slot
        name=${`detail-${this.store.lines.indexOf(line)}`}
        @slotchange=${(event: Event) => {
          this.lineToolsSlotted = (event.target as HTMLSlotElement).assignedElements().length > 0;
        }}
      ></slot>
      ${station}
    </div>`;
  }

  #lineStationAction(line: OrderLine) {
    const move = this.#lineStationMove(line);
    if (move === null) return nothing;
    return html`<wt-button
      variant="secondary"
      data-move-station=${this.store.lines.indexOf(line)}
      aria-label=${`${t("table.move_station")} · ${move.name}`}
      @click=${() => {
        const current = this.#lineStationMove(line);
        if (current === null) return;
        this.#closeModifierPicker();
        this.dispatchEvent(
          new CustomEvent("move-station", { detail: current, bubbles: true, composed: true }),
        );
      }}
      >${t("table.move_station")}</wt-button
    >`;
  }

  #openModifierPicker(line: OrderLine): void {
    if (!this.lineDetails || this.store.sending || this.orderInFlight) return;
    this.#modifierCourse =
      this.courses.length > 0 || (line.course !== undefined && line.course.id === line.courseId)
        ? (line.courseId ?? "")
        : undefined;
    this.modifierLine = line;
    this.#modifierProduct = line.product;
    this.#modifierSelection = {
      extras: line.extras ?? [],
      options: line.options ?? [],
      optionSnapshots: line.optionSnapshots,
      note: line.note ?? "",
    };
  }

  #closeModifierPicker(): void {
    this.modifierLine = null;
    this.lineToolsSlotted = false;
    this.#modifierSelection = null;
    this.#modifierProduct = undefined;
    this.#modifierCourse = undefined;
    this.#modifierRemoval = undefined;
    this.#modifierNote = false;
  }

  #stageRemoval(line: OrderLine, removal: StagedRemoval): void {
    if (this.#lineReadOnly(line) || this.store.sending || this.orderInFlight) return;
    this.openLineDetails(line);
    if (this.modifierLine === line) this.#modifierRemoval = removal;
  }

  #confirmModifiers(detail: ModifierConfirmDetail): boolean {
    const line = this.modifierLine;
    if (
      line === null ||
      !this.isConnected ||
      this.store.sending ||
      this.store.editsLocked ||
      this.orderInFlight ||
      this.#lineReadOnly(line)
    )
      return false;
    const index = this.store.lines.indexOf(line);
    if (index < 0) return false;
    const courseChanged = detail.courseId !== undefined && detail.courseId !== this.#modifierCourse;
    if (
      courseChanged &&
      detail.courseId !== "" &&
      !this.courses.some((course) => course.id === detail.courseId)
    )
      return false;
    const applied = this.store.setLineDetails(index, {
      quantity: detail.quantity ?? line.quantity,
      note: detail.note ?? "",
      selection: detail,
      product: detail.product,
      ...(courseChanged
        ? {
            course: {
              id: detail.courseId || undefined,
              value: this.courses.find((course) => course.id === detail.courseId),
            },
          }
        : {}),
    });
    if (applied) this.#closeModifierPicker();
    return applied;
  }

  constructor() {
    super();
    new ContentLanguageController(this);
    new StoreChangeController(
      this,
      () => this.store,
      "changed",
      () => this.#onStoreChanged(),
    );
  }

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("resize", this.#placeKitchenNote);
    this.addEventListener("pointerdown", this.#clearPress, true);
    this.#gestures = new Gestures(this, {
      longPress: () => {
        if (this.#pressedLine !== null) this.openLineDetails(this.#pressedLine);
      },
    });
    // Without this the first `"changed"` would read the unchanged id as a swap and close an open editor.
    this.#lastStoreId = this.store.id;
    this.#syncPausedNote();
  }

  override disconnectedCallback(): void {
    window.removeEventListener("resize", this.#placeKitchenNote);
    this.removeEventListener("pointerdown", this.#clearPress, true);
    this.#gestures?.disconnect();
    this.#gestures = undefined;
    this.#pressedLine = null;
    this.#stopPausedNote();
    super.disconnectedCallback();
  }

  #onStoreChanged(): void {
    if (this.lineDetails && this.store.editsLocked) {
      this.editingLine = null;
      this.#closeModifierPicker();
    }
    if (this.store.id !== this.#lastStoreId) {
      this.#lastStoreId = this.store.id;
      this.editingLine = null;
      this.#closeModifierPicker();
    }
    if (this.modifierLine !== null && !this.store.lines.includes(this.modifierLine))
      this.#closeModifierPicker();
    this.#syncPausedNote();
    this.requestUpdate();
  }

  #syncPausedNote(): void {
    if (!this.store.editLockHeld) {
      this.#stopPausedNote();
      return;
    }
    if (this.#pausedShown || this.#pausedTimer !== undefined) return;
    this.#pausedTimer = setTimeout(() => {
      this.#pausedTimer = undefined;
      this.#pausedShown = true;
      this.requestUpdate();
    }, EDITS_PAUSED_NOTE_DELAY_MS);
  }

  #stopPausedNote(): void {
    clearTimeout(this.#pausedTimer);
    this.#pausedTimer = undefined;
    this.#pausedShown = false;
  }

  #pausedNote() {
    return this.#pausedShown
      ? html`<p class="edits-paused" role="status">${t("basket.edits_paused")}</p>`
      : nothing;
  }

  #lineName(line: OrderLine): string {
    return lineProductName(line.product);
  }

  #answers(line: OrderLine): string[] {
    return optionAnswers(line.optionSnapshots, { reads: "staff" });
  }

  /**
   * A pick's own allergens and diet: as saved for a sent dish, otherwise from the list it was taken
   * from. `undefined` when that list does not offer it, so the row claims no empty declaration.
   */
  #extraOwnNutrition(
    line: OrderLine,
    extra: SelectedExtra,
  ):
    | {
        addAllergens: ProductAllergens | null;
        suitableFor: readonly string[];
      }
    | undefined {
    const dish = this.#sentLine(line);
    if (dish !== undefined) {
      const child = this.#nutritionExtraByPick.get(
        JSON.stringify([dish.lineNo, extra.listId, extra.productId]),
      );
      return child?.nutrition === undefined
        ? undefined
        : {
            addAllergens: child.nutrition.allergens,
            suitableFor: child.nutrition.dietaryDeclarations,
          };
    }
    const item = (line.product.offeredModifiers ?? [])
      .flatMap((entry) => (entry.kind === "extras" && entry.id === extra.listId ? entry.items : []))
      .find((candidate) => candidate.productId === extra.productId);
    return item === undefined
      ? undefined
      : { addAllergens: item.addAllergens, suitableFor: item.suitableFor };
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("store") && changed.get("store") !== undefined) {
      this.#lastStoreId = this.store.id;
      this.editingLine = null;
      this.#closeModifierPicker();
    }
    // A replaced store's lock is timed from the swap, never while the basket is off the page.
    if (changed.has("store") && this.isConnected) {
      this.#stopPausedNote();
      this.#syncPausedNote();
    }
    if (this.#modifierProduct && this.modifierLine)
      this.#modifierProduct = refreshProductDeclarations(
        this.#modifierProduct,
        this.modifierLine.product,
      );
    if (changed.has("nutritionLines") || changed.has("storedLines")) {
      const nutritionRows = (this.nutritionLines ?? this.storedLines)?.lines ?? [];
      this.#nutritionById = new Map(nutritionRows.map((row) => [row.id, row]));
      this.#nutritionExtraByPick = new Map(
        nutritionRows
          .filter((row) => row.parentLineNo != null)
          .map((row) => [JSON.stringify([row.parentLineNo, row.listId, row.productId]), row]),
      );
    }
    if (!changed.has("storedLines")) return;
    const rows = this.storedLines?.lines ?? [];
    this.#listedById = new Map(rows.map((row) => [row.id, row]));
    this.#listedExtras = new Map();
    for (const row of rows) {
      const parent = row.parentLineNo;
      if (parent === null || parent === undefined) continue;
      const siblings = this.#listedExtras.get(parent);
      if (siblings === undefined) this.#listedExtras.set(parent, [row]);
      else siblings.push(row);
    }
    this.#listedTotal = billGross(rows);
  }

  @property({ type: Boolean }) revealAdded = false;
  #revealedAddition?: { store: WorkingOrderStore; addition: number };
  /** An addition made while `revealAdded` is off counts as seen, so turning it on later (a phone
   * switching to Order) leaves the list at its top rather than scrolling to that dish. */
  override updated(): void {
    const store = this.store;
    if (
      this.#revealedAddition?.store === store &&
      this.#revealedAddition.addition === store.lastAddition
    )
      return;
    this.#revealedAddition = { store, addition: store.lastAddition };
    if (!this.revealAdded) return;
    const line = store.lastAdded;
    if (line === undefined) return;
    const generation = store.loadGeneration;
    requestAnimationFrame(() => {
      if (
        !this.isConnected ||
        this.store !== store ||
        store.loadGeneration !== generation ||
        store.lastAdded !== line
      )
        return;
      const index = store.lines.indexOf(line);
      const row = this.renderRoot
        .querySelector<HTMLElement>(`[data-line-detail="${index}"]`)
        ?.closest<HTMLElement>(".entry");
      if (row?.checkVisibility())
        row.scrollIntoView({
          block: "nearest",
          inline: "nearest",
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        });
    });
  }

  @property({ type: Boolean }) hideKitchenNote = false;
  @property({ attribute: false }) readBillNoteMenuInset?: () => number;

  readonly #placeKitchenNote = () => {
    const inset = this.readBillNoteMenuInset?.();
    if (inset === undefined) return;
    placeOrderSheet(this.renderRoot.querySelector("wt-row-actions"), inset);
    const editor = this.renderRoot.querySelector("till-order-kitchen-note");
    if (editor?.editorOpen) editor.panelInset = inset;
  };

  #kitchenNote(billLabel: string, busy: boolean) {
    if (this.hideKitchenNote) return nothing;
    const store = this.store;
    const readMenuInset = this.readBillNoteMenuInset;
    return html`<till-order-kitchen-note
      .billLabel=${billLabel}
      .readPanelInset=${readMenuInset}
      .focusMenu=${
        readMenuInset ? () => this.renderRoot.querySelector("wt-row-actions")?.focus() : undefined
      }
      .scopeKey=${store.kitchenNoteScopeKey}
      .note=${store.kitchenNote}
      .revision=${store.kitchenNoteRevision}
      .visit=${store.loadGeneration}
      .busy=${busy}
      @save-kitchen-note=${(event: CustomEvent<SaveKitchenNoteDetail>) => {
        if (store.persisted) return;
        event.stopPropagation();
        const detail = event.detail;
        if (detail.scopeKey === store.kitchenNoteScopeKey && detail.visit === store.loadGeneration)
          store.kitchenNote = detail.note;
      }}
    ></till-order-kitchen-note>`;
  }

  override render() {
    const store = this.store;
    const lines = store.lines;
    const busy = store.sending || store.editsLocked || this.orderInFlight;
    const billLabel = this.readBillNoteMenuInset
      ? store.label || t("floor.unsent_bill_unnumbered")
      : "";
    const kitchenNote = this.#kitchenNote(billLabel, busy);
    const noteMenu =
      billLabel && !this.hideKitchenNote
        ? billNoteMenu(billLabel, store.kitchenNote, busy, this.#placeKitchenNote, () =>
            this.renderRoot.querySelector("till-order-kitchen-note")?.openEditor("menu"),
          )
        : nothing;
    const beforeLines = billLabel ? noteMenu : kitchenNote;
    const afterLines = billLabel ? kitchenNote : nothing;
    if (lines.length === 0) {
      return html`${beforeLines} ${this.#pausedNote()}
        <p class="empty">${t("basket.empty")}</p>
        ${afterLines}`;
    }
    // The owner of `lineIndexes` hears of a change after this basket does, so a place the store no
    // longer has is skipped until it catches up.
    const shown = (this.lineIndexes ?? lines.map((_line, index) => index)).flatMap((index) => {
      const line = lines[index];
      return line === undefined ? [] : [[line, index] as const];
    });
    const listing = storedListing(this.store, this.storedLines);
    const recordedLine = this.modifierLine ? this.#sentLine(this.modifierLine) : undefined;
    const adjustable = this.readOnly
      ? null
      : adjustableListing(this.store, listing, this.orderInFlight);
    return html`
      ${beforeLines} ${this.#pausedNote()}
      <div class="order-lines" ?data-course-prices=${this.coursePrices !== undefined}>
        ${shown.map(([line, index]) => {
          const listed = this.#listed(line, listing);
          const setMenuPrice = line.setMenuId === undefined ? undefined : this.placedPrice?.(line);
          const sent = listed !== undefined && (listed.sentAt !== null || listed.firedAt !== null);
          const ended = line.blocked === undefined ? line.endedPeriod : undefined;
          if (this.compactRows && !sent)
            return draftRow({
              line,
              index,
              price: draftLinePrice(line, this.placedPrice),
              coursePrice: this.coursePrices?.get(line),
              nutrition: this.#nutrition(line),
              extraNutrition: (extra) => this.#extraOwnNutrition(line, extra),
              lastAdded: this.store.lastAdded === line,
              opened: this.openedLine === line,
              dragging: this.draggedLines?.includes(line) ?? false,
              disabled: this.#rowBlocked(),
              // A click can arrive before a lock or send has redrawn the row disabled.
              open: () => {
                if (!this.#rowBlocked()) this.dispatchEvent(draftRowTap(this.store, line, index));
              },
            });
          return html`
            <slot name=${`before-${index}`}></slot>
            <div class=${ended === undefined ? "entry" : "entry period-ended-entry"} part="entry">
              <div class="entry-body">
                <div
                  class="line"
                  @pointerdown=${(event: PointerEvent) => {
                    this.#pressedLine =
                      this.lineDetails &&
                      !event
                        .composedPath()
                        .some(
                          (node) =>
                            node instanceof Element &&
                            node.matches("wt-button, button, input, wt-input"),
                        )
                        ? line
                        : null;
                  }}
                  @contextmenu=${(event: PointerEvent) => {
                    if (this.#pressedLine === line) preventTouchContextMenu(event);
                  }}
                  @dblclick=${(event: MouseEvent) => {
                    if (
                      this.lineDetails &&
                      !event
                        .composedPath()
                        .some(
                          (node) =>
                            node instanceof Element &&
                            node.matches(
                              "wt-button, button:not([data-draft-select]), input, wt-input",
                            ),
                        )
                    )
                      this.openLineDetails(line);
                  }}
                >
                  <span class="name" part="name"
                    ><slot name=${`lead-${index}`}
                      ><span class="product-name" lang=${currentContentLanguages().defaultLanguage}
                        >${this.#lineName(line)}</span
                      ></slot
                    >${setMenuTag(setMenuPrice)}${this.#nutrition(line)}${lineMarks(line)}</span
                  >
                  ${this.#quantityCell(line, index, sent)}
                  ${this.#dishTotal(line, listed, line.setMenuId === undefined ? undefined : (setMenuPrice ?? this.ungroupedSetMenuPrice?.(line) ?? "0.00"))}
                  ${
                    this.lineDetails
                      ? html`<wt-button
                          variant="ghost"
                          size="md"
                          data-line-detail=${index}
                          aria-label=${`${t("line.options.button")} · ${this.#lineName(line)}`}
                          ?disabled=${this.store.sending || this.store.editsLocked || this.orderInFlight}
                          @click=${() => this.openLineDetails(line)}
                          ><span aria-hidden="true">ⓘ</span></wt-button
                        >`
                      : html`<wt-button
                          class="note-toggle"
                          variant="ghost"
                          size="md"
                          data-test=${`line-note-button-${index}`}
                          aria-expanded=${this.editingLine === line}
                          aria-label=${`${t("line.note.button")} ${this.#lineName(line)}`}
                          @click=${() => this.#toggleEditor(line)}
                        >
                          ${t("line.note.button")}
                        </wt-button>`
                  }
                  ${
                    (sent && adjustable === null) || this.readOnly || this.store.editsLocked
                      ? html`<wt-button class="remove-gap" variant="ghost" size="md" inert
                          ><span aria-hidden="true">×</span></wt-button
                        >`
                      : html`<wt-button
                          class="remove"
                          variant="ghost"
                          size="md"
                          aria-label=${`${t("action.remove")} ${this.#lineName(line)}`}
                          @click=${() => {
                            if (this.orderInFlight) return;
                            if (sent && listed !== undefined)
                              this.#adjust(
                                "cancel",
                                this.#dishesTarget(
                                  listedDishes(line, (id) =>
                                    id === undefined ? undefined : this.#listedById.get(id),
                                  )!,
                                  this.storedLines!,
                                  this.#lineName(line),
                                ),
                              );
                            else if (!this.#lineReadOnly(line)) this.store.removeLine(index);
                          }}
                        >
                          <span aria-hidden="true">×</span>
                        </wt-button>`
                  }
                </div>
                ${
                  !this.lineDetails && !sent && this.makeAtStations.length > 1
                    ? html`<div class="line-actions">
                        <wt-button
                          size="sm"
                          variant="ghost"
                          data-make-at=${index}
                          @click=${() => this.dispatchEvent(new CustomEvent("open-make-at", { detail: index, bubbles: true, composed: true }))}
                          >${this.#makeAtLabel(line)}</wt-button
                        >
                      </div>`
                    : nothing
                }
                ${
                  // Each row's actions sit straight under it, so a dish's are not read as its extra's.
                  adjustable !== null && listed !== undefined
                    ? this.#lineActions(line, index, listed, sent, adjustable)
                    : nothing
                }
                ${this.#extrasRow(line, index)} ${this.#extrasEditor(line)}
                ${(line.extras ?? []).map(
                  // No remove control: a pick goes only with its dish. Its own allergens and diet sit
                  // beside the dish's rows, never folded into them.
                  (extra, i) => {
                    const own = this.#extraOwnNutrition(line, extra);
                    const listedExtra = this.#listedExtra(listed, extra);
                    return html`
                      <div class="option">
                        <span class="name"
                          >${extra.name}${this.lineDetails ? nothing : pickQuantityBadge(extra.quantity)}</span
                        >
                        ${this.lineDetails ? html`<span class="qty">${formatDecimalInput(multiplyDecimal(decimal(line.quantity), decimal(String(extra.quantity))), currentLocale())}</span>` : nothing}
                        ${this.#extraTotal(line, extra, listedExtra)}
                        ${
                          this.lineDetails && this.allowPickRemoval && !this.#lineReadOnly(line)
                            ? html`<wt-button
                                data-remove-extra=${`${extra.listId}/${extra.productId}`}
                                variant="ghost"
                                aria-label=${`${t("action.remove")} ${extra.name}`}
                                @click=${() => this.#stageRemoval(line, { listId: extra.listId, productId: extra.productId })}
                                >×</wt-button
                              >`
                            : nothing
                        }
                      </div>
                      ${own ? extraNutrition(own, `option-allergens-${index}-${i}`, `option-diet-${index}-${i}`) : nothing}
                      ${
                        adjustable !== null && listedExtra !== undefined
                          ? this.#extraActions(
                              line,
                              extra,
                              `${index}-${i}`,
                              listedExtra,
                              sent,
                              adjustable,
                            )
                          : nothing
                      }
                    `;
                  },
                )}
                ${(line.notOfferedExtras ?? []).map(
                  (extra) => html`
                    <div class="option">
                      <span class="name"
                        >${extra.name}${pickQuantityBadge(extra.quantity)}${notOfferedMarker()}</span
                      >
                      <span class="option-total"
                        >${formatMoney(extraGross(line, extra), currentLocale())}</span
                      >
                    </div>
                  `,
                )}
                ${this.#answers(line).map((answer) => html`<div class="option modifier-answer"><span class="name">${answer}</span></div>`)}
                <div class="line-after"><slot name=${`after-${index}`}></slot></div>
              </div>
              <slot class="entry-end" name=${`end-${index}`}></slot>
            </div>
            ${discountsUnder(this.discounts, line.portionLineIds ?? [line.workingOrderLineId ?? ""], sent)}
          `;
        })}
      </div>
      ${this.discounts === null ? nothing : discountFoot(this.discounts)}
      ${adjustable === null ? nothing : this.#billAdjust()} ${afterLines}
      ${
        this.modifierLine && this.#modifierSelection
          ? html`<till-modifier-picker
              .draftParent=${this.draftParent}
              .product=${this.#modifierProduct}
              .lineDetails=${true}
              .withNote=${true}
              .focusNote=${this.#modifierNote}
              .readOnly=${this.#lineReadOnly(this.modifierLine)}
              .setMenuRowPrice=${this.#setMenuRowPrice(this.modifierLine)}
              .recordedWhenSent=${recordedLine !== undefined}
              .nutrition=${
                recordedLine === undefined
                  ? {
                      allergens: this.modifierLine.product.allergens,
                      dietaryDeclarations: nutritionDietLabels(
                        asServedDiet(this.modifierLine),
                        this.modifierLine.product.dietaryDeclarations,
                      ),
                    }
                  : (recordedLine.nutrition ?? null)
              }
              .extraAllergens=${(pick: SelectedExtra) =>
                this.modifierLine && this.#extraOwnNutrition(this.modifierLine, pick)?.addAllergens}
              .initialCourse=${this.#modifierCourse}
              .courseSnapshot=${this.modifierLine.course}
              .courseChoices=${this.courses.map((course) => ({ value: course.id, label: course.name }))}
              .disabled=${this.store.sending || this.store.editsLocked || this.orderInFlight}
              .quantity=${this.modifierLine.quantity}
              .retainedExtras=${this.#lineReadOnly(this.modifierLine) ? this.modifierLine.notOfferedExtras : extrasKeptForWithdrawnChoice(this.modifierLine)}
              .initialSelections=${this.#modifierSelection}
              .stagedRemoval=${this.#modifierRemoval}
              @wt-modifier-confirm=${(event: CustomEvent<ModifierConfirmDetail>) => {
                event.stopPropagation();
                if (!this.#confirmModifiers(event.detail)) event.preventDefault();
              }}
              @wt-modifier-cancel=${(event: Event) => {
                event.stopPropagation();
                this.#closeModifierPicker();
              }}
              >${this.#lineTools(this.modifierLine)} ></till-modifier-picker
            >`
          : nothing
      }
    `;
  }

  #setMenuRowPrice(line: OrderLine): CoursePrice | undefined {
    const price = this.coursePrices?.get(line);
    return price?.covered || price?.partly ? price : undefined;
  }

  #toggleEditor(line: OrderLine): void {
    this.editingLine = this.editingLine === line ? null : line;
  }

  #makeAtLabel(line: OrderLine): string {
    const station = this.makeAtStations.find((candidate) => candidate.id === line.makeAt);
    return station === undefined
      ? `${t("move_station.make_at")}…`
      : `${t("move_station.make_at")}: ${station.name}`;
  }

  #extrasRow(line: OrderLine, index: number) {
    if (line.note === undefined) return nothing;
    return html`
      <div class="line-extras" data-test=${`line-extras-${index}`}>
        ${
          this.lineDetails
            ? html`<wt-button
                  class="line-extras-note"
                  variant="ghost"
                  @click=${() => this.openLineDetails(line)}
                  >${line.note}</wt-button
                >
                ${
                  !this.#lineReadOnly(line)
                    ? html`<wt-button
                        data-remove-note
                        variant="ghost"
                        aria-label=${`${t("action.remove")} ${t("line.note.kitchen")}`}
                        @click=${() => this.#stageRemoval(line, "note")}
                        >×</wt-button
                      >`
                    : nothing
                } `
            : html`<span class="line-extras-note"
                ><span class="line-extras-label">${t("line.note.kitchen")}:</span>
                ${line.note}</span
              >`
        }
      </div>
    `;
  }

  #extrasEditor(line: OrderLine) {
    if (this.editingLine !== line) return nothing;
    return html`
      <div class="line-extras-editor">
        ${renderLineExtrasEditor({
          note: line.note ?? "",
          onNoteChange: (note) =>
            this.store.setLineExtras(this.store.lines.indexOf(line), { note }),
        })}
      </div>
    `;
  }

  /** `−` is disabled at 1: removing a line is the × control's job, never the stepper's. A dish the
   * kitchen has has no `−`: less of it leaves only through Cancel. */
  #quantityCell(line: OrderLine, index: number, sent: boolean) {
    if (this.readOnly || line.setMenuId !== undefined)
      return html`<span class="qty">${quantityLabel(line)}</span>`;
    if (!soldByTheUnit(line.product)) {
      const amount = quantityLabel(line);
      return this.lineDetails && !sent
        ? html`<wt-button
            class="qty"
            data-edit-amount
            variant="ghost"
            size="sm"
            aria-label=${`${amount} · ${t("line.options.button")} · ${this.#lineName(line)}`}
            ?disabled=${this.store.sending || this.store.editsLocked || this.orderInFlight}
            @click=${() => this.openLineDetails(line)}
            >${amount}</wt-button
          >`
        : html`<span class="qty">${amount}</span>`;
    }
    const count = Number(line.quantity);
    const name = this.#lineName(line);
    return html`
      <span class="qty stepper">
        ${
          sent
            ? html`<wt-button class="step-gap" variant="ghost" size="sm" inert
                ><span aria-hidden="true">−</span></wt-button
              >`
            : html`<wt-button
                class="step step-dec"
                variant="ghost"
                size="sm"
                aria-label=${`${t("basket.decrease")} ${name}`}
                ?disabled=${count <= 1 || this.store.editsLocked || this.orderInFlight}
                @click=${() => this.store.setLineQuantity(index, String(count - 1))}
              >
                <span aria-hidden="true">−</span>
              </wt-button>`
        }
        <span class="count">${line.quantity}</span>
        <wt-button
          class="step step-inc"
          ?disabled=${this.store.editsLocked || this.orderInFlight || this.store.canSelectProduct?.(line.product) === false}
          variant="ghost"
          size="sm"
          aria-label=${`${t("basket.increase")} ${name}`}
          @click=${() => this.store.setLineQuantity(index, String(count + 1))}
        >
          <span aria-hidden="true">+</span>
        </wt-button>
      </span>
    `;
  }

  #rowBlocked(): boolean {
    return this.store.sending || this.store.editsLocked || this.orderInFlight;
  }

  /** The dish as listed, by the stored line it came from. */
  #listed(line: OrderLine, listing: StoredLines | null): TabLine | undefined {
    const id = line.workingOrderLineId;
    if (id === undefined || listing === null) return undefined;
    return this.#listedById.get(id);
  }

  /** An extras pick as listed: the dish's child row of the same product from the same list. */
  #listedExtra(dish: TabLine | undefined, extra: SelectedExtra): TabLine | undefined {
    if (dish === undefined) return undefined;
    return this.#listedExtras
      .get(dish.lineNo)
      ?.find((row) => row.productId === extra.productId && row.listId === extra.listId);
  }

  /** The dish's total, and before it the total at its listed price when an adjustment changed it. */
  #dishTotal(line: OrderLine, listed: TabLine | undefined, placedPrice?: string) {
    const now = placedPrice === undefined ? dishGross(line) : grossOf(placedPrice, line.quantity);
    const unit = listed?.listUnitPriceGross;
    return lineTotal(unit === undefined ? now : grossOf(unit, line.quantity), now);
  }

  #extraTotal(line: OrderLine, extra: SelectedExtra, listed: TabLine | undefined) {
    const now = extraGross(line, extra);
    const unit = listed?.listUnitPriceGross;
    const before =
      unit === undefined ? now : extraGross(line, { price: unit, quantity: extra.quantity });
    return lineTotal(before, now, "option-total");
  }

  /** Cancel on a dish the kitchen has, and Comp on every dish, which covers its extras. */
  #lineActions(
    line: OrderLine,
    index: number,
    listed: TabLine,
    sent: boolean,
    listing: StoredLines,
  ) {
    const name = this.#lineName(line);
    const dishes = listedDishes(line, (id) =>
      id === undefined ? undefined : this.#listedById.get(id),
    );
    if (dishes === null) return nothing;
    return this.#adjustActions(
      "line",
      String(index),
      name,
      () => this.#dishesTarget(dishes, listing, name),
      sent,
      !this.lineDetails && sent && dishes.every((dish) => dish.movable)
        ? {
            workingOrderId: listing.orderId,
            lineId: listed.id,
            ...lineIdsOf(dishes),
            name,
            stationId: listed.stationId,
          }
        : null,
    );
  }

  /** A row of several portions is adjusted as one target over all of them; its extras have their
   * own Comp, as a line of one's do. */
  #dishesTarget(dishes: readonly TabLine[], listing: StoredLines, name: string): AdjustTarget {
    if (dishes.length === 1) return lineAdjustTarget(dishes[0]!, listing.lines, name);
    const row = rowAdjustTarget(dishes, listing.lines, name);
    delete row.extras;
    return row;
  }

  /** The same, on an extra, whole: on a row of several portions, that extra under every one.
   * Cancel only on a line of one while its dish is with the kitchen: the server cancels an extra
   * on its own only from its own line (`standInRow`, `apps/server/src/adjustments-apply.ts`). */
  #extraActions(
    line: OrderLine,
    extra: SelectedExtra,
    place: string,
    listedExtra: TabLine,
    sent: boolean,
    listing: StoredLines,
  ) {
    const name = fill(t("table.extra_of"), { extra: extra.name, dish: this.#lineName(line) });
    const dishes = listedDishes(line, (id) =>
      id === undefined ? undefined : this.#listedById.get(id),
    );
    if (dishes === null) return nothing;
    const target = (): AdjustTarget => {
      if (dishes.length === 1) return lineAdjustTarget(listedExtra, listing.lines, name);
      const across = rowAdjustTarget(dishes, listing.lines, name).extras!.find((one) =>
        one.lineIds!.includes(listedExtra.id),
      )!;
      return { ...across, name };
    };
    return this.#adjustActions("extra", place, name, target, sent && dishes.length === 1);
  }

  #adjustActions(
    row: "line" | "extra",
    place: string,
    name: string,
    target: () => AdjustTarget,
    sent: boolean,
    move: {
      workingOrderId: string;
      lineId: string;
      lineIds?: string[];
      name: string;
      stationId: string | null;
    } | null = null,
  ) {
    return html`<div class="line-actions">
      ${
        move === null
          ? nothing
          : html`<wt-button
              size="sm"
              variant="secondary"
              data-move-station=${place}
              aria-label=${`${t("table.move_station")} · ${name}`}
              @click=${() => this.dispatchEvent(new CustomEvent("move-station", { detail: { ...move, counter: true }, bubbles: true, composed: true }))}
              >${t("table.move_station")}</wt-button
            >`
      }
      ${
        sent
          ? html`<wt-button
              class="line-cancel"
              size="sm"
              variant="danger"
              data-cancel-line=${row === "line" ? place : nothing}
              data-cancel-extra=${row === "extra" ? place : nothing}
              aria-label=${`${t("table.cancel_line")} · ${name}`}
              @click=${() => this.#adjust("cancel", target())}
            >
              ${t("table.cancel_line")}
            </wt-button>`
          : nothing
      }
      <wt-button
        class="line-adjust"
        size="sm"
        variant="secondary"
        data-comp-line=${row === "line" ? place : nothing}
        data-comp-extra=${row === "extra" ? place : nothing}
        aria-label=${`${t("comp.title")} · ${name}`}
        @click=${() => this.#adjust("comp", target())}
      >
        ${t("comp.title")}
      </wt-button>
    </div>`;
  }

  #billAdjust() {
    const total = this.#listedTotal;
    return html`<div class="bill-adjust">
      <wt-button
        size="sm"
        variant="secondary"
        data-discount-bill
        @click=${() =>
          this.#adjust("discount", {
            lineId: null,
            name: t("adjust.whole_bill"),
            quantity: null,
            total,
            unitTotal: null,
          })}
      >
        ${t("table.discount_bill")}
      </wt-button>
    </div>`;
  }

  #adjust(kind: AdjustKind, target: AdjustTarget): void {
    const detail: AdjustDetail = { kind, target, counter: true };
    this.dispatchEvent(new CustomEvent("adjust", { detail, bubbles: true, composed: true }));
  }

  #sentLine(line: OrderLine): TabLine | undefined {
    const listing = storedListing(this.store, this.nutritionLines ?? this.storedLines);
    const row =
      listing === null || line.workingOrderLineId === undefined
        ? undefined
        : this.#nutritionById.get(line.workingOrderLineId);
    return row?.sentAt == null ? undefined : row;
  }

  #nutrition(line: OrderLine) {
    const recorded = this.#sentLine(line);
    if (recorded !== undefined)
      return nutritionIcons(
        recorded.nutrition?.allergens,
        nutritionDietLabels(undefined, recorded.nutrition?.dietaryDeclarations),
      );
    const served = asServedAllergens(line);
    return nutritionIcons(
      served.pending ? null : served.allergens,
      nutritionDietLabels(asServedDiet(line), line.product.dietaryDeclarations),
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-basket": TillBasket;
  }
}
