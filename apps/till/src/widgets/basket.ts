import { refreshProductDeclarations } from "../state/menu-refresh.js";
import {
  type BillDiscountsView,
  discountFoot,
  discountsUnder,
  dishAndExtraLineIds,
} from "./bill-discount-row.js";
import "./modifier-picker.js";
import "./order-kitchen-note.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import "@waitron/ui/src/components/wt-course-heading.js";
import "./fired-ago.js";
import type { SaveKitchenNoteDetail } from "./order-kitchen-note.js";
import { billNoteMenu } from "./bill-note-menu.js";
import { quantityText } from "./dish-format.js";
import { basketStyles } from "./basket-styles.js";
import { placeOrderSheet, type OrderSheetInsets } from "../screens/table-action-panel-placement.js";
import type { ModifierConfirmDetail, StagedRemoval } from "./modifier-picker.js";
import type { ProductAllergens } from "@waitron/shared";
import {
  ContentLanguageController,
  currentContentLanguages,
  Gestures,
  preventTouchContextMenu,
} from "@waitron/ui";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { type Decimal, decimal, formatMoney, multiplyDecimal } from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { CoursePrice } from "../state/table-set-menu-bill.js";
import { setMenuTag } from "./set-menu-presentation.js";
import { nutritionIcons } from "./nutrition-icons.js";
import { nutritionDietLabels } from "../diet-labels.js";
import { optionAnswers } from "./option-snapshot.js";
import { extraGross, quantityLabel } from "../state/order-line.js";
import { asServedAllergens, asServedDiet } from "../state/as-served.js";
import { extraNutrition } from "./diet-badges.js";
import { renderLineExtrasEditor } from "./line-extras-editor.js";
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
  draftRowTap,
  lineMarks,
  notOfferedMarker,
  pickQuantityBadge,
} from "./draft-row.js";
import { draftLinePrice } from "../state/draft-layout.js";
import { revealAddedRow } from "./row-text.js";
import { lineProductName, soldByTheUnit } from "./product-name.js";
import {
  dishesTarget,
  dishTotal,
  extraTotal,
  lineIdsOf,
  listedDishes,
} from "./basket-listed-lines.js";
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
  static override styles = basketStyles;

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
  @property({ type: Boolean }) counterTicket = false;
  @property({ attribute: false }) counterBack?: () => void;
  @property({ attribute: false }) counterInvoice?: { disabled: boolean };
  @property({ attribute: false }) draggedLines?: readonly OrderLine[];
  @property({ attribute: false }) openedLine?: OrderLine;
  /** The ticked lines while the screen is selecting; unset otherwise. */
  @property({ attribute: false }) selectingLines?: readonly OrderLine[];
  /** The screen puts each new row's selection box in its grip's column at rest too. */
  @property({ type: Boolean }) gripBoxes = false;
  @property({ type: Boolean }) readOnly = false;
  @property({ type: Boolean }) counterRound = false;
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
      (this.counterRound && line.workingOrderLineId !== undefined) ||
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
    window.addEventListener("resize", this.#placeOrderPanels);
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
    window.removeEventListener("resize", this.#placeOrderPanels);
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
    if (!this.store.editLockHeld && !this.store.editsHeld) {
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
    const current = () =>
      this.isConnected &&
      this.store === store &&
      store.loadGeneration === generation &&
      store.lastAdded === line;
    requestAnimationFrame(() => {
      if (!current()) return;
      const index = store.lines.indexOf(line);
      const row = this.renderRoot
        .querySelector<HTMLElement>(`[data-line-detail="${index}"]`)
        ?.closest<HTMLElement>(".entry");
      if (!row?.checkVisibility()) return;
      // The screen measures its dock now: a ResizeObserver would report it after this scroll.
      this.dispatchEvent(new Event("reveal-added"));
      revealAddedRow(row, current);
    });
  }

  @property({ type: Boolean }) hideKitchenNote = false;
  @property({ attribute: false }) readOrderSheetInsets?: () => OrderSheetInsets;

  readonly #placeOrderPanels = () => {
    const insets = this.readOrderSheetInsets?.();
    if (insets === undefined) return;
    placeOrderSheet(this.renderRoot.querySelector("wt-row-actions"), insets);
    const editor = this.renderRoot.querySelector("till-order-kitchen-note");
    if (editor?.editorOpen) editor.panelInset = insets.start;
    const dish = this.renderRoot.querySelector("till-modifier-picker");
    if (dish) dish.orderSheetInsets = insets;
  };

  #kitchenNote(billLabel: string, busy: boolean) {
    if (this.hideKitchenNote) return nothing;
    const store = this.store;
    const readInsets = this.readOrderSheetInsets;
    return html`<till-order-kitchen-note
      .billLabel=${billLabel}
      .readPanelInset=${readInsets && (() => readInsets().start)}
      .focusMenu=${
        readInsets ? () => this.renderRoot.querySelector("wt-row-actions")?.focus() : undefined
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

  #compactSavedActions(line: OrderLine, index: number, listed: TabLine, adjustable: StoredLines) {
    return html`${this.#lineActions(line, index, listed, false, adjustable)}
    ${line.extras?.map((extra, i) => {
      const extraRow = this.#listedExtra(listed, extra);
      return extraRow === undefined
        ? nothing
        : this.#extraActions(line, extra, `${index}-${i}`, extraRow, false, adjustable);
    })}`;
  }

  override render() {
    const store = this.store;
    const lines = store.lines;
    const busy = store.sending || store.editsLocked || this.orderInFlight;
    const billLabel = this.readOrderSheetInsets
      ? store.label || t("floor.unsent_bill_unnumbered")
      : "";
    const kitchenNote = this.#kitchenNote(billLabel, busy);
    const noteMenu =
      billLabel && !this.hideKitchenNote
        ? billNoteMenu(
            billLabel,
            store.kitchenNote,
            busy,
            this.#placeOrderPanels,
            () => this.renderRoot.querySelector("till-order-kitchen-note")?.openEditor("menu"),
            this.counterInvoice,
          )
        : nothing;
    const beforeLines = this.counterTicket
      ? html`<wt-top-bar
            part="top-bar"
            .backLabel=${this.counterBack ? t("tab.counter") : null}
            .backAccessibleLabel=${this.counterBack ? t("counter.floor_back") : null}
            .backDisabled=${this.orderInFlight}
            @wt-back=${this.counterBack}
          >
            <slot name="counter-title" slot="title"></slot>
            <div slot="action">${noteMenu}</div>
          </wt-top-bar>
          <slot name="counter-status"></slot>`
      : billLabel
        ? noteMenu
        : kitchenNote;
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
    const adjustable =
      this.readOnly || this.counterRound
        ? null
        : adjustableListing(this.store, listing, this.orderInFlight);
    const rows = shown.map(([line, index]) => {
      const listed = this.#listed(line, listing);
      const recorded = listed ?? this.#sentLine(line);
      const at = recorded?.sentAt ?? recorded?.firedAt ?? null;
      const sent = listed !== undefined && (listed.sentAt !== null || listed.firedAt !== null);
      return {
        line,
        index,
        listed,
        sent,
        counterSent:
          this.counterTicket &&
          (at !== null || (this.counterRound && line.workingOrderLineId !== undefined)),
        at,
      };
    });
    const sentRows = rows.filter((row) => row.counterSent);
    if (this.counterRound) sentRows.sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
    const ordered =
      sentRows.length === 0 ? rows : [...sentRows, ...rows.filter((row) => !row.counterSent)];
    return html`
      ${beforeLines} ${this.#pausedNote()}
      <div class="order-lines" ?data-course-prices=${this.coursePrices !== undefined}>
        ${sentRows.length === 0 || this.counterRound ? nothing : html`<h3 class="counter-sent-heading" data-counter-sent>${t("table.sent_title")}</h3>`}
        ${ordered.map(({ line, index, listed, sent, counterSent, at }, position) => {
          const previous = ordered[position - 1];
          const heading =
            !this.counterRound || (previous?.counterSent === counterSent && previous.at === at)
              ? nothing
              : html`<wt-course-heading
                  mark=${counterSent ? "sent" : nothing}
                  mark-label=${counterSent ? t("table.sent_title") : nothing}
                >
                  ${at !== null ? html`<till-fired-ago .firedAt=${at} sent></till-fired-ago>` : t(counterSent ? "table.sent_title" : "table.draft_not_sent")}
                </wt-course-heading>`;
          const setMenuPrice = line.setMenuId === undefined ? undefined : this.placedPrice?.(line);
          const ended = line.blocked === undefined ? line.endedPeriod : undefined;
          const discountIds = this.#discountLineIds(line);
          const compactSent = counterSent && (this.readOnly || this.counterRound);
          if (
            line.custom === undefined &&
            (!this.counterTicket || line.setMenuId === undefined) &&
            ((this.compactRows && !sent && !counterSent) || compactSent)
          ) {
            const previousUnit = listed?.listUnitPriceGross;
            const row = draftRow({
              line,
              index,
              price: draftLinePrice(line, this.placedPrice),
              priceBefore:
                previousUnit === undefined || line.setMenuId !== undefined
                  ? undefined
                  : draftLinePrice({
                      ...line,
                      product: { ...line.product, unitPrice: previousUnit },
                    }),
              sent: compactSent,
              coursePrice: this.coursePrices?.get(line),
              nutrition: this.#nutrition(line),
              extraNutrition: (extra) => this.#extraOwnNutrition(line, extra),
              lastAdded: this.selectingLines === undefined && this.store.lastAdded === line,
              opened: this.openedLine === line,
              dragging: this.draggedLines?.includes(line) ?? false,
              selecting: this.selectingLines !== undefined,
              gripBox: this.gripBoxes,
              ticked: this.selectingLines?.includes(line) ?? false,
              plain: this.counterTicket,
              disabled: this.#rowBlocked(),
              below:
                adjustable !== null && listed !== undefined
                  ? this.#compactSavedActions(line, index, listed, adjustable)
                  : nothing,
              // A click can arrive before a lock or send has redrawn the row disabled.
              open: () => {
                if (this.#rowBlocked()) return;
                if (compactSent) this.openLineDetails(line);
                else this.dispatchEvent(draftRowTap(this.store, line, index));
              },
            });
            return html`${heading}${row}${
              this.discounts === null
                ? nothing
                : discountsUnder(
                    this.discounts,
                    [...discountIds.dish, ...discountIds.extras.flat()],
                    compactSent,
                    [...discountIds.unclaimed, ...discountIds.extras.flat()],
                  )
            }`;
          }
          return html`
            ${heading}<slot name=${`before-${index}`}></slot>
            <div
              class=${ended === undefined ? "entry" : "entry period-ended-entry"}
              part=${counterSent ? "entry sent-entry" : "entry"}
            >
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
                  ${this.#quantityCell(line, index, sent || counterSent)}
                  ${dishTotal(line, listed, line.setMenuId === undefined ? undefined : (setMenuPrice ?? this.ungroupedSetMenuPrice?.(line) ?? "0.00"))}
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
                                dishesTarget(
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
                ${discountsUnder(this.discounts, discountIds.dish, sent, discountIds.unclaimed)}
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
                        ${this.lineDetails ? html`<span class="qty">${quantityText(multiplyDecimal(decimal(line.quantity), decimal(String(extra.quantity))))}</span>` : nothing}
                        ${extraTotal(line, extra, listedExtra)}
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
                      ${discountsUnder(this.discounts, discountIds.extras[i] ?? [], sent)}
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
                  (extra, i) => html`
                    <div class="option">
                      <span class="name"
                        >${extra.name}${pickQuantityBadge(extra.quantity)}${notOfferedMarker()}</span
                      >
                      <span class="option-total"
                        >${formatMoney(extraGross(line, extra), currentLocale())}</span
                      >
                    </div>
                    ${discountsUnder(this.discounts, discountIds.extras[(line.extras?.length ?? 0) + i] ?? [], sent)}
                  `,
                )}
                ${this.#answers(line).map((answer) => html`<div class="option modifier-answer"><span class="name">${answer}</span></div>`)}
                <div class="line-after"><slot name=${`after-${index}`}></slot></div>
              </div>
              <slot class="entry-end" name=${`end-${index}`}></slot>
            </div>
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
              .orderSheetInsets=${this.readOrderSheetInsets?.()}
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
    if (line.makeAt === undefined) return `${t("move_station.make_at")}…`;
    const station = this.makeAtStations.find((candidate) => candidate.id === line.makeAt);
    return station === undefined
      ? t("move_station.make_at_unlisted")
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
    if (this.readOnly || (this.counterRound && sent) || line.setMenuId !== undefined)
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

  /** The stored lines `line`'s row and each of its extras' rows stand for, as discounts name them. */
  #discountLineIds(line: OrderLine): ReturnType<typeof dishAndExtraLineIds> {
    if (this.discounts === null) return { dish: [], extras: [], unclaimed: [] };
    const dishIds = line.portionLineIds ?? [line.workingOrderLineId ?? ""];
    const extraLines = dishIds.flatMap((id) => {
      const dish = this.#listedById.get(id);
      return dish === undefined ? [] : (this.#listedExtras.get(dish.lineNo) ?? []);
    });
    return dishAndExtraLineIds(dishIds, extraLines, [
      ...(line.extras ?? []),
      ...(line.notOfferedExtras ?? []),
    ]);
  }

  /** An extras pick as listed: the dish's child row of the same product from the same list. */
  #listedExtra(dish: TabLine | undefined, extra: SelectedExtra): TabLine | undefined {
    if (dish === undefined) return undefined;
    return this.#listedExtras
      .get(dish.lineNo)
      ?.find((row) => row.productId === extra.productId && row.listId === extra.listId);
  }

  /** Cancel on a dish the kitchen has, and Discount… on every dish, which covers its extras. */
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
      () => dishesTarget(dishes, listing, name),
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
    return row?.sentAt == null && row?.firedAt == null ? undefined : row;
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
