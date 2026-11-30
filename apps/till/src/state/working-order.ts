/**
 * The till's in-browser basket. It belongs to the TILL, not to a login session: only
 * {@link WorkingOrderStore.clear} empties it, so a shift change never loses a half-built order.
 * Widgets never hold references to one another; they coordinate through this store's events.
 *
 * The `@waitron/menu` imports are DEEP, bypassing the barrel, which re-exports `operations.ts`
 * and with it `@waitron/db` and Node builtins. A deep import is safe only while the module it reaches
 * pulls in nothing at runtime beyond `@waitron/shared` and its own siblings.
 */
import {
  addDecimal,
  compareDecimal,
  decimal,
  newRowId,
  subtractDecimal,
  sumDecimals,
} from "@waitron/shared";
import { assertQuantityPrecision } from "@waitron/menu/src/unit-validation.js";
import type { Decimal, Dining, OptionSelection, OptionSnapshot } from "@waitron/shared";
import { lineGross, takesExtras } from "./order-line.js";
import { savedOrderTotal } from "./bill-total.js";
import { deriveOptionSelections } from "./held-options.js";
import { orderLineMergeKey } from "./draft-lines.js";
import { refreshProductDeclarations, type BlockReason } from "./menu-refresh.js";
import { setMenuLineOf, type OwnSetMenuOffers } from "./set-menus.js";
import type { EndedPeriod } from "./late-send.js";
import type { HeldExtra } from "../api/orders-api.js";
import type { TillCourse } from "../api/device-session-api.js";
import { menuOfferToTillProduct, type TillProduct, type ZoneDining } from "../api/menu-api.js";
import type { CustomItemApproval, CustomLine, KitchenNoteSnapshot } from "../api/order-types.js";
import { productUnit } from "../widgets/product-name.js";
import {
  lineCourseId,
  samePlace,
  type DraftPlacement,
  type Place,
  type placeFor,
} from "./draft-place.js";

/**
 * One extras pick on a basket line. `name` and `price` are the client's copy of what the offer
 * resolved, for display only: the server re-resolves the price from the offer.
 */
export interface SelectedExtra {
  listId: string;
  /** An extra IS a product: a pick never names an `extra_list_items` row. */
  productId: string;
  /** The STAFF name. */
  name: string;
  /** GROSS (VAT-inclusive) unit price as a two-place decimal string ("0.50"). */
  price: string;
  /** Per dish, at least 1. */
  quantity: number;
}

/**
 * A retrieved pick that no list the dish offers today carries. Sent again under its stored list, the
 * server keeps it, though it refuses a raise of the line that holds it; one with no stored list or
 * product cannot be named, so an edit drops it.
 */
export type NotOfferedExtra = Pick<
  HeldExtra,
  "productId" | "listId" | "name" | "price" | "quantity"
>;

/**
 * What a picker confirm puts on a line. `optionSnapshots` is built locally in the same shape a held
 * order carries back, so one renderer serves both.
 */
export interface LineSelection {
  setMenu?: { id: string };
  extras?: SelectedExtra[];
  options?: OptionSelection[];
  optionSnapshots?: OptionSnapshot[];
  /** Read when a line is created ({@link WorkingOrderStore.addProduct},
   * {@link WorkingOrderStore.addMerging}); {@link WorkingOrderStore.setLineExtras} owns a line's note
   * after that. */
  note?: string;
}

export interface OrderLine {
  setMenuId?: string;
  place?: Place;
  draftLineId?: string;
  workingOrderLineId?: string;
  /** A retrieved row of identical portions: every member's stored dish line, by line number,
   * `workingOrderLineId` first. ABSENT on a line of one. Never sent. */
  portionLineIds?: string[];
  product: TillProduct;
  /** A decimal string accepted by the product unit's precision. */
  quantity: string;
  /** ABSENT (never `[]`) for a dish that took none. The dish `quantity` applies to every pick. */
  extras?: SelectedExtra[];
  /** ABSENT (never `[]`) when there are none. */
  notOfferedExtras?: NotOfferedExtra[];
  /** A retrieved line whose offer is not in the till's live list. Display only. */
  notOffered?: true;
  /** What stops this unsaved line being paid as it stands; never sent. */
  blocked?: BlockReason;
  /** The period that ended earlier today on this unsent line's menu, with no orderable menu
   * selling the dish. Display only; never sent. */
  endedPeriod?: EndedPeriod;
  /**
   * One selection per answered list. On a retrieved line, the selection comes from the original
   * list id and matching staff wording. An answer with no match stays in `optionSnapshots`.
   */
  options?: OptionSelection[];
  /** Never sent on the wire. */
  optionSnapshots?: OptionSnapshot[];
  /** A kitchen instruction; ABSENT (never `""`) when none. */
  note?: string;
  /** A custom item, sold under a stand-in {@link product} that names no menu item. */
  custom?: CustomLine | true;
  /** The waiter's course override on a table draft; ABSENT means the product's default course. */
  courseId?: string;
  /** Course metadata from a restored draft or the waiter's pick, never sent on a write. */
  course?: TillCourse;
  /** The chosen making station on a table draft line. */
  makeAt?: string;
  /** Never merged with another line, either way; Split quantity's rows carry it. */
  noMerge?: true;
  /** A table draft line the server said, at its last answer, cannot be sold now. Not part of the
   * saved line. */
  unavailableOnServer?: true;
  /** A draft line rebuilt from the server under a menu version that is not the live one: the price
   * shown is the live one, and what it cost under its own version is unknown. Not part of the saved
   * line. */
  earlierPriceUnknown?: true;
}

/** `"product-selected"` is a widget-to-widget broadcast that does NOT mutate the basket.
 * `"refused"` reports an edit the basket refused, carrying {@link BasketRefusal}. */
export type WorkingOrderEvent = "changed" | "product-selected" | "refused";

