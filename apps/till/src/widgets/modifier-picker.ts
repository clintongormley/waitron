import { ContentLanguageController } from "@waitron/ui";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, draftScopeFor, FormFeedback, saveActionState } from "@waitron/ui";
import { assertQuantityPrecision } from "@waitron/menu/src/unit-validation.js";
import "@waitron/ui/src/components/wt-input.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { amountEntry } from "./till-amount-entry.js";
import type {
  ComboboxOption,
  DraftScope,
  LeaveCoordinator,
  LeaveReason,
  WtDialog,
} from "@waitron/ui";
import type { OptionSelection, OptionSnapshot, ProductAllergens } from "@waitron/shared";
import { compareDecimal, decimal, formatMoney, PORTIONS_AT_ONCE } from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";
import {
  extraGross,
  lineGross,
  offeredListsOf,
  productAsVariant,
  quantityLabel,
} from "../state/order-line.js";
import { optionSnapshotOf } from "../state/held-options.js";
import { sameExtraSelections } from "../state/held-extras.js";
import { allergensWithExtras } from "../state/party-allergy.js";
import {
  lineProductName,
  productName,
  productTilePrice,
  productUnit,
  rowUnitPrice,
  soldByTheUnit,
  unitName,
} from "./product-name.js";
import type { OrderSheetInsets } from "../screens/table-action-panel-placement.js";
import { renderPanelNutrition, renderRecordedGroups } from "./dish-options-recorded.js";
import { allowsAllergenChoice, EMPTY_MENU_FILTERS, type MenuFilters } from "../menu-filter.js";
import type { LineNutrition } from "../api/kitchen-api.js";
import type { CoursePrice } from "../state/table-set-menu-bill.js";
import { coursePriceText } from "./set-menu-presentation.js";
import { lineExtrasEditorStyles, renderLineExtrasEditor } from "./line-extras-editor.js";
import {
  renderExtraChoices,
  renderOptionChoices,
  renderVariantChoices,
} from "./dish-choice-groups.js";
import {
  dishOptionsPanelStyles,
  noteOnOneLine,
  renderDishOptionsPanel,
  renderPortionStepper,
  setMenuDishSubtitle,
} from "./dish-options-panel.js";
import type { LineSelection, OrderLine, SelectedExtra } from "../state/working-order.js";
import type { OfferedExtraItem, OfferedExtrasList, OfferedOptionsList } from "../api/client.js";
import type { TillCourse } from "../api/device-session-api.js";
import type { TillProduct } from "../api/menu-api.js";

interface ModifierDraft {
  quantity: string;
  variantId: string;
  picks: Record<string, number>;
  answers: Record<string, string>;
  note: string;
  courseId: string | null;
}

export type StagedRemoval = "note" | { listId: string; productId: string };

export interface ModifierConfirmDetail extends LineSelection {
  quantity?: string;
  product: TillProduct;
  courseId?: string;
}

/** What an inline picker tells its host after any update that moves one of these. `quantity` and
 * `extras` are what a confirm would send now; the rest of the selection arrives with the confirm. */
export interface ModifierChangeDetail extends Pick<ModifierConfirmDetail, "quantity" | "extras"> {
  /** The draft differs from what it opened with, or from what it last confirmed; always true for a
   * picker opened with no `initialSelections`, as a new dish may be added unchanged. */
  changed: boolean;
  /** Whether {@link confirm} would save now. */
  savable: boolean;
  /** Whether the host should show `form.fix_fields` now. */
  fixFields: boolean;
}

/**
 * One pick's identity while the dialog is open. A product can be offered by two of a dish's lists at
 * two prices, so the list has to be part of the key: counting by product alone would make one
 * stepper move both rows.
 */
function pickKey(listId: string, productId: string): string {
  return `${listId}\u0000${productId}`;
}

/**
 * Walks the dish's offered lists in the order the offer gives them, which nothing here re-sorts.
 *
 * It reads the STAFF name of every list, label and offered product. The till is a staff surface; the
 * diner's and the cook's wordings belong to the receipt and the kitchen ticket.
 */
@customElement("till-modifier-picker")
export class TillModifierPicker extends LitElement {
  constructor() {
    super();
    new ContentLanguageController(this);
  }

