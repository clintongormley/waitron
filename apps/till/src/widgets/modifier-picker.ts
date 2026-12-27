import { ContentLanguageController } from "@waitron/ui";
import { modifierPickerStyles } from "./modifier-picker-styles.js";
import { LitElement, html, nothing } from "lit";
import {
  renderAllergenRemoval,
  renderPickerQuantity,
  renderRetainedExtras,
  renderStaleExtras,
} from "./modifier-picker-fields.js";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, draftScopeFor, FormFeedback, saveActionState } from "@waitron/ui";
import "@waitron/ui/src/components/wt-input.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { draftDishText, trimQuantity } from "./dish-format.js";
import { typedAmountEntryStyles } from "./till-amount-entry.js";
import type { DraftScope, LeaveCoordinator, LeaveReason, WtDialog } from "@waitron/ui";
import type { ProductAllergens } from "@waitron/shared";
import {
  compareDecimal,
  decimal,
  editedFromTyped,
  formatMoney,
  PORTIONS_AT_ONCE,
} from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";
import { lineGross, offeredListsOf, productAsVariant } from "../state/order-line.js";
import {
  amountCarriesOver,
  amountRefusal,
  takesAmount,
  typedAmount,
  type HeldAmount,
} from "../state/typed-amount.js";
import { sameExtraSelections } from "../state/held-extras.js";
import { allergensWithExtras } from "../state/party-allergy.js";
import {
  addSheetPrice,
  lineProductName,
  productName,
  productUnit,
  rowUnitPrice,
  soldByTheUnit,
} from "./product-name.js";
import type { OrderSheetInsets } from "../screens/table-action-panel-placement.js";
import { renderPanelNutrition, renderRecordedGroups } from "./dish-options-recorded.js";
import {
  allowsAllergenChoice,
  canMeetMinimum,
  EMPTY_MENU_FILTERS,
  type MenuFilters,
} from "../menu-filter.js";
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
  type DishOptionsPanelProps,
  noteOnOneLine,
  renderDishOptionsPanel,
  renderPortionStepper,
  setMenuDishSubtitle,
} from "./dish-options-panel.js";
import type { LineSelection, OrderLine, SelectedExtra } from "../state/working-order.js";
import type { OfferedExtraItem, OfferedExtrasList } from "../api/client.js";
import type { TillProduct } from "../api/menu-api.js";
import {
  countOf,
  filteredPicks,
  listTotal,
  listTotals,
  offered,
  pickKey,
  selectedExtras,
  selectedOptions,
  selectedSnapshots,
  stalePicks,
  type ModifierPickerSelections,
} from "./modifier-picker-selections.js";

interface ModifierDraft {
  quantity: string;
  variantId: string;
  picks: Record<string, number>;
  answers: Record<string, string>;
  note: string;
}

export type StagedRemoval = "note" | { listId: string; productId: string };

export interface ModifierConfirmDetail extends LineSelection {
  quantity?: string;
  product: TillProduct;
}

/** What an inline picker tells its host after any update that moves one of these. `quantity` and
 * `extras` are what a confirm would send now; the rest of the selection arrives with the confirm. */