export type BasketRefusal =
  /** `customItem` when the custom item window, which says why itself, asked for the line. */
  | { code: "sale.total_exceeds_simplified_limit"; limit: string; customItem?: true }
  | { code: "menu_period.not_running" }
  /** A raise of a line holding a not-offered pick that can be sent again, which the server would
   * price afresh and refuse with the same code. */
  | { code: "extras.invalid" };

export type WorkingOrderListener = (payload?: unknown) => void;

const ZERO = decimal("0.00");

/** Refuses a quantity the product's unit cannot take. */
function newLine(product: TillProduct, quantity: string, selection?: LineSelection): OrderLine {
  assertQuantityPrecision(quantity, productUnit(product).precision, { positive: true });
  const line: OrderLine = { product, quantity };
  applySelection(line, selection);
  if (selection?.setMenu !== undefined) {
    line.setMenuId = selection.setMenu.id;
    line.noMerge = true;
    line.courseId = product.courseId ?? undefined;
  }
  if (selection?.note !== undefined) {
    line.note = selection.note;
  }
  return line;
}

/** A line of its own: its answers and picks are copied, never shared with `line`. */
function copyLine(line: OrderLine): OrderLine {
  const copy: OrderLine = { ...line };
  if (line.extras !== undefined) copy.extras = line.extras.map((extra) => ({ ...extra }));
  if (line.options !== undefined) copy.options = line.options.map((answer) => ({ ...answer }));
  if (line.optionSnapshots !== undefined)
    copy.optionSnapshots = line.optionSnapshots.map((snapshot) => ({ ...snapshot }));
  return copy;
}

/** For {@link WorkingOrderStore.addMerging}. `added`'s key is taken once, and only once a kept line
 * has a key to compare it with. */
function mergeTarget(
  lines: readonly OrderLine[],
  added: OrderLine,
  canMerge?: (line: OrderLine) => boolean,
): OrderLine | undefined {
  if (added.product.menuItemId === undefined) return undefined;
  let addedKey: string | null | undefined;
  return lines.find((kept) => {
    if (
      kept.notOffered !== undefined ||
      kept.blocked !== undefined ||
      kept.notOfferedExtras !== undefined ||
      canMerge?.(kept) === false
    )
      return false;
    const keptKey = orderLineMergeKey(kept);
    if (keptKey === null) return false;
    if (addedKey === undefined) addedKey = orderLineMergeKey(added);
    return keptKey === addedKey;
  });
}

/** The first line of `lines` that would have added to `kept` by the draft merge rule (D10). */
function mergingWith(lines: readonly OrderLine[], kept: OrderLine): OrderLine | undefined {
  if (kept.product.menuItemId === undefined) return undefined;
  let keptKey: string | null | undefined;
  return lines.find((line) => {
    if (line.product.menuItemId === undefined) return false;
    if (keptKey === undefined) keptKey = orderLineMergeKey(kept);
    return keptKey !== null && orderLineMergeKey(line) === keptKey;
  });
}

/** Every stored dish line a row stands for. */
function savedLineIds(line: OrderLine): readonly string[] {
  if (line.portionLineIds !== undefined) return line.portionLineIds;
  return line.workingOrderLineId === undefined ? [] : [line.workingOrderLineId];
}

/** Where `last` went when the order's rows `before` were replaced by `after`. A line never saved
 * cannot have become a row whose stored lines `before` all held: the draft merge rule cannot tell it
 * from such a row. */
function reloadedLine(
  last: OrderLine,
  before: readonly OrderLine[],
  after: readonly OrderLine[],
): OrderLine | undefined {
  if (last.draftLineId !== undefined)
    return after.find((line) => line.draftLineId === last.draftLineId);
  const ids = savedLineIds(last);
  if (ids.length > 0)
    return after.find((line) => savedLineIds(line).some((id) => ids.includes(id)));
  const known = new Set(before.flatMap(savedLineIds));
  return mergingWith(
    after.filter((line) => {
      const saved = savedLineIds(line);
      return saved.length === 0 || saved.some((id) => !known.has(id));
    }),
    last,
  );
}

/** The picker hands back a product for every line; only one naming another variant replaces the
 * line's own. */
function withVariantOf(line: OrderLine, product: TillProduct | undefined): TillProduct {
  return product !== undefined && product.variantId !== line.product.variantId
    ? product
    : line.product;
}

/** An empty list is not an answer, so it leaves no key. */
function applySelection(line: OrderLine, selection: LineSelection | undefined): void {
  if (selection?.extras?.length) line.extras = selection.extras;
  if (selection?.options?.length) line.options = selection.options;
  if (selection?.optionSnapshots?.length) line.optionSnapshots = selection.optionSnapshots;
}

// The picker previews a completed answer when it does not yet have the staff member's choice.
export function extrasKeptForWithdrawnChoice(
  line: OrderLine,
  answers?: readonly OptionSelection[],
): NotOfferedExtra[] | undefined {
  if (!line.notOffered || line.setMenuId !== undefined || !line.notOfferedExtras?.length) return;
  const { unanswered } = deriveOptionSelections(
    line.product.offeredModifiers ?? [],
    line.optionSnapshots,
  );
  if (
    !unanswered.some(
      (id) => answers === undefined || answers.some((answer) => answer.listId === id),
    )
  )
    return;
  return line.notOfferedExtras.filter((extra) => extra.listId !== null && extra.productId !== null);
}

function replaceLineSelection(line: OrderLine, selection: LineSelection): void {
  const kept = extrasKeptForWithdrawnChoice(line, selection.options ?? []);
  delete line.extras;
  delete line.notOfferedExtras;
  delete line.options;
  delete line.optionSnapshots;
  applySelection(line, selection);
  if (kept?.length) line.notOfferedExtras = kept;
}

/** A basket held because its stored copy could not be read, or because a card reader has not
 * answered a payment of it. */
export type EditsHeldFor = "unread" | "card_unanswered";