  static override styles = [
    baseStyles,
    lineExtrasEditorStyles,
    dishOptionsPanelStyles,
    css`
      :host {
        --wt-line-course-field-height: var(--wt-field-height);
      }
      wt-combobox[name="course"] {
        --wt-field-height: max(var(--wt-tap-min), var(--wt-line-course-field-height));
      }
      /* The same warning box the pay screen draws round a refusal's reason. */
      .allergen-removal {
        --wt-removal-action-height: calc(var(--wt-tap-min) + var(--wt-space-2));
        margin-block: var(--wt-space-3);
        padding: var(--wt-space-3);
        border: var(--wt-field-line-width) solid var(--wt-color-warning);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
      }
      .allergen-removal p {
        margin: 0 0 var(--wt-space-2);
      }
      .allergen-removal-actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }
      .allergen-removal-actions wt-button {
        --wt-tap-min: var(--wt-removal-action-height);
        --wt-action-font-size: var(--wt-font-size-lg);
      }
      h3 {
        margin: var(--wt-space-3) 0 var(--wt-space-2);
        font-size: var(--wt-font-size-md);
      }
      ul {
        margin: 0 0 var(--wt-space-3);
        padding-inline-start: var(--wt-space-4);
      }
      [name="quantity"] {
        display: block;
        margin-block-end: var(--wt-space-3);
      }
      .min-quantity-action {
        margin-block: calc(-1 * var(--wt-space-2)) var(--wt-space-3);
      }
      /* In a host's window the groups line up with its other fields. */
      .inline-fields .choice-heading,
      .inline-fields .choice-tiles {
        padding-inline: 0;
      }
      .inline-fields .choice-group:last-of-type:not(:last-child) {
        margin-block-end: var(--wt-space-4);
      }
      /* A refusal is the reason Add is shut, so it has to be what the operator's eye lands on: the
         emphasis the basket gives .allergen-pending, in the danger colour because this one stops the
         dish being added rather than cautioning about it. */
      .refusal {
        margin: 0 0 var(--wt-space-3);
        color: var(--wt-color-danger);
        font-weight: var(--wt-font-weight-bold);
      }

      .extra-nutrition,
      .extra-allergens {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-1) var(--wt-space-2);
      }

      .extra-nutrition {
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }

      .allergen-chip {
        display: inline-block;
        padding: 0 var(--wt-space-2);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-full);
      }

      .retained-extras {
        margin: 0 0 var(--wt-space-2);
      }

      .retained-extras > div {
        display: flex;
        justify-content: space-between;
        gap: var(--wt-space-3);
        overflow-wrap: anywhere;
      }

      .retained-extras dd {
        margin: 0;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
    `,
  ];

  @property({ attribute: false }) product!: TillProduct;

  /** How many of the dish the line holds when the picker opens; the quantity field and stepper start from it. */
  @property() quantity = "1";

  /** Picks no offered list carries that the row keeps: those a Save keeps or, on a read-only row,
   * all it holds. Contains counts them. */
  @property({ attribute: false }) retainedExtras: OrderLine["notOfferedExtras"];

  /** The answers a line already carries, when the dialog was opened to EDIT one. Present also when
   * it is empty, which is how "the operator deliberately picked nothing" is told from a fresh open:
   * a fresh open seeds the offer's defaults, a reopen never does. */
  @property({ attribute: false }) initialSelections?: LineSelection;
  @property({ attribute: false }) filters: MenuFilters = EMPTY_MENU_FILTERS;
  @state() private removedDefaults: string[] = [];

  @property({ type: Boolean }) withNote = false;
  /** Opens with the note field open and focused, as Add note does. */
  @property({ type: Boolean }) focusNote = false;

  @property({ attribute: false }) initialCourse?: string;
  @property({ attribute: false }) courseSnapshot?: TillCourse;
  @property({ attribute: false }) courseChoices: readonly ComboboxOption[] = [];
  @property({ type: Boolean }) disabled = false;
  @property({ type: Boolean }) lineDetails = false;
  @property({ attribute: false }) orderSheetInsets?: OrderSheetInsets;
  /** With {@link lineDetails}, the line's quantity is neither drawn nor sent. */
  @property({ type: Boolean }) quantityReadOnly = false;
  /** With {@link lineDetails}, the lowest quantity Save accepts; below it the field shows
   * {@link minQuantityMessage} and the `min-quantity-action` slot. */
  @property() minQuantity?: string;
  @property() minQuantityMessage = "";
  @property({ type: Boolean }) readOnly = false;
  @property({ attribute: false }) nutrition: LineNutrition | null = null;
  /** A picked extra's own allergens, which Contains adds to {@link nutrition}'s. */
  @property({ attribute: false }) extraAllergens?: (
    extra: SelectedExtra,
  ) => ProductAllergens | null | undefined;
  @property({ type: Boolean }) recordedWhenSent = false;
  @property({ attribute: false }) stagedRemoval?: StagedRemoval;
  #removalStaged = false;
  /** What the fields show once open, in place of {@link initialSelections}, which stays what a
   * change is measured from: a change the server refused, put back as it was left. */
  @property({ attribute: false }) restoredSelection?: ModifierConfirmDetail;
  @property({ attribute: false }) draftParent?: object;
  /** Draws only the fields, for a host window to hold: no panel, top bar, foot, variants or course.
   * The host saves through {@link confirm}, guards leaving through {@link requestLeave} and
   * follows `wt-modifier-change`. */
  @property({ type: Boolean }) inline = false;
  /** A set menu's dish: added one at a time, under the folder's price. */
  @property({ type: Boolean }) setMenuDish = false;
  /** What an opened row adds to the bill when the box prices any of it inside a set menu; Save then
   * shows no amount, since the box, not this panel, prices the change. */
  @property({ attribute: false }) setMenuRowPrice?: CoursePrice;
  #reported?: ModifierChangeDetail;
  @state() private courseId = "";
  @state() private editedQuantity = "1";
  /** Until the first key, the keypad replaces the amount the row opened with. */
  #quantityTyped = false;
  private readonly feedback = new FormFeedback(this);

  /** How many of each offered product is taken, keyed by {@link pickKey}. */
  @state() private picks: Record<string, number> = {};

  /** The label chosen per options list, keyed by list id. */
  @state() private answers: Record<string, string> = {};

  @state() private note = "";
  @state() private noteExpanded = false;

  @state() private variantId = "";

  #seeded = false;