export interface ModifierChangeDetail extends Pick<ModifierConfirmDetail, "quantity" | "extras"> {
  /** The draft differs from what it opened with, or from what it last confirmed; always true for a
   * picker opened with no `initialSelections`, as a new dish may be added unchanged. */
  changed: boolean;
  /** Whether to enable the action, including the first press that reveals missing choices. */
  savable: boolean;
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
    typedAmountEntryStyles,
    baseStyles,
    lineExtrasEditorStyles,
    dishOptionsPanelStyles,
    modifierPickerStyles,
  ];

  @property({ attribute: false }) product!: TillProduct;

  /** How many of the dish the line holds when the picker opens. */
  @property() quantity = "1";

  /** Picks no offered list carries that the row keeps: those a Save keeps or, on a read-only row,
   * all it holds. Contains counts them. */
  @property({ attribute: false }) retainedExtras: OrderLine["notOfferedExtras"];

  /** The answers a line already carries, when the dialog was opened to EDIT one. Present also when
   * it is empty, which is how "the operator deliberately picked nothing" is told from a fresh open:
   * a fresh open seeds the offer's defaults, a reopen never does. */
  @property({ attribute: false }) initialSelections?: LineSelection;
  @property({ attribute: false }) recordedExtraLabel?: (extra: SelectedExtra) => string | undefined;
  @property({ attribute: false }) filters: MenuFilters = EMPTY_MENU_FILTERS;
  @state() private removedDefaults: string[] = [];

  @property({ type: Boolean }) withNote = false;
  /** Opens with the note field open and focused, as Add note does. */
  @property({ type: Boolean }) focusNote = false;

  @property({ type: Boolean }) disabled = false;
  @property({ type: Boolean }) lineDetails = false;
  @property({ attribute: false }) removeDraft?: DishOptionsPanelProps["remove"];
  @property({ attribute: false }) orderSheetInsets?: OrderSheetInsets;
  /** With {@link lineDetails}, the line's quantity is neither drawn nor sent, so no size it does
   * not carry over to ({@link amountCarriesOver}) is offered but the line's own. */
  @property({ type: Boolean }) soldOut = false;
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
  @state() private ownAmount: HeldAmount = { quantity: "1" };
  /** The amount entered for a size in another unit than {@link product}'s, and what it was for. */
  @state() private otherAmount?: HeldAmount & { sold: TillProduct };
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

  get #selections(): ModifierPickerSelections {
    const { initialSelections, inline, filters, picks, answers } = this;
    const product = this.#changedSize?.sizeOffer ?? this.product;
    return { product, initialSelections, inline, filters, picks, answers };
  }

  #draft(): ModifierDraft {
    return {
      quantity: this.#amount.quantity,
      variantId: this.variantId,
      picks: { ...this.picks },
      answers: { ...this.answers },
      note: this.note.trim(),
    };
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
    choicesReady: boolean;
  };

  override willUpdate(): void {
    this.#prepareDraft();
    if (this.initialSelections === undefined && !this.inline) {
      const hidden = filteredPicks(this.#selections);
      if (hidden.length > 0)
        this.removedDefaults = [
          ...new Set([...this.removedDefaults, ...hidden.map((pick) => pick.name)]),
        ];
    }
    const stale = stalePicks(this.#selections);
    const totals = listTotals(this.#selections);
    this.#checks = {
      stale,
      totals,
      saveAction: this.#saveAction(),
      choicesReady: this.#satisfied(stale, totals, !this.feedback.attempted),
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
        Object.keys(a.picks).length === Object.keys(b.picks).length &&
        Object.entries(a.picks).every(([key, count]) => b.picks[key] === count) &&
        Object.keys(a.answers).length === Object.keys(b.answers).length &&
        Object.entries(a.answers).every(([key, label]) => b.answers[key] === label),
      restore: (value) => {
        this.variantId = value.variantId;
        this.#holdAmount({ quantity: value.quantity });
        this.picks = { ...value.picks };
        this.answers = { ...value.answers };
        this.note = value.note;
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
    if (selection.quantity !== undefined) this.ownAmount = { quantity: selection.quantity };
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
    const trims = this.removeDraft && !soldByTheUnit(this.product);
    this.ownAmount = { quantity: trims ? trimQuantity(this.quantity) : this.quantity };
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
    this.variantId = this.#variants.find((variant) => variant.available)?.id ?? "";
    this.#seedLists([]);
  }

  #seedLists(previous: string[]): void {
    this.removedDefaults = offeredListsOf(this.#selections.product).flatMap((entry) =>
      entry.kind === "extras" && !this.inline
        ? entry.items
            .filter(
              (item) => item.preselected && !allowsAllergenChoice(item.addAllergens, this.filters),
            )
            .map((item) => item.name)
        : [],
    );
    for (const entry of offered(this.#selections)) {
      if (previous.includes(entry.id)) continue;
      if (entry.kind === "options") {
        if (entry.defaultLabelId !== null) this.answers[entry.id] = entry.defaultLabelId;
        continue;
      }
      for (const item of entry.items) {
        if (item.preselected) this.picks[pickKey(entry.id, item.productId)] = 1;
      }
    }
  }

  get #variants() {
    if (this.inline) return [];
    const variants = (this.product.variants ?? []).filter(
      (variant) =>
        !this.quantityReadOnly ||
        variant.id === this.product.variantId ||
        amountCarriesOver(variant, this.product),
    );
    return this.initialSelections !== undefined
      ? variants
      : variants.filter((variant) => allowsAllergenChoice(variant.allergens, this.filters));
  }

  get #chosenVariant() {
    return this.#variants.find((variant) => variant.id === this.variantId && variant.available);
  }

  /** A line left on its own size is saved as its own product, whatever now sells that size. */
  get #changedSize() {
    const variant = this.#chosenVariant;
    return variant?.id === this.product.variantId ? undefined : variant;
  }

  /** The product as chosen: the dish itself, or the chosen variant of it. */
  get #selectedProduct(): TillProduct {
    const variant = this.#changedSize;
    return variant === undefined ? this.product : productAsVariant(this.product, variant);
  }

  /** The opened dish's amount does not carry over to the chosen size ({@link amountCarriesOver}).
   * A set menu's dish is always one. */
  get #otherUnit(): boolean {
    return !this.setMenuDish && !amountCarriesOver(this.#selectedProduct, this.product);
  }

  get #amount(): HeldAmount {
    if (!this.#otherUnit) return this.ownAmount;
    const selected = this.#selectedProduct;
    if (this.otherAmount && amountCarriesOver(this.otherAmount.sold, selected))
      return this.otherAmount;
    return { quantity: soldByTheUnit(selected) ? "1" : "" };
  }

  #holdAmount(amount: HeldAmount): void {
    if (this.#otherUnit) this.otherAmount = { ...amount, sold: this.#selectedProduct };
    else this.ownAmount = amount;
  }

  #satisfied(
    stale: readonly SelectedExtra[],
    totals: ReadonlyMap<string, number>,
    allowMissing = false,
  ): boolean {
    if (
      !this.inline &&
      (this.product.variants?.length ?? 0) > 0 &&
      this.#chosenVariant === undefined
    )
      return false;
    if (stale.length > 0 || this.removedDefaults.length > 0) return false;
    return offered(this.#selections).every((entry) => {
      if (entry.kind === "options")
        return (
          (allowMissing && entry.labels.length > 0) ||
          entry.labels.some((label) => label.id === this.answers[entry.id])
        );
      const total = totals.get(entry.id) ?? 0;
      return (
        (total >= entry.minPicks || (allowMissing && canMeetMinimum(entry))) &&
        (entry.maxPicks === null || total <= entry.maxPicks) &&
        entry.items.every(
          (item) =>
            item.maxQuantity === null ||
            countOf(this.#selections, entry.id, item.productId) <= item.maxQuantity,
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
            ...selectedExtras(this.#selections),
            ...stale.filter(
              (extra) => countOf(this.#selections, extra.listId, extra.productId) > 0,
            ),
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

  #previewLine(): OrderLine {
    return {
      product: this.#selectedProduct,
      quantity: this.#amount.quantity,
      extras: selectedExtras(this.#selections),
      notOfferedExtras: this.retainedExtras,
    };
  }

  #renderRetainedExtras() {
    return renderRetainedExtras(this.retainedExtras, this.#previewLine(), this.#quantityInvalid());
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
    const current = countOf(this.#selections, list.id, item.productId);
    const listRoom =
      list.maxPicks === null ? null : current + list.maxPicks - listTotal(this.#selections, list);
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
    const { unchanged } = this.#saveAction();
    if (unchanged && this.removeDraft === undefined) return;
    this.feedback.press();
    if (
      this.#quantityInvalid() ||
      !this.#satisfied(stalePicks(this.#selections), listTotals(this.#selections))
    ) {
      void this.feedback.focus(this.shadowRoot!);
      return;
    }
    if (unchanged) {
      this.#reportCancel();
      return;
    }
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
    const extras = selectedExtras(this.#selections);
    const options = selectedOptions(this.#selections);
    const detail: ModifierConfirmDetail = {
      product: this.#selectedProduct,
      ...(this.#editsQuantity ? { quantity: this.#amount.quantity } : {}),
      ...(extras.length === 0 ? {} : { extras }),
      ...(options.length === 0
        ? {}
        : { options, optionSnapshots: selectedSnapshots(this.#selections) }),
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
    const { saveAction, choicesReady } = this.#checks;
    const quantityRefused = this.feedback.attempted && this.#quantityInvalid();
    const extras = selectedExtras(this.#selections);
    const report: ModifierChangeDetail = {
      changed: !saveAction.unchanged,
      savable:
        !this.disabled &&
        !this.readOnly &&
        !saveAction.unchanged &&
        !quantityRefused &&
        choicesReady,
      ...(this.#editsQuantity ? { quantity: this.#amount.quantity } : {}),
      ...(extras.length === 0 ? {} : { extras }),
    };
    const last = this.#reported;
    if (
      last !== undefined &&
      last.changed === report.changed &&
      last.savable === report.savable &&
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
    const { stale, totals, saveAction, choicesReady } = this.#checks;
    const variants = this.#variants;
    const adding = this.#adding;
    const editingDraft = this.removeDraft !== undefined && !this.readOnly;
    const amount = editingDraft || this.#quantityInvalid() ? null : lineGross(this.#previewLine());
    const quantityRefused = this.feedback.attempted && this.#quantityInvalid();
    const addDisabled =
      this.disabled ||
      !choicesReady ||
      quantityRefused ||
      (!adding && !editingDraft && saveAction.unchanged);
    const [plain, withAmount] = adding
      ? (["action.add", "modifier.add_amount"] as const)
      : (["modifier.save", "modifier.save_amount"] as const);
    const selected = this.#selectedProduct;
    const typesAmount = this.#editsQuantity && !this.#stepsPortions;
    const price = adding ? addSheetPrice(this.product, selected) : rowUnitPrice(selected);
    const name = adding ? productName(this.product) : lineProductName(selected);
    return renderDishOptionsPanel({
      open: this.active,
      orderSheetInsets: this.orderSheetInsets,
      heading:
        soldByTheUnit(selected) ||
        this.#otherUnit ||
        this.setMenuDish ||
        this.setMenuRowPrice !== undefined
          ? name
          : draftDishText(name, { product: selected, quantity: this.quantity }),
      subtitle: this.setMenuDish
        ? setMenuDishSubtitle(this.product)
        : this.setMenuRowPrice !== undefined
          ? Number(this.setMenuRowPrice.amount) === 0
            ? ""
            : coursePriceText(this.setMenuRowPrice)
          : price,
      beforeClose: this.#leave ? this.#beforeClose : undefined,
      onBack: (event) => this.#cancel(event, "navigation"),
      onClosed: (event) => this.#closed(event),
      inert: !adding && this.disabled,
      choices: this.readOnly
        ? renderRecordedGroups(
            this.product,
            this.quantity,
            this.initialSelections,
            this.recordedExtraLabel,
          )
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
                    const before = this.#selections;
                    this.variantId = variantId;
                    if (before.product !== this.#selections.product)
                      this.#seedLists(offered(before).map((entry) => entry.id));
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
        this.readOnly || (adding && !typesAmount)
          ? undefined
          : adding
            ? this.#renderQuantityField()
            : html`${typesAmount ? this.#renderQuantityField() : nothing}
                <slot name="line-details"></slot>${renderStaleExtras(stale)}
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
            value: Number(this.#amount.quantity),
            label: productName(this.product),
            ...(adding || this.#otherUnit
              ? {}
              : { max: Math.max(this.soldOut ? 0 : PORTIONS_AT_ONCE, Number(this.quantity)) }),
            disabled: this.disabled,
            onChange: (value) => {
              if (!this.isConnected || !this.active || this.disabled) return;
              this.#holdAmount({ quantity: String(value) });
              this.#scope?.changed();
            },
          })
        : nothing,
      remove: editingDraft ? this.removeDraft : undefined,
      addLabel: this.readOnly
        ? undefined
        : editingDraft
          ? t("modifier.done")
          : amount === null ||
              this.setMenuRowPrice !== undefined ||
              compareDecimal(amount, decimal("0")) === 0
            ? t(plain)
            : fill(t(withAmount), { amount: formatMoney(amount, currentLocale()) }),
      addDisabled,
      addVariant:
        adding || editingDraft ? (addDisabled ? "secondary" : "primary") : saveAction.variant,
      onAdd: (event) => this.#confirm(event),
    });
  }

  #renderQuantityField() {
    const product = this.#selectedProduct;
    const error =
      !this.feedback.attempted || !this.#quantityInvalid()
        ? ""
        : this.#quantityBelowMinimum()
          ? this.minQuantityMessage
          : amountRefusal(product);
    const { quantity, typed: entry } = this.#amount;
    const typed = entry?.unit === productUnit(product).hardwareUnit ? entry.text : undefined;
    return renderPickerQuantity({
      product,
      inline: this.inline,
      value: typed ?? typedAmount(quantity, product),
      padValue: typed ?? "",
      error,
      needsMinimum: this.feedback.attempted && this.#quantityBelowMinimum(),
      counts: this.#countsQuantity,
      onChange: (event, value) => this.#takeQuantity(event, value),
      onEnter: () => pressIfEnabled(this.shadowRoot!.querySelector(".confirm")),
    });
  }

  #takeQuantity(event: CustomEvent, value: string): void {
    event.stopPropagation();
    if (!this.isConnected || !this.active || this.disabled || this.readOnly) return;
    const { hardwareUnit } = productUnit(this.#selectedProduct);
    const saved = this.#otherUnit ? undefined : this.#baseline!.quantity;
    this.#holdAmount({
      quantity: editedFromTyped(value, hardwareUnit, saved),
      typed: { text: value, unit: hardwareUnit },
    });
    this.#scope?.changed();
  }

  get #countsQuantity(): boolean {
    return this.inline && soldByTheUnit(this.product) && Number.isInteger(Number(this.quantity));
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
    const attempted = this.feedback.attempted;
    return offered(this.#selections).map((entry) =>
      entry.kind === "options"
        ? renderOptionChoices({
            attempted,
            list: entry,
            selectedId: this.answers[entry.id],
            onPick: (labelId) => {
              if (!this.isConnected || !this.active) return;
              this.answers = { ...this.answers, [entry.id]: labelId };
              this.#scope?.changed();
            },
          })
        : renderExtraChoices({
            attemptedTotal: attempted ? totals.get(entry.id) : undefined,
            list: entry,
            countOf: (productId) => countOf(this.#selections, entry.id, productId),
            atListMax: entry.maxPicks !== null && (totals.get(entry.id) ?? 0) >= entry.maxPicks,
            onToggle: (productId, picked) => this.#toggle(entry, productId, picked),
            onCount: (productId, count) => {
              const item = entry.items.find((candidate) => candidate.productId === productId);
              if (item)
                this.#step(entry, item, count - countOf(this.#selections, entry.id, productId));
            },
          }),
    );
  }

  override render() {
    if (!this.inline) return this.#renderPanel();
    const { stale, totals } = this.#checks;
    return html`<div class="inline-fields" ?inert=${this.disabled}>
      ${this.#editsQuantity ? this.#renderQuantityField() : nothing} ${this.#renderGroups(totals)}
      ${renderStaleExtras(stale)}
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
    return renderAllergenRemoval(
      this.removedDefaults,
      productName(this.product),
      (event) => this.#acceptAllergenRemoval(event),
      (event) => this.#cancel(event),
    );
  }

  #acceptAllergenRemoval(event: Event): void {
    event.stopPropagation();
    for (const pick of filteredPicks(this.#selections))
      this.#setCount(pick.listId, pick.productId, 0);
    this.removedDefaults = [];
  }

  get #editsQuantity(): boolean {
    return (
      this.#stepsPortions ||
      (this.#adding && this.#otherUnit) ||
      (this.lineDetails && this.initialSelections !== undefined && !this.quantityReadOnly)
    );
  }

  /** A set menu's dish is added one at a time; a row whose count is not whole keeps the field that
   * can show it. */
  get #stepsPortions(): boolean {
    if (this.inline || this.setMenuDish || !soldByTheUnit(this.#selectedProduct)) return false;
    return (
      this.#adding ||
      (this.initialSelections !== undefined &&
        !this.readOnly &&
        !this.quantityReadOnly &&
        (this.#otherUnit || Number.isInteger(Number(this.quantity))))
    );
  }

  #quantityInvalid(): boolean {
    return this.#quantityImprecise() || this.#quantityBelowMinimum();
  }

  #quantityImprecise(): boolean {
    return !this.quantityReadOnly && !takesAmount(this.#amount.quantity, this.#selectedProduct);
  }

  /** Only a quantity the dish's unit can take is measured against the minimum, so a fraction is
   * refused for its precision first. */
  #quantityBelowMinimum(): boolean {
    if (this.minQuantity === undefined || !this.#editsQuantity || this.#quantityImprecise())
      return false;
    try {
      return compareDecimal(decimal(this.#amount.quantity), decimal(this.minQuantity)) < 0;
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