/** What {@link WorkingOrderStore.restoreLines} puts back; taken by `snapshotForUndo`. */
export type LinesSnapshot = readonly {
  readonly line: OrderLine;
  readonly place: Place | undefined;
  readonly family: readonly OrderLine[] | undefined;
}[];

export class WorkingOrderStore {
  protected placer?: (courseId: string | null, exceptIndex?: number) => ReturnType<typeof placeFor>;
  protected firstOrderPlacement?: () => DraftPlacement | undefined;
  readonly #lines: OrderLine[] = [];
  readonly #splitFamilies = new WeakMap<OrderLine, readonly OrderLine[]>();
  readonly #listeners = new Map<WorkingOrderEvent, Set<WorkingOrderListener>>();
  /** The idempotency key park and pay send, so a retried request settles the order once. */
  #id: string = newRowId();
  #label?: string;
  #total: Decimal | null = null;
  /** The box's `total` for the order and the revision it holds for; see {@link holdBoxTotal} and
   * {@link markChoiceSaved}. */
  #boxTotal?: { total: string; revision: number };
  /**
   * Whether {@link id} already names an OPEN row server-side. A persisted order must be synced with
   * `updateWorkingOrder`, never re-parked: park is idempotent, so a re-park with the same id discards
   * the re-sent basket and any edit in it.
   */
  #persisted = false;
  /**
   * Whether the LINES have changed since they last matched the server's stored composition. A
   * retrieved order is re-synced only when this is set, and charges the box's total
   * ({@link holdBoxTotal}) only while it is not. A LABEL change is deliberately NOT a line edit and
   * does not set this: the label never reaches the filed sale.
   */
  #dirty = false;
  /** The server revision the persisted order's copy is at; meaningless until {@link persisted}. */
  #revision = 0;
  #sending = false;
  /** An operation holding the sending lock without submitting the order. */
  busyAction?: "cancel";
  #editLock: object | null = null;
  #heldFor: EditsHeldFor | null = null;
  #loadGeneration = 0;
  #kitchenNote: string | null = null;
  #savedKitchenNote: string | null = null;
  #kitchenNoteRevision = 0;
  #kitchenNoteOwnerRevision = 0;
  #kitchenNoteScopeKey?: string;
  #lastAdded?: OrderLine;
  #lastAddition = 0;
  #limit: Decimal | null = null;
  #fullInvoiceOrderId?: string;
  #dining: Dining = "eat_in";
  #diningStart: ZoneDining | null = null;
  /** Whether staff chose this unsaved draft's way, which a till-choice department keeps. */
  #diningChosen = false;
  canSelectProduct: ((product: TillProduct, setMenuId?: string) => boolean) | undefined;
  /** Whether this till may add custom items or raise one; no menu period applies to them. */
  canAddCustomItem: (() => boolean) | undefined;
  #customItemApproval: CustomItemApproval["override"] | undefined;

  /** The PIN that let an operator without `order.custom_item` add this basket's unsaved custom
   * lines. It goes once no custom line is left without an id, whatever took them away. */
  get customItemApproval(): CustomItemApproval["override"] | undefined {
    return this.#customItemApproval;
  }

  set customItemApproval(approval: CustomItemApproval["override"] | undefined) {
    this.#customItemApproval = approval;
    this.#dropSpentApproval();
  }