  @state() private active = true;
  #connection = 0;
  #scope?: DraftScope<ModifierDraft>;
  #leave?: LeaveCoordinator;
  #baseline?: ModifierDraft;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    (await this.#leave!.request({ scopes: [this], reason, proceed() {} })) === "proceeded";

  #draft(): ModifierDraft {
    return {
      quantity: this.editedQuantity,
      variantId: this.variantId,
      picks: { ...this.picks },
      answers: { ...this.answers },
      note: this.note.trim(),
      courseId: this.#hasCourse ? this.courseId : null,
    };
  }

  get #hasCourse(): boolean {
    return this.initialCourse !== undefined && !this.inline;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // An Add note action started before reconnect must not steal focus when it finishes.
    if (this.hasUpdated) this.#connection++;
    this.requestUpdate();
  }

  /** The checks one update's render and change report share. */
  #checks!: {
    stale: SelectedExtra[];
    totals: Map<string, number>;
    saveAction: ReturnType<typeof saveActionState>;
    satisfied: boolean;
  };

  override willUpdate(): void {
    this.#prepareDraft();
    if (this.initialSelections === undefined && !this.inline) {
      const hidden = this.#filteredPicks();
      if (hidden.length > 0)
        this.removedDefaults = [
          ...new Set([...this.removedDefaults, ...hidden.map((pick) => pick.name)]),
        ];
    }
    const stale = this.#stalePicks();
    const totals = this.#listTotals();
    this.#checks = {
      stale,
      totals,
      saveAction: this.#saveAction(),
      satisfied: this.#satisfied(stale, totals),
    };
  }

  #prepareDraft(): void {
    if (!this.product || !this.active) return;
    if (!this.#seeded) this.#seedSelections();
    if (!this.isConnected || this.#scope) return;
    this.#baseline ??= this.#draft();
    const { coordinator, scope } = draftScopeFor<ModifierDraft>(this, {
      id: this,
      parent: this.draftParent,
      current: () => this.#draft(),
      snapshot: (value) => ({ ...value, picks: { ...value.picks }, answers: { ...value.answers } }),
      equal: (a, b) =>
        a.quantity === b.quantity &&
        a.variantId === b.variantId &&
        a.note === b.note &&
        a.courseId === b.courseId &&
        Object.keys(a.picks).length === Object.keys(b.picks).length &&
        Object.entries(a.picks).every(([key, count]) => b.picks[key] === count) &&
        Object.keys(a.answers).length === Object.keys(b.answers).length &&
        Object.entries(a.answers).every(([key, label]) => b.answers[key] === label),
      restore: (value) => {
        this.editedQuantity = value.quantity;
        this.#quantityTyped = false;
        this.variantId = value.variantId;
        this.picks = { ...value.picks };
        this.answers = { ...value.answers };
        this.note = value.note;
        this.courseId = value.courseId ?? "";
      },
    });
    this.#leave = coordinator;
    this.#scope = scope;
    scope.commit(this.#baseline);
    if (this.stagedRemoval !== undefined && !this.#removalStaged && !this.readOnly) {
      this.#removalStaged = true;
      if (this.stagedRemoval === "note") this.note = "";
      else this.#setCount(this.stagedRemoval.listId, this.stagedRemoval.productId, 0);
      scope.changed();
    }
    if (this.restoredSelection !== undefined && !this.readOnly) {
      this.#restore(this.restoredSelection);
      scope.changed();
    }
  }

  #restore(selection: ModifierConfirmDetail): void {
    if (selection.quantity !== undefined) this.editedQuantity = selection.quantity;
    this.#quantityTyped = false;
    if (this.withNote) {
      this.note = selection.note ?? "";
      this.noteExpanded = this.note !== "";
    }
    this.picks = Object.fromEntries(
      (selection.extras ?? []).map((extra) => [
        pickKey(extra.listId, extra.productId),
        extra.quantity,
      ]),
    );
    this.answers = Object.fromEntries(
      (selection.options ?? []).map((answer) => [answer.listId, answer.labelId]),
    );
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    super.disconnectedCallback();
  }

  #seedSelections(): void {
    this.#seeded = true;
    this.editedQuantity = this.quantity;
    this.#quantityTyped = false;
    this.courseId = this.initialCourse ?? "";
    if (this.initialSelections !== undefined) {
      this.variantId = this.product.variantId ?? "";
      if (this.withNote) this.note = this.initialSelections.note ?? "";
      this.noteExpanded = this.note !== "";
      for (const extra of this.initialSelections.extras ?? [])
        this.picks[pickKey(extra.listId, extra.productId)] = extra.quantity;
      for (const answer of this.initialSelections.options ?? [])
        this.answers[answer.listId] = answer.labelId;
      return;
    }
    this.removedDefaults = offeredListsOf(this.product).flatMap((entry) =>
      entry.kind === "extras" && !this.inline
        ? entry.items
            .filter(
              (item) => item.preselected && !allowsAllergenChoice(item.addAllergens, this.filters),
            )
            .map((item) => item.name)
        : [],
    );
    this.variantId = this.#variants.find((variant) => variant.available)?.id ?? "";
    for (const entry of this.#offered) {
      if (entry.kind === "options") {
        if (entry.defaultLabelId !== null) this.answers[entry.id] = entry.defaultLabelId;
        continue;
      }
      for (const item of entry.items) {
        if (item.preselected) this.picks[pickKey(entry.id, item.productId)] = 1;
      }
    }
  }

  #filteredPicks() {
    return offeredListsOf(this.product).flatMap((entry) =>
      entry.kind === "extras"
        ? entry.items
            .filter(
              (item) =>
                this.#countOf(entry.id, item.productId) > 0 &&
                !allowsAllergenChoice(item.addAllergens, this.filters),
            )
            .map((item) => ({ listId: entry.id, productId: item.productId, name: item.name }))
        : [],
    );
  }

  /** The lists the till offers on this dish (`offeredListsOf`), in offer order. A product the till synthesised (a retrieved line
   * with no live offer) carries none, and then the dialog has only its variants to ask about. */
  get #offered() {
    const entries = offeredListsOf(this.product);
    return this.initialSelections !== undefined || this.inline
      ? entries
      : entries.map((entry) =>
          entry.kind === "extras"
            ? {
                ...entry,
                items: entry.items.filter((item) =>
                  allowsAllergenChoice(item.addAllergens, this.filters),
                ),
              }
            : entry,
        );
  }

  get #variants() {
    if (this.inline) return [];
    const variants = this.product.variants ?? [];
    return this.initialSelections !== undefined
      ? variants
      : variants.filter((variant) => allowsAllergenChoice(variant.allergens, this.filters));
  }

  get #chosenVariant() {
    return this.#variants.find((variant) => variant.id === this.variantId && variant.available);
  }

  /** The product as chosen: the dish itself, or the chosen variant of it. */
  get #selectedProduct(): TillProduct {
    const variant = this.#chosenVariant;
    return variant === undefined ? this.product : productAsVariant(this.product, variant);
  }

  #courseName(id: string | null | undefined): string {
    return (
      this.courseChoices.find((choice) => choice.value === id)?.label ??
      (this.courseSnapshot?.id === id ? this.courseSnapshot?.name : undefined) ??
      t("equipment.none")
    );
  }

  #courseOptions(): ComboboxOption[] {
    const valueLabel = this.#courseName(this.#selectedProduct.courseId);
    return [
      {
        value: "",
        label: fill(t("inherit.value"), { value: valueLabel }),
        valueLabel,
        inherited: true,
      },
      ...this.courseChoices,
    ];
  }

  #countOf(listId: string, productId: string): number {
    return this.picks[pickKey(listId, productId)] ?? 0;
  }

  #listTotal(list: OfferedExtrasList): number {
    return list.items.reduce((sum, item) => sum + this.#countOf(list.id, item.productId), 0);
  }

  /**
   * Seeded picks the dish no longer offers — the list was withdrawn, or it dropped the product. They
   * are not silently discarded: the dialog says so and Add stays shut, because dropping one would
   * un-order something the kitchen may already have been told about.
   */
  #stalePicks(): SelectedExtra[] {
    return (this.initialSelections?.extras ?? []).filter(
      (extra) =>
        !this.#offered.some(
          (entry) =>
            entry.kind === "extras" &&
            entry.id === extra.listId &&
            entry.items.some((item) => item.productId === extra.productId),
        ),
    );
  }

  #listTotals(): Map<string, number> {
    const totals = new Map<string, number>();
    for (const entry of this.#offered) {
      if (entry.kind === "extras") totals.set(entry.id, this.#listTotal(entry));
    }
    return totals;
  }

  /**
   * Whether Add may be enabled. Takes the stale picks and the per-list counts rather than deriving
   * them, so one render computes each once and shares it with the groups it draws.
   */
  #satisfied(stale: readonly SelectedExtra[], totals: ReadonlyMap<string, number>): boolean {
    if (
      !this.inline &&
      (this.product.variants?.length ?? 0) > 0 &&
      this.#chosenVariant === undefined
    )
      return false;
    if (stale.length > 0 || this.removedDefaults.length > 0) return false;
    return this.#offered.every((entry) => {
      if (entry.kind === "options")
        return entry.labels.some((label) => label.id === this.answers[entry.id]);
      const total = totals.get(entry.id) ?? 0;
      return (
        total >= entry.minPicks &&
        (entry.maxPicks === null || total <= entry.maxPicks) &&
        entry.items.every(
          (item) =>
            item.maxQuantity === null ||
            this.#countOf(entry.id, item.productId) <= item.maxQuantity,
        )
      );
    });
  }

  #nutritionWithExtras(stale: readonly SelectedExtra[]): {
    nutrition: LineNutrition | null;
    unreviewedExtras: string[];
  } {
    const { nutrition, extraAllergens } = this;
    if (nutrition?.allergens == null || extraAllergens === undefined)
      return { nutrition, unreviewedExtras: [] };
    const picked = [
      ...(this.readOnly
        ? (this.initialSelections?.extras ?? [])
        : [
            ...this.#selectedExtras(),
            ...stale.filter((extra) => this.#countOf(extra.listId, extra.productId) > 0),
          ]),
      ...(this.retainedExtras ?? []).flatMap(({ listId, productId, ...rest }) =>
        listId === null || productId === null ? [] : [{ ...rest, listId, productId }],
      ),
    ];
    const own = picked.map((extra) => ({ ...extra, allergens: extraAllergens(extra) }));
    const unreviewed = new Map<string, string>();
    for (const { productId, name, allergens } of own)
      if (allergens == null && !unreviewed.has(productId)) unreviewed.set(productId, name);
    return {
      nutrition: {
        ...nutrition,
        allergens: allergensWithExtras(
          nutrition.allergens,
          own.map(({ allergens }) => ({ allergens: allergens ?? null })),
        ),
      },
      unreviewedExtras: [...unreviewed.values()],
    };
  }

  #selectedExtras(): SelectedExtra[] {
    return this.#offered.flatMap((entry) =>
      entry.kind === "extras"
        ? entry.items.flatMap((item): SelectedExtra[] => {
            const quantity = this.#countOf(entry.id, item.productId);
            return quantity < 1
              ? []
              : [
                  {
                    listId: entry.id,
                    productId: item.productId,
                    name: item.name,
                    price: item.price,
                    quantity,
                  },
                ];
          })
        : [],
    );
  }

  #selectedOptions(): OptionSelection[] {
    return this.#answeredLists().map(({ list, labelId }) => ({ listId: list.id, labelId }));
  }

  /** Built here so the basket renders a line the operator has just answered through the same reader
   * as a line read back from a held order. */
  #selectedSnapshots(): OptionSnapshot[] {
    return this.#answeredLists().map(({ list, labelId }) =>
      optionSnapshotOf(
        list,
        list.labels.find((candidate) => candidate.id === labelId)!,
      ),
    );
  }

  /** Each offered options list that holds an answer naming one of its own labels, in offer order. */
  #answeredLists(): { list: OfferedOptionsList; labelId: string }[] {
    return this.#offered.flatMap((entry) => {
      if (entry.kind !== "options") return [];
      const labelId = this.answers[entry.id];
      return entry.labels.some((label) => label.id === labelId)
        ? [{ list: entry, labelId: labelId! }]
        : [];
    });
  }

  #previewLine(): OrderLine {
    return {
      product: this.#selectedProduct,
      quantity: this.lineDetails || this.#stepsPortions ? this.editedQuantity : this.quantity,
      extras: this.#selectedExtras(),
      notOfferedExtras: this.retainedExtras,
    };
  }

  #renderRetainedExtras() {
    const invalidQuantity = this.lineDetails && this.#quantityInvalid();
    const previewLine = this.#previewLine();
    const locale = currentLocale();
    return this.retainedExtras?.length
      ? html`<dl class="retained-extras">
          ${this.retainedExtras.map(
            (extra) =>
              html`<div>
                <dt>${extra.name}</dt>
                <dd>
                  ${invalidQuantity ? "—" : formatMoney(extraGross(previewLine, extra), locale)}
                </dd>
              </div>`,
          )}
        </dl>`
      : nothing;
  }

  #setCount(listId: string, productId: string, quantity: number): void {
    if (!this.isConnected || !this.active) return;
    const next = { ...this.picks };
    if (quantity >= 1) {
      next[pickKey(listId, productId)] = quantity;
    } else {
      delete next[pickKey(listId, productId)];
    }
    this.picks = next;
    this.#scope?.changed();
  }

  /**
   * Step one item's count, held inside BOTH bounds: the item's own `maxQuantity` and what is left of
   * the list's `maxPicks`. Clamping here and not only in {@link #satisfied} matters because a
   * click on a disabled `wt-button` still reaches this handler — the host takes the click, the
   * disabled inner `<button>` never sees it — so without the clamp a forced tap would show a count
   * the list does not allow.
   */
  #step(list: OfferedExtrasList, item: OfferedExtraItem, delta: number): void {
    const current = this.#countOf(list.id, item.productId);
    const listRoom =
      list.maxPicks === null ? null : current + list.maxPicks - this.#listTotal(list);
    const room =
      item.maxQuantity === null
        ? listRoom
        : listRoom === null
          ? item.maxQuantity
          : Math.min(item.maxQuantity, listRoom);
    this.#setCount(
      list.id,
      item.productId,
      Math.max(0, room === null ? current + delta : Math.min(room, current + delta)),
    );
  }

  #confirm(e?: Event): void {
    e?.stopPropagation();
    if (!this.isConnected || !this.active || this.disabled || this.readOnly) return;
    if (this.#saveAction().unchanged) return;
    this.feedback.press();
    if (this.lineDetails && this.#quantityInvalid()) {
      void this.feedback.focus(this.shadowRoot!);
      return;
    }
    if (!this.#satisfied(this.#stalePicks(), this.#listTotals())) return;
    const submitted = this.#draft();
    const detail = this.#detail();
    // Consumers can leave during the event; a refused apply must restore this draft's baseline.
    const baseline = this.#baseline;
    this.#baseline = submitted;
    this.#scope?.commit(submitted);
    const accepted = this.dispatchEvent(
      new CustomEvent<ModifierConfirmDetail>("wt-modifier-confirm", {
        detail,
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
    if (!accepted) {
      this.#baseline = baseline;
      if (baseline !== undefined) this.#scope?.commit(baseline);
    }
  }

  #detail(): ModifierConfirmDetail {
    const extras = this.#selectedExtras();
    const options = this.#selectedOptions();
    const detail: ModifierConfirmDetail = {
      product: this.#selectedProduct,
      ...(this.#editsQuantity ? { quantity: this.editedQuantity } : {}),
      ...(this.#hasCourse ? { courseId: this.courseId } : {}),
      ...(extras.length === 0 ? {} : { extras }),
      ...(options.length === 0 ? {} : { options, optionSnapshots: this.#selectedSnapshots() }),
    };
    const note = this.note.trim();
    if (note !== "") {
      detail.note = note;
    }
    return detail;
  }

  /** Saves as the panel's Save does: the same checks, the same cancelable `wt-modifier-confirm`. */
  confirm(): void {
    this.#confirm();
  }

  /** Asks the leave question when the draft changed; true when the host may close. Answers true
   * without asking while it has no leave coordinator: before its first connected update with a
   * product, and once disconnected. */
  async requestLeave(reason: LeaveReason): Promise<boolean> {
    return this.#leave ? this.#beforeClose(reason) : true;
  }

  override updated(): void {
    if (!this.inline || !this.product || !this.#scope) return;
    const { saveAction, satisfied } = this.#checks;
    const quantityRefused = this.#quantityShown() && this.lineDetails && this.#quantityInvalid();
    const extras = this.#selectedExtras();
    const report: ModifierChangeDetail = {
      changed: !saveAction.unchanged,
      savable:
        !this.disabled && !this.readOnly && !saveAction.unchanged && !quantityRefused && satisfied,
      fixFields: !this.readOnly && quantityRefused,
      ...(this.#editsQuantity ? { quantity: this.editedQuantity } : {}),
      ...(extras.length === 0 ? {} : { extras }),
    };
    const last = this.#reported;
    if (
      last !== undefined &&
      last.changed === report.changed &&
      last.savable === report.savable &&
      last.fixFields === report.fixFields &&
      last.quantity === report.quantity &&
      sameExtraSelections(last.extras ?? [], report.extras ?? [])
    )
      return;
    this.#reported = report;
    this.dispatchEvent(
      new CustomEvent<ModifierChangeDetail>("wt-modifier-change", {
        detail: report,
        bubbles: true,
        composed: true,
      }),
    );
  }

  /** An explicit Cancel drops changes without asking; a close asks first, as leaving does. */
  #cancel(event: Event, reason: LeaveReason = this.lineDetails ? "navigation" : "cancel"): void {
    event.stopPropagation();
    if (!this.isConnected || !this.active) return;
    if (this.#leave) {
      void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose(reason);
      return;
    }
    this.#reportCancel();
  }

  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.isConnected || !this.active) return;
    this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#reportCancel();
  }

  /** Adding a dish has no earlier choice to compare with, so Add never waits for a change; only an edit does. */
  #saveAction() {
    return saveActionState(this.#scope, { savableAtOpen: this.initialSelections === undefined });
  }

  #reportCancel(): void {
    this.dispatchEvent(
      new CustomEvent("wt-modifier-cancel", { detail: {}, bubbles: true, composed: true }),
    );
  }

  override firstUpdated(): void {
    if (this.focusNote && this.withNote && this.lineDetails) void this.#openNote();
  }

  async #openNote(): Promise<void> {
    if (!this.isConnected || !this.active || this.disabled || this.readOnly) return;
    const connection = this.#connection;
    this.noteExpanded = true;
    await this.updateComplete;
    const field = this.shadowRoot!.querySelector<
      HTMLElement & { updateComplete: Promise<boolean> }
    >('[data-test="line-note"]');
    await field?.updateComplete;
    if (
      connection === this.#connection &&
      this.isConnected &&
      this.active &&
      !this.disabled &&
      !this.readOnly
    )
      field?.focus();
  }

  get #adding(): boolean {
    return this.initialSelections === undefined && !this.inline && !this.lineDetails;
  }

  #renderPanel() {
    const { stale, totals, saveAction, satisfied } = this.#checks;
    const variants = this.#variants;
    const adding = this.#adding;
    const amount = !adding && this.#quantityInvalid() ? null : lineGross(this.#previewLine());
    const quantityRefused = this.#quantityShown() && !adding && this.#quantityInvalid();
    const addDisabled =
      this.disabled || !satisfied || (!adding && (saveAction.unchanged || quantityRefused));
    const [plain, withAmount] = adding
      ? (["action.add", "modifier.add_amount"] as const)
      : (["modifier.save", "modifier.save_amount"] as const);
    const price = adding ? productTilePrice(this.product) : rowUnitPrice(this.#selectedProduct);
    return renderDishOptionsPanel({
      open: this.active,
      orderSheetInsets: this.orderSheetInsets,
      heading: adding ? productName(this.product) : lineProductName(this.#selectedProduct),
      subtitle: this.setMenuDish
        ? setMenuDishSubtitle(this.product)
        : this.setMenuRowPrice !== undefined
          ? Number(this.setMenuRowPrice.amount) === 0
            ? ""
            : coursePriceText(this.setMenuRowPrice)
          : soldByTheUnit(this.product)
            ? price
            : `${quantityLabel({ ...this.#previewLine(), quantity: this.quantity })} · ${price}`,
      beforeClose: this.#leave ? this.#beforeClose : undefined,
      onBack: (event) => this.#cancel(event, "navigation"),
      onClosed: (event) => this.#closed(event),
      inert: !adding && this.disabled,
      choices: this.readOnly
        ? renderRecordedGroups(this.product, this.quantity, this.initialSelections)
        : html`${
            (this.product.variants?.length ?? 0) > 0 && variants.length === 0
              ? html`<p class="refusal" role="alert">${t("modifier.no_compatible_size")}</p>`
              : nothing
          }
          ${
            variants.length === 0
              ? nothing
              : renderVariantChoices({
                  variants,
                  selectedId: this.variantId,
                  onPick: (variantId) => {
                    if (!this.isConnected || !this.active) return;
                    if (!variants.some((variant) => variant.id === variantId && variant.available))
                      return;
                    this.variantId = variantId;
                    this.#scope?.changed();
                  },
                })
          }
          ${this.#renderAllergenRemoval()} ${this.#renderGroups(totals)}`,
      note: this.readOnly || (!adding && !this.withNote) ? undefined : this.note,
      onNoteChange: (note) => {
        if (!this.isConnected || !this.active) return;
        const saved = this.initialSelections?.note ?? "";
        this.note = note.trim() === noteOnOneLine(saved) ? saved : note;
        this.#scope?.changed();
      },
      afterNote:
        adding || this.readOnly
          ? undefined
          : html`${this.#editsQuantity && !this.#stepsPortions ? this.#renderQuantityField() : nothing}
              ${this.#renderCourse()}<slot name="line-details"></slot>${this.#renderStale(stale)}
              ${this.#renderRetainedExtras()}`,
      facts: adding
        ? undefined
        : (() => {
            const { nutrition, unreviewedExtras } = this.#nutritionWithExtras(stale);
            return renderPanelNutrition(nutrition, this.recordedWhenSent, {
              recorded: this.readOnly,
              unreviewedExtras,
            });
          })(),
      beforeAdd: this.#stepsPortions
        ? renderPortionStepper({
            value: Number(this.editedQuantity),
            label: productName(this.product),
            ...(adding ? {} : { max: Math.max(PORTIONS_AT_ONCE, Number(this.quantity)) }),
            disabled: this.disabled,
            onChange: (value) => {
              if (!this.isConnected || !this.active || this.disabled) return;
              this.editedQuantity = String(value);
              this.#scope?.changed();
            },
          })
        : nothing,
      addLabel: this.readOnly
        ? undefined
        : amount === null ||
            this.setMenuRowPrice !== undefined ||
            compareDecimal(amount, decimal("0")) === 0
          ? t(plain)
          : fill(t(withAmount), { amount: formatMoney(amount, currentLocale()) }),
      addDisabled,
      addVariant: !adding ? saveAction.variant : addDisabled ? "secondary" : "primary",
      footError: quantityRefused ? t("form.fix_fields") : "",
      onAdd: (event) => this.#confirm(event),
    });
  }

  #renderQuantityField() {
    const error =
      !this.#quantityShown() || !this.#quantityInvalid()
        ? ""
        : this.#quantityBelowMinimum()
          ? this.minQuantityMessage
          : t("line.quantity_invalid");
    const change = (event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      if (!this.isConnected || !this.active || this.disabled || this.readOnly) return;
      this.editedQuantity = event.detail.value;
      this.#quantityTyped = true;
      this.#scope?.changed();
    };
    if (!soldByTheUnit(this.product)) {
      const entry = amountEntry({
        name: "quantity",
        label: this.inline ? lineProductName(this.product) : t("line.amount"),
        unit: unitName(this.product),
        value: this.editedQuantity,
        padValue: this.#quantityTyped ? this.editedQuantity : "",
        required: true,
        compact: true,
        error,
        change,
        enter: () => pressIfEnabled(this.shadowRoot!.querySelector(".confirm")),
      });
      return html`${entry.field}${entry.pad}${this.#minQuantityAction()}`;
    }
    return html`<wt-input
        name="quantity"
        label=${t("table.split_quantity")}
        required
        decimal-locale=${currentLocale()}
        .value=${this.editedQuantity}
        .error=${error}
        @wt-change=${change}
      ></wt-input
      >${this.#minQuantityAction()}`;
  }

  #minQuantityAction() {
    return this.feedback.attempted && this.#quantityBelowMinimum()
      ? html`<div class="min-quantity-action"><slot name="min-quantity-action"></slot></div>`
      : nothing;
  }

  /** A weighed amount's own error shows once one is typed; any other only after Save. */
  #quantityShown(): boolean {
    if (this.feedback.attempted) return true;
    const typed = this.editedQuantity.trim();
    return !soldByTheUnit(this.product) && typed !== "" && typed !== "0";
  }

  #renderCourse() {
    return !this.#hasCourse
      ? nothing
      : html`<wt-combobox
          ?preserve-order=${true /* Preserve configured course position. */}
          name="course"
          label=${t("table.course_label")}
          placeholder=${this.#courseName(this.courseId)}
          inherited-suffix=${t("inherit.suffix")}
          search="auto"
          searchPlaceholder=${t("form.combobox_search")}
          noResultsLabel=${t("form.combobox_no_results")}
          .options=${this.#courseOptions()}
          .value=${this.courseId}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            if (
              !this.isConnected ||
              !this.active ||
              this.disabled ||
              (event.detail.value !== "" &&
                !this.courseChoices.some((choice) => choice.value === event.detail.value))
            )
              return;
            this.courseId = event.detail.value;
            this.#scope?.changed();
          }}
        ></wt-combobox>`;
  }

  #renderStale(stale: readonly SelectedExtra[]) {
    return stale.map(
      (extra) =>
        html`<p class="refusal" role="alert">${extra.name}: ${t("modifier.selection_changed")}</p>`,
    );
  }

  /** A list allowing one extra moves its pick, and a required one keeps it, as a radio does; a
   * larger one toggles, held inside its maximum. */
  #toggle(list: OfferedExtrasList, productId: string, picked: boolean): void {
    const item = list.items.find((candidate) => candidate.productId === productId);
    if (item === undefined) return;
    if (!picked) {
      if (list.maxPicks === 1 && list.minPicks >= 1) return;
      this.#setCount(list.id, productId, 0);
      return;
    }
    if (list.maxPicks === 1)
      for (const other of list.items)
        if (other.productId !== productId) this.#setCount(list.id, other.productId, 0);
    this.#step(list, item, 1);
  }

  #renderGroups(totals: ReadonlyMap<string, number>) {
    return this.#offered.map((entry) =>
      entry.kind === "options"
        ? renderOptionChoices({
            list: entry,
            selectedId: this.answers[entry.id],
            onPick: (labelId) => {
              if (!this.isConnected || !this.active) return;
              this.answers = { ...this.answers, [entry.id]: labelId };
              this.#scope?.changed();
            },
          })
        : renderExtraChoices({
            list: entry,
            countOf: (productId) => this.#countOf(entry.id, productId),
            atListMax: entry.maxPicks !== null && (totals.get(entry.id) ?? 0) >= entry.maxPicks,
            onToggle: (productId, picked) => this.#toggle(entry, productId, picked),
            onCount: (productId, count) => {
              const item = entry.items.find((candidate) => candidate.productId === productId);
              if (item) this.#step(entry, item, count - this.#countOf(entry.id, productId));
            },
          }),
    );
  }

  override render() {
    if (!this.inline) return this.#renderPanel();
    const { stale, totals } = this.#checks;
    return html`<div class="inline-fields" ?inert=${this.disabled}>
      ${this.#editsQuantity ? this.#renderQuantityField() : nothing} ${this.#renderGroups(totals)}
      ${this.#renderStale(stale)}
      ${
        this.initialSelections !== undefined && !this.withNote
          ? nothing
          : this.lineDetails && this.note === "" && !this.noteExpanded
            ? html`<wt-button
                class="add-note"
                variant="secondary"
                @click=${(event: Event) => {
                  event.stopPropagation();
                  void this.#openNote();
                }}
                >${t("line.note.add")}</wt-button
              >`
            : renderLineExtrasEditor({
                note: this.note,
                onNoteChange: (note) => {
                  if (!this.isConnected || !this.active) return;
                  this.note = note;
                  this.#scope?.changed();
                },
              })
      }
    </div>`;
  }

  /** The allergen filter took pre-picked extras out: Add stays shut until this is answered, so the
   * diet filter is never silently overridden. */
  #renderAllergenRemoval() {
    if (this.removedDefaults.length === 0) return nothing;
    return html`<div
      class="allergen-removal"
      role="group"
      aria-label=${t("modifier.remove_extras_question")}
    >
      <p>${t("modifier.remove_extras_question")}</p>
      <ul>
        ${this.removedDefaults.map((name) => html`<li>${name}</li>`)}
      </ul>
      <div class="allergen-removal-actions">
        <wt-button
          class="remove-extras"
          variant="primary"
          @click=${(event: Event) => {
            event.stopPropagation();
            for (const pick of this.#filteredPicks())
              this.#setCount(pick.listId, pick.productId, 0);
            this.removedDefaults = [];
          }}
          >${t("modifier.remove_extras_continue")}</wt-button
        >
        <wt-button
          class="cancel-removal"
          variant="secondary"
          @click=${(event: Event) => this.#cancel(event)}
          >${fill(t("modifier.remove_extras_dont_add"), { dish: productName(this.product) })}</wt-button
        >
      </div>
    </div>`;
  }

  get #editsQuantity(): boolean {
    return (
      this.#stepsPortions ||
      (this.lineDetails && this.initialSelections !== undefined && !this.quantityReadOnly)
    );
  }

  /** A weighed dish was weighed before it opened; a set menu's dish is added one at a time; a
   * row whose count is not whole keeps the field that can show it. */
  get #stepsPortions(): boolean {
    if (this.inline || this.setMenuDish || !soldByTheUnit(this.product)) return false;
    return (
      this.#adding ||
      (this.initialSelections !== undefined &&
        !this.readOnly &&
        !this.quantityReadOnly &&
        Number.isInteger(Number(this.quantity)))
    );
  }

  #quantityInvalid(): boolean {
    return this.#quantityImprecise() || this.#quantityBelowMinimum();
  }

  #quantityImprecise(): boolean {
    if (this.quantityReadOnly) return false;
    const { precision } = productUnit(this.product);
    if (precision === 0 && !soldByTheUnit(this.product) && !/^\d+$/.test(this.editedQuantity))
      return true;
    try {
      assertQuantityPrecision(this.editedQuantity, precision, { positive: true });
    } catch {
      return true;
    }
    return false;
  }

  /** Only a quantity the dish's unit can take is measured against the minimum, so a fraction is
   * refused for its precision first. */
  #quantityBelowMinimum(): boolean {
    if (this.minQuantity === undefined || !this.#editsQuantity || this.#quantityImprecise())
      return false;
    try {
      return compareDecimal(decimal(this.editedQuantity), decimal(this.minQuantity)) < 0;
    } catch {
      return false;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-modifier-picker": TillModifierPicker;
  }
}