  /** Whether a custom line has no id yet, so a send adds it as new. */
  get holdsNewCustomLine(): boolean {
    return this.#lines.some(
      (line) => line.custom !== undefined && line.workingOrderLineId === undefined,
    );
  }

  #dropSpentApproval(): void {
    if (!this.holdsNewCustomLine) this.#customItemApproval = undefined;
  }

  #refusesSelection(product: TillProduct, setMenuId?: string): boolean {
    if (this.canSelectProduct?.(product, setMenuId) !== false) return false;
    this.emit("refused", { code: "menu_period.not_running" } satisfies BasketRefusal);
    return true;
  }

  /**
   * The largest total this regime records for a sale with no named customer (the server's
   * `simplifiedInvoiceLimit`), or null for none. An add or a change that would take the total past
   * it is refused with a `"refused"` event and leaves the basket as it was; one that keeps it, or
   * makes it smaller, is not.
   */
  set simplifiedInvoiceLimit(limit: string | null) {
    this.#limit = limit === null ? null : decimal(limit);
  }

  allowFullInvoiceFor(orderId: string): void {
    if (orderId === this.#id) this.#fullInvoiceOrderId = orderId;
  }

  /** Whether replacing `before`'s gross with `after`'s would take the total past the limit, said
   * with a `"refused"` event when it would. */
  #passesLimit(before: Decimal, after: Decimal, customItem = false): boolean {
    if (
      this.#limit === null ||
      this.#fullInvoiceOrderId === this.#id ||
      compareDecimal(after, before) <= 0
    )
      return false;
    const next = addDecimal(subtractDecimal(this.total, before), after);
    if (compareDecimal(next, this.#limit) <= 0) return false;
    const refusal: BasketRefusal = {
      code: "sale.total_exceeds_simplified_limit",
      limit: this.#limit,
      ...(customItem ? { customItem: true as const } : {}),
    };
    this.emit("refused", refusal);
    return true;
  }

  /** Changes only on {@link clear} and {@link loadFrom}. */
  get id(): string {
    return this.#id;
  }

  get label(): string | undefined {
    return this.#label;
  }

  set label(value: string | undefined) {
    this.#label = value;
    this.emit("changed");
  }

  get kitchenNote(): string | null {
    return this.#kitchenNote;
  }

  set kitchenNote(value: string | null) {
    if (this.#refusesEdits) return;
    // eslint-disable-next-line no-control-regex -- strip control bytes from the saved instruction
    this.#kitchenNote = value?.replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").trim() || null;
    this.emit("changed");
  }

  get kitchenNoteDirty(): boolean {
    return this.#kitchenNote !== this.#savedKitchenNote;
  }
  get kitchenNoteRevision(): number {
    return this.#kitchenNoteRevision;
  }
  get kitchenNoteOwnerRevision(): number {
    return this.#kitchenNoteOwnerRevision;
  }

  acceptKitchenNote(note: KitchenNoteSnapshot): void {
    this.#kitchenNote = note.note;
    this.#savedKitchenNote = note.note;
    this.#kitchenNoteRevision = note.revision;
    this.#kitchenNoteOwnerRevision = note.ownerRevision;
    this.#kitchenNoteScopeKey =
      "partyId" in note.scope
        ? `party:${note.scope.partyId}`
        : `order:${note.scope.workingOrderId}`;
    this.emit("changed");
  }

  get kitchenNoteScopeKey(): string {
    return this.#kitchenNoteScopeKey ?? `order:${this.#id}`;
  }

  /** A defensive copy: mutate the order only through the methods below. */
  get lines(): readonly OrderLine[] {
    return [...this.#lines];
  }

  get lineCount(): number {
    return this.#lines.length;
  }

  /** The line the latest add made or grew, while that line is still in the order. */
  get lastAdded(): OrderLine | undefined {
    const line = this.#lastAdded;
    return line !== undefined && this.#lines.includes(line) ? line : undefined;
  }

  /** Additions reveal their row; saved refreshes and ordinary edits leave scrolling alone. */
  get lastAddition(): number {
    return this.#lastAddition;
  }

  get persisted(): boolean {
    return this.#persisted;
  }

  get dirty(): boolean {
    return this.#dirty;
  }

  /** Set by the app while this basket is being sent: every staff edit is refused until the answer,
   * so what the server was sent is what the screen still shows. */
  get sending(): boolean {
    return this.#sending;
  }

  set sending(value: boolean) {
    this.#sending = value;
    this.emit("changed");
  }

  get revision(): number {
    return this.#revision;
  }

  /** Staff edits are refused until the returned function is called (a later lock stays), or the
   * basket is cleared or another copy is loaded into it. */
  lockEdits(): () => void {
    const lock = {};
    this.#editLock = lock;
    this.emit("changed");
    return () => {
      if (this.#editLock !== lock) return;
      this.#editLock = null;
      this.emit("changed");
    };
  }

  /** Counts {@link clear} and {@link loadFrom} calls, so a copy of the same order loaded again
   * reads as a different basket where {@link id} does not. */
  get loadGeneration(): number {
    return this.#loadGeneration;
  }

  /** Refuses staff edits until the basket is cleared or loaded again, or {@link endEditsHold} ends
   * it; releasing a
   * {@link lockEdits} lock does not end it. For a basket whose stored copy could not be read, or
   * whose card payment has no answer ({@link EditsHeldFor}). */
  holdEditsUntilLoad(why: EditsHeldFor = "unread"): void {
    this.#heldFor = why;
    this.emit("changed");
  }

  /** Ends a {@link holdEditsUntilLoad} hold without loading the basket again. */
  endEditsHold(): void {
    if (this.#heldFor === null) return;
    this.#heldFor = null;
    this.emit("changed");
  }

  /** Whether {@link holdEditsUntilLoad} holds the basket. */
  get editsHeld(): boolean {
    return this.#heldFor !== null;
  }

  /** Why {@link holdEditsUntilLoad} holds the basket, as its latest call said; null when it does not. */
  get editsHeldFor(): EditsHeldFor | null {
    return this.#heldFor;
  }

  get editsLocked(): boolean {
    return this.#editLock !== null || this.#heldFor !== null;
  }

  /** Only {@link lockEdits}' lock, which a subclass's wider {@link editsLocked} does not change. */
  get editLockHeld(): boolean {
    return this.#editLock !== null;
  }

  get #refusesEdits(): boolean {
    return this.#sending || this.editsLocked;
  }

  /** No `"changed"` notification: not a rendering concern. */
  markPersisted(keepUnsaved = false): void {
    this.#persisted = true;
    if (!keepUnsaved) this.#dirty = false;
  }

  /** After a save of this copy landed, at the revision the server answered. */
  markSaved(revision: number): void {
    this.#revision = revision;
  }

  /** {@link markSaved} for a save that leaves the order's lines and discounts alone (its label,
   * receipt language or invoice choice): a {@link holdBoxTotal} figure current before it stays
   * current. */
  markChoiceSaved(revision: number): void {
    if (this.#boxTotal?.revision === this.#revision)
      this.#boxTotal = { total: this.#boxTotal.total, revision };
    this.#revision = revision;
  }

  /** The order as read back after a save of this copy, at `revision`: the same visit of the same
   * saved order, so {@link loadGeneration} does not move. */
  adoptSaved(lines: OrderLine[], revision: number): void {
    this.#revision = revision;
    this.#boxTotal = undefined;
    this.#lines.length = 0;
    this.#lines.push(...lines);
    this.#invalidatePricing();
    this.#dirty = false;
    this.emit("changed");
  }

  /** What the box answered the saved order owes, read at the current {@link revision}; {@link total}
   * charges it until a line changes or the revision moves other than by {@link markChoiceSaved},
   * and the lines' sum with none. Forgotten by every load and clear. */
  holdBoxTotal(total: string | undefined): void {
    this.#boxTotal = total === undefined ? undefined : { total, revision: this.#revision };
    this.emit("changed");
  }

  get boxTotal(): { readonly total: string; readonly revision: number } | undefined {
    return this.#boxTotal;
  }

  /** The VAT-inclusive total: {@link savedOrderTotal} of each line's {@link lineGross} summed. */
  get total(): Decimal {
    if (this.#total === null) {
      this.#total = sumDecimals(this.#lines.map((line) => lineGross(line)));
    }
    return savedOrderTotal(this.#total, this.#boxTotal, this);
  }

  #invalidatePricing(): void {
    this.#total = null;
  }

  #markDirty(): void {
    this.#dirty = true;
    // A pick naming no list or product cannot be sent again, so the saved edit drops it.
    for (const line of this.#lines) {
      const named = line.notOfferedExtras?.filter(
        (extra) => extra.listId !== null && extra.productId !== null,
      );
      if (named?.length) line.notOfferedExtras = named;
      else delete line.notOfferedExtras;
    }
  }

  appendLines(lines: readonly OrderLine[], placer?: DraftPlacement): void {
    if (this.#refusesEdits || lines.length === 0) return;
    const recheck = this.#placementAfterEdit(placer);
    this.#lines.push(...lines);
    recheck?.();
    this.#changedLines();
  }

  #placementAfterEdit(placer = this.firstOrderPlacement?.()): (() => void) | undefined {
    if (placer === undefined) return;
    const before = new Map(this.#lines.map((line) => [line, lineCourseId(line)]));
    return () => placer(before, this.#lines);
  }

  addProduct(
    product: TillProduct,
    quantity: string,
    selection?: LineSelection,
    replacing?: OrderLine,
  ): void {
    if (this.#refusesEdits) return;
    const index = replacing === undefined ? -1 : this.#lines.indexOf(replacing);
    if (replacing !== undefined && index < 0) return;
    if (this.#refusesSelection(product, selection?.setMenu?.id)) return;
    const line = newLine(product, quantity, selection);
    if (this.#passesLimit(replacing === undefined ? ZERO : lineGross(replacing), lineGross(line)))
      return;
    if (index >= 0) this.#lines.splice(index, 1);
    this.#lines.push(line);
    this.#lastAdded = line;
    this.#lastAddition++;
    this.#changedLines();
  }

  /**
   * As {@link addProduct}, except that a line ordering the same thing as an earlier one (the draft
   * merge rule, D10) adds its quantity to the first such line, which keeps its place. A line marked
   * not offered or blocked, or holding a not-offered pick, takes nothing: a fresh tap starts a line
   * of its own beside it.
   */
  addMerging(
    product: TillProduct,
    quantity: string,
    selection?: LineSelection,
    canMerge?: (line: OrderLine) => boolean,
  ): void {
    if (this.#refusesEdits) return;
    if (this.#refusesSelection(product, selection?.setMenu?.id)) return;
    const line = newLine(product, quantity, selection);
    const placement = this.placer?.(product.courseId ?? null);
    if (placement !== undefined) line.place = { ...placement.place };
    const into =
      placement?.shift === undefined ? mergeTarget(this.#lines, line, canMerge) : undefined;
    const merged =
      into === undefined
        ? undefined
        : { ...into, quantity: addDecimal(decimal(into.quantity), decimal(quantity)) };
    if (this.#passesLimit(into === undefined ? ZERO : lineGross(into), lineGross(merged ?? line)))
      return;
    const recheck = this.#placementAfterEdit();
    if (recheck === undefined && placement?.shift !== undefined)
      this.#shiftSlots(placement.shift.from);
    if (into === undefined) this.#lines.push(line);
    else into.quantity = merged!.quantity;
    recheck?.();
    this.#lastAdded = into ?? line;
    this.#lastAddition++;
    this.#changedLines();
  }

  /** One portion of an item not on the menu. No menu period limits it, and nothing merges into
   * it: its stand-in product names no menu item. `makeAt` null sends it nowhere. Answers whether
   * it was added. */
  addCustomItem(custom: CustomLine, makeAt: string | null): boolean {
    if (this.#refusesEdits || this.canAddCustomItem?.() === false) return false;
    const product: TillProduct = {
      id: newRowId(),
      name: custom.name,
      pricingUnit: "each",
      unitPrice: custom.unitPriceGross,
      category: null,
      allergens: null,
    };
    const line: OrderLine = { product, quantity: "1", custom: { ...custom } };
    if (makeAt !== null) line.makeAt = makeAt;
    if (this.#passesLimit(ZERO, lineGross(line), true)) return false;
    this.#lines.push(line);
    this.#lastAdded = line;
    this.#lastAddition++;
    this.#changedLines();
    return true;
  }

  /** Gives unsaved custom lines the takeaway rate staff chose; a line no longer here is skipped. */
  rateCustomLines(rates: ReadonlyMap<OrderLine, number>): void {
    for (const [line, takeawayRateBp] of rates)
      if (this.#lines.includes(line) && typeof line.custom === "object")
        line.custom = { ...line.custom, takeawayRateBp };
    if (rates.size > 0) this.emit("changed");
  }

  #refusesRaise(line: OrderLine, product: TillProduct, setMenuId?: string): boolean {
    return line.custom === undefined
      ? this.#refusesSelection(product, setMenuId)
      : this.canAddCustomItem?.() === false;
  }

  #changedLines(): void {
    this.#invalidatePricing();
    this.#markDirty();
    this.emit("changed");
  }

  /** Validate the whole line before changing it, so a refused total cannot save only its note. */
  setLineDetails(
    index: number,
    update: {
      quantity: string;
      note: string;
      selection: LineSelection;
      product?: TillProduct;
      course?: { id: string | undefined; value: TillCourse | undefined };
    },
  ): boolean {
    if (this.#refusesEdits) return false;
    const line = this.#lines[index];
    if (line === undefined) return false;
    assertQuantityPrecision(update.quantity, productUnit(line.product).precision, {
      positive: true,
    });
    const product = withVariantOf(line, update.product);
    const change = compareDecimal(decimal(update.quantity), decimal(line.quantity));
    if (
      (change > 0 || product !== line.product) &&
      this.#refusesRaise(line, product, line.setMenuId)
    )
      return false;
    const candidate: OrderLine = { ...line, product, quantity: update.quantity };
    replaceLineSelection(candidate, update.selection);
    const note = update.note.trim();
    if (note === "") delete candidate.note;
    else candidate.note = note;
    if (update.course !== undefined) {
      delete candidate.course;
      delete candidate.courseId;
      if (update.course.id !== undefined) candidate.courseId = update.course.id;
      if (update.course.value !== undefined) candidate.course = update.course.value;
    }
    if (this.#passesLimit(lineGross(line), lineGross(candidate))) return false;
    const courseBefore = lineCourseId(line);
    const recheck = this.#placementAfterEdit();
    for (const key of [
      "extras",
      "notOfferedExtras",
      "options",
      "optionSnapshots",
      "note",
      "course",
      "courseId",
    ] as const)
      delete line[key];
    Object.assign(line, candidate);
    if (
      recheck === undefined &&
      update.course !== undefined &&
      courseBefore !== lineCourseId(line)
    ) {
      const placement = this.placer?.(lineCourseId(line), index);
      if (placement !== undefined) {
        if (placement.shift !== undefined) this.#shiftSlots(placement.shift.from);
        line.place = { ...placement.place };
      }
    }
    recheck?.();
    this.#changedLines();
    return true;
  }

  /** Never merges lines: stepping one line's count never folds it into an identical sibling. */
  setLineQuantity(index: number, quantity: string): void {
    if (this.#refusesEdits) return;
    if (index < 0 || index >= this.#lines.length) {
      return;
    }
    const line = this.#lines[index]!;
    if (compareDecimal(decimal(quantity), decimal(line.quantity)) > 0) {
      if (this.#refusesRaise(line, line.product)) return;
      if (
        line.notOfferedExtras?.some((extra) => extra.listId !== null && extra.productId !== null)
      ) {
        this.emit("refused", { code: "extras.invalid" } satisfies BasketRefusal);
        return;
      }
    }
    assertQuantityPrecision(quantity, productUnit(line.product).precision, {
      positive: true,
    });
    if (this.#passesLimit(lineGross(line), lineGross({ ...line, quantity }))) return;
    line.quantity = quantity;
    this.#invalidatePricing();
    this.#markDirty();
    this.emit("changed");
  }

  /** Split quantity: a whole-unit line of N becomes N lines of one in its place, the first being the
   * same line object. Each is marked `noMerge`, so no later add folds them back together. */
  splitLine(index: number): void {
    if (this.#refusesEdits) return;
    const line = this.#lines[index];
    if (line === undefined || !takesExtras(line.product)) return;
    const count = Number(line.quantity);
    if (!Number.isInteger(count) || count < 2) return;
    const stored = line.portionLineIds;
    if (line.workingOrderLineId !== undefined && stored?.length !== count) return;
    line.quantity = "1";
    delete line.portionLineIds;
    line.noMerge = true;
    if (this.#lastAdded === line) this.#lastAdded = undefined;
    const rest = Array.from({ length: count - 1 }, (_, index) => {
      const copy = copyLine(line);
      delete copy.draftLineId;
      if (stored !== undefined) copy.workingOrderLineId = stored[index + 1];
      return copy;
    });
    this.#lines.splice(index + 1, 0, ...rest);
    const family = [line, ...rest];
    for (const member of family) this.#splitFamilies.set(member, family);
    this.#changedLines();
  }

  splitFamily(line: OrderLine): readonly OrderLine[] | undefined {
    const family = this.#splitFamilies.get(line);
    if (family === undefined) return undefined;
    const mergeable = { ...line };
    delete mergeable.noMerge;
    const key = orderLineMergeKey(mergeable);
    if (key === null) return undefined;
    const unitGross = lineGross({ ...line, quantity: "1" });
    for (const member of family) {
      if (!this.#lines.includes(member) || !takesExtras(member.product)) return undefined;
      // A folded saved row means one unit per id. A changed count must stay on the id edited.
      if (member.workingOrderLineId !== undefined && Number(member.quantity) !== 1)
        return undefined;
      const candidate = { ...member };
      delete candidate.noMerge;
      if (
        orderLineMergeKey(candidate) !== key ||
        lineGross({ ...member, quantity: "1" }) !== unitGross
      )
        return undefined;
    }
    return family;
  }

  foldSplitFamily(line: OrderLine): void {
    if (this.#refusesEdits) return;
    const family = this.splitFamily(line);
    if (family === undefined) return;
    const first = family[0]!;
    const quantity = sumDecimals(family.map((member) => decimal(member.quantity)));
    if (lineGross({ ...first, quantity }) !== sumDecimals(family.map(lineGross))) return;
    first.quantity = quantity;
    if (first.workingOrderLineId !== undefined)
      first.portionLineIds = family.map((member) => member.workingOrderLineId!);
    delete first.noMerge;
    for (const member of family) {
      this.#splitFamilies.delete(member);
      if (member !== first) this.#lines.splice(this.#lines.indexOf(member), 1);
    }
    this.#changedLines();
  }

  /** The waiter's course override on a table draft line; `undefined` goes back to the dish's own.
   * `course` is kept as the line's course metadata, so its name still shows once a refresh drops
   * it from the venue's courses. */
  setLineCourse(index: number, courseId: string | undefined, course?: TillCourse): void {
    if (this.#refusesEdits) return;
    const line = this.#lines[index];
    if (line === undefined) return;
    const recheck = this.#placementAfterEdit();
    delete line.course;
    if (courseId === undefined) delete line.courseId;
    else line.courseId = courseId;
    if (course !== undefined) line.course = course;
    const placement = recheck === undefined ? this.placer?.(lineCourseId(line), index) : undefined;
    if (placement !== undefined) {
      if (placement.shift !== undefined) this.#shiftSlots(placement.shift.from);
      line.place = { ...placement.place };
    }
    recheck?.();
    this.#markDirty();
    this.emit("changed");
  }

  setLinePlaces(indexes: readonly number[], place: Place, shift?: { from: number }): void {
    if (this.#refusesEdits) return;
    const lines = indexes.flatMap((index) => this.#lines[index] ?? []);
    if (lines.length === 0) return;
    if (shift !== undefined) this.#shiftSlots(shift.from);
    this.#leaveFamilies(lines.filter((line) => !samePlace(line.place, place)));
    for (const line of lines) line.place = { ...place };
    this.#changedLines();
  }

  /** These lines leave their split families, unless a whole family goes together; what remains
   * of a family stays one while it holds two or more. */
  #leaveFamilies(leaving: readonly OrderLine[]): void {
    const gone = new Set(leaving);
    for (const line of leaving) {
      const family = this.#splitFamilies.get(line);
      if (family === undefined) continue;
      const rest = family.filter((member) => !gone.has(member));
      if (rest.length === 0) continue;
      for (const member of family) this.#splitFamilies.delete(member);
      if (rest.length > 1) for (const member of rest) this.#splitFamilies.set(member, rest);
    }
  }

  insertSlotAfter(slot: number | null): number {
    const next = (slot ?? 0) + 1;
    if (this.#refusesEdits) return next;
    this.#shiftSlots(next);
    this.#changedLines();
    return next;
  }

  moveSlot(from: number, to: number): void {
    if (this.#refusesEdits || from === to) return;
    if (!this.#lines.some((line) => line.place?.kind === "new" && line.place.slot === from)) return;
    const destination = this.#lines.find(
      (line) => line.place?.kind === "new" && line.place.slot === to,
    )?.place;
    for (const line of this.#lines) {
      const place = line.place;
      if (place?.kind !== "new") continue;
      const slot = place.slot;
      if (slot === from) {
        line.place = { ...(destination?.kind === "new" ? destination : place), slot: to };
      } else if (from < to && slot > from && slot <= to) line.place = { ...place, slot: slot - 1 };
      else if (from > to && slot >= to && slot < from) line.place = { ...place, slot: slot + 1 };
    }
    this.#changedLines();
  }

  #shiftSlots(from: number): void {
    for (const line of this.#lines) {
      if (line.place?.kind === "new" && line.place.slot >= from) {
        line.place = { ...line.place, slot: line.place.slot + 1 };
      }
    }
  }

  setLineMakeAt(index: number, stationId: string | undefined): void {
    if (this.#refusesEdits) return;
    const line = this.#lines[index];
    if (line === undefined) return;
    if (stationId === undefined) delete line.makeAt;
    else line.makeAt = stationId;
    this.#markDirty();
    this.emit("changed");
  }

  /**
   * A PARTIAL update: only keys PRESENT in `extras` are touched. A note that trims to empty CLEARS the
   * key. It marks the basket dirty because the note is sent with the line.
   */
  setLineExtras(index: number, extras: { note?: string }): void {
    if (this.#refusesEdits) return;
    if (index < 0 || index >= this.#lines.length) {
      return;
    }
    const line = this.#lines[index]!;
    if ("note" in extras) {
      const note = (extras.note ?? "").trim();
      if (note === "") {
        delete line.note;
      } else {
        line.note = note;
      }
    }
    this.#invalidatePricing();
    this.#markDirty();
    this.emit("changed");
  }

  /** Takes out these line objects, wherever they now are; lines added since stay. */
  removeLines(lines: readonly OrderLine[]): void {
    const gone = new Set(lines);
    const kept = this.#lines.filter((line) => !gone.has(line));
    this.#lines.length = 0;
    this.#lines.push(...kept);
    this.#invalidatePricing();
    this.#markDirty();
    this.emit("changed");
  }

  removeLine(index: number): void {
    if (this.#refusesEdits) return;
    if (index < 0 || index >= this.#lines.length) {
      return;
    }
    const recheck = this.#placementAfterEdit();
    this.#leaveFamilies([this.#lines[index]!]);
    this.#lines.splice(index, 1);
    recheck?.();
    this.#invalidatePricing();
    this.#markDirty();
    this.emit("changed");
  }

  snapshotForUndo(): LinesSnapshot {
    return this.#lines.map((line) => ({
      line,
      place: line.place === undefined ? undefined : { ...line.place },
      family: this.#splitFamilies.get(line),
    }));
  }

  /** Puts back the line objects, their places and their split families as the snapshot holds them,
   * so a removed line returns under its old draft line id. */
  restoreLines(snapshot: LinesSnapshot): void {
    if (this.#refusesEdits) return;
    this.#lines.length = 0;
    for (const { line, place, family } of snapshot) {
      this.#lines.push(line);
      if (place === undefined) delete line.place;
      else line.place = { ...place };
      if (family === undefined) this.#splitFamilies.delete(line);
      else this.#splitFamilies.set(line, family);
    }
    this.#changedLines();
  }

  /** Rewrites each line named by its index, as a basket refresh re-priced it. The line object stays
   * the same one, so whatever a screen keys on it (a draft line's course or selection) is kept. */
  adoptLines(adopted: ReadonlyMap<number, OrderLine>): void {
    for (const [index, line] of adopted) {
      const own = this.#lines[index];
      if (own === undefined) continue;
      for (const key of Object.keys(own)) delete own[key as keyof OrderLine];
      Object.assign(own, line);
    }
    this.#invalidatePricing();
    this.#markDirty();
    this.emit("changed");
  }

  /** A set-menu line follows its own menu's copy, found by `setMenuOffer`, and never `products`. */
  refreshDeclarations(
    products: readonly TillProduct[] = [],
    setMenuOffer?: OwnSetMenuOffers,
    keep: ReadonlySet<string> = new Set(),
  ): void {
    const byMenuItem = new Map<string, TillProduct>();
    for (const product of products)
      if (product.menuItemId !== undefined && !byMenuItem.has(product.menuItemId))
        byMenuItem.set(product.menuItemId, product);
    const liveOf = (line: OrderLine): TillProduct | undefined => {
      if (line.setMenuId === undefined) return byMenuItem.get(line.product.menuItemId ?? "");
      const own = setMenuOffer?.(setMenuLineOf(line));
      return own && menuOfferToTillProduct(own);
    };
    let changed = false;
    for (const line of this.#lines) {
      if (line.workingOrderLineId !== undefined && keep.has(line.workingOrderLineId)) continue;
      const product = refreshProductDeclarations(line.product, liveOf(line));
      if (product === line.product) continue;
      line.product = product;
      changed = true;
    }
    if (changed) this.emit("changed");
  }

  /** One entry per line. Display only, so the lines stay as clean as they were. Without `notify`, a
   * change is left for the notification already under way to carry. */
  setBlocked(reasons: readonly (BlockReason | undefined)[], notify = true): void {
    let changed = false;
    this.#lines.forEach((line, index) => {
      const reason = reasons[index];
      if (line.blocked === reason) return;
      changed = true;
      if (reason === undefined) delete line.blocked;
      else line.blocked = reason;
    });
    if (changed && notify) this.emit("changed");
  }

  /** One entry per line, as {@link setBlocked}. */
  setEndedPeriods(marks: readonly (EndedPeriod | undefined)[], notify = true): void {
    let changed = false;
    this.#lines.forEach((line, index) => {
      const mark = marks[index];
      if (
        line.endedPeriod?.menuId === mark?.menuId &&
        line.endedPeriod?.periodName === mark?.periodName
      )
        return;
      changed = true;
      if (mark === undefined) delete line.endedPeriod;
      else line.endedPeriod = mark;
    });
    if (changed && notify) this.emit("changed");
  }

  /** The way the order sells: a saved order's own, whatever its department now says. */
  get dining(): Dining {
    return this.#dining;
  }

  /** How the zone's department sells, as last given to {@link setDiningStart}. */
  get diningStart(): ZoneDining | null {
    return this.#diningStart;
  }

  get #startingDining(): Dining {
    return this.#diningStart?.startsAs ?? "eat_in";
  }

  /**
   * How the zone's department sells, from its offers; null where the region charges no takeaway VAT.
   * An unsaved draft follows it, keeping staff's choice only while the department leaves the way to
   * the till. A saved order keeps its own way.
   */
  setDiningStart(start: ZoneDining | null): void {
    this.#diningStart = start;
    if (this.#persisted) return;
    if (this.#diningChosen && start?.policy === "till_choice") return;
    this.#diningChosen = false;
    if (this.#dining === this.#startingDining) return;
    this.#dining = this.#startingDining;
    this.emit("changed");
  }

  /** An unsaved draft's way; a saved order switches through the server. */
  setDining(dining: Dining): void {
    if (this.#persisted) throw new Error("setDining: a saved order switches through the server");
    this.#diningChosen = true;
    if (this.#dining === dining) return;
    this.#dining = dining;
    this.emit("changed");
  }

  /** A saved order's way as the server switched it, at the revision the switch answered. */
  adoptSwitchedDining(dining: Dining, revision: number): void {
    this.#revision = revision;
    if (this.#dining === dining) return;
    this.#dining = dining;
    this.emit("changed");
  }

  /** Mints a FRESH {@link id}: a cleared basket is a new working order, so its next park or pay does
   * not collide with the settled one. */
  clear(): void {
    this.#loadGeneration++;
    this.#editLock = null;
    this.#heldFor = null;
    this.#lines.length = 0;
    this.#id = newRowId();
    this.#fullInvoiceOrderId = undefined;
    this.#label = undefined;
    this.#dining = this.#startingDining;
    this.#diningChosen = false;
    this.#kitchenNote = null;
    this.#savedKitchenNote = null;
    this.#kitchenNoteRevision = 0;
    this.#kitchenNoteOwnerRevision = 0;
    this.#kitchenNoteScopeKey = undefined;
    this.#invalidatePricing();
    this.#boxTotal = undefined;
    this.#persisted = false;
    this.#dirty = false;
    this.#revision = 0;
    this.emit("changed");
  }

  /** A saved line's id survives replacement even when its quantity or being kept separate prevents
   * merging. */
  loadFrom(
    id: string,
    lines: OrderLine[],
    label?: string,
    revision = 0,
    kitchenNote?: {
      note: string | null;
      revision: number;
      scopeKey: string;
      ownerRevision?: number;
    },
    dining?: Dining,
  ): void {
    const last = id === this.#id ? this.lastAdded : undefined;
    this.#lastAdded = last === undefined ? undefined : reloadedLine(last, this.#lines, lines);
    this.#id = id;
    this.#fullInvoiceOrderId = undefined;
    this.#revision = revision;
    this.#boxTotal = undefined;
    this.#lines.length = 0;
    this.#lines.push(...lines);
    this.#label = label;
    if (dining !== undefined) this.#dining = dining;
    this.#diningChosen = false;
    this.#kitchenNote = kitchenNote?.note ?? null;
    this.#savedKitchenNote = this.#kitchenNote;
    this.#kitchenNoteRevision = kitchenNote?.revision ?? 0;
    this.#kitchenNoteOwnerRevision = kitchenNote?.ownerRevision ?? revision;
    this.#kitchenNoteScopeKey = kitchenNote?.scopeKey;
    this.#invalidatePricing();
    this.#persisted = true;
    this.#dirty = false;
    this.#editLock = null;
    this.#heldFor = null;
    this.#loadGeneration++;
    this.emit("changed");
  }

  subscribe(listener: WorkingOrderListener): () => void {
    return this.on("changed", listener);
  }

  /** Returns a disposer. */
  on(event: WorkingOrderEvent, listener: WorkingOrderListener): () => void {
    let set = this.#listeners.get(event);
    if (set === undefined) {
      set = new Set();
      this.#listeners.set(event, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  emit(event: WorkingOrderEvent, payload?: unknown): void {
    if (event === "changed") this.#dropSpentApproval();
    const set = this.#listeners.get(event);
    if (set === undefined) {
      return;
    }
    for (const listener of set) {
      listener(payload);
    }
  }
}
