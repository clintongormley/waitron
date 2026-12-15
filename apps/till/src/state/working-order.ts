/**
 * The till's in-browser basket. It belongs to the TILL, not to a login session: only
 * {@link WorkingOrderStore.clear} empties it, so a shift change never loses a half-built order.
 * Widgets never hold references to one another; they coordinate through this store's events.
 *
 * The `@waitron/menu` imports are DEEP, bypassing the barrel, which re-exports `operations.ts`
 * and with it `@waitron/db` and Node builtins. A deep import is safe only while the module it reaches
 * pulls in nothing at runtime beyond `@waitron/shared` and its own siblings.
 */
import { addDecimal, compareDecimal, decimal, newRowId, sumDecimals } from "@waitron/shared";
import { assertQuantityPrecision } from "@waitron/menu/src/unit-validation.js";
import type { Decimal, Dining } from "@waitron/shared";
import { moveDraftCourse, type LayoutGroup } from "./draft-layout.js";
import { lineGross, takesExtras } from "./order-line.js";
import { editedOrderTotal, savedOrderTotal } from "./bill-total.js";
import { draftPortionKey } from "./draft-lines.js";
import { putBackLines, snapshotLines, type LinesSnapshot } from "./lines-snapshot.js";
import { refreshProductDeclarations, type BlockReason } from "./menu-refresh.js";
import { setMenuLineOf, type OwnSetMenuOffers } from "./set-menus.js";
import { endedPeriodEquals, type EndedPeriod } from "./late-send.js";
import type { LastOrders, LastOrdersEvent } from "./last-orders.js";
import type { TillCourse } from "../api/device-session-api.js";
import { menuOfferToTillProduct, type TillProduct, type ZoneDining } from "../api/menu-api.js";
import type { CustomItemApproval, CustomLine, KitchenNoteSnapshot } from "../api/order-types.js";
import { productUnit } from "../widgets/product-name.js";
import {
  copyLine,
  mergeTarget,
  newLine,
  reloadedLine,
  replaceLineSelection,
  withVariantOf,
  type LineSelection,
  type OrderLine,
} from "./working-order-lines.js";
import {
  lineCourseId,
  samePlace,
  type DraftPlacement,
  type Place,
  type placeFor,
} from "./draft-place.js";

export { extrasKeptForWithdrawnChoice } from "./working-order-lines.js";
export type {
  LineSelection,
  NotOfferedExtra,
  OrderLine,
  SelectedExtra,
} from "./working-order-lines.js";

/** `"product-selected"` is a widget-to-widget broadcast that does NOT mutate the basket.
 * `"refused"` reports an edit the basket refused, carrying {@link BasketRefusal}. `"last-orders"`:
 * {@link WorkingOrderStore.lastOrders} changed or a dish's mark or countdown moved. `"menu-state"`: a zone's poll,
 * carrying a `MenuStatePolled`. `"edited"`: the person changed a dish; it comes before that change's
 * `"changed"`, and never for what the till or the box does to the lines. */
export type WorkingOrderEvent =
  "changed" | "edited" | "product-selected" | "refused" | LastOrdersEvent;

export type BasketRefusal =
  | { code: "menu_period.not_running" }
  /** A raise of a line holding a not-offered pick that can be sent again, which the server would
   * price afresh and refuse with the same code. */
  | { code: "extras.invalid" };

export type WorkingOrderListener = (payload?: unknown) => void;

/** A basket held because its stored copy could not be read, or because a card reader has not
 * answered a payment of it. */
export type EditsHeldFor = "unread" | "card_unanswered";

export class WorkingOrderStore {
  protected placer?: (courseId: string | null, exceptIndex?: number) => ReturnType<typeof placeFor>;
  protected draftPlacement?: DraftPlacement;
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
  #savedSum?: Decimal;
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
  #dining: Dining = "eat_in";
  #diningStart: ZoneDining | null = null;
  /** Whether staff chose this unsaved draft's way, which a till-choice department keeps. */
  #diningChosen = false;
  canSelectProduct: ((product: TillProduct, setMenuId?: string) => boolean) | undefined;
  /** The shown screen's last orders for this order and bill, which mark its stopped dishes. */
  lastOrders?: LastOrders;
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
    this.#savedSum = this.#linesSum;
  }

  /** The lines' sum when they last matched the box's copy, as loaded, read back or saved; undefined
   * until a load, read-back or update sets it; a park sets none. */
  get savedSum(): Decimal | undefined {
    return this.#savedSum;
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
    this.#savedSum = this.#linesSum;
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
    return savedOrderTotal(this.#linesSum, this.#boxTotal, this);
  }

  /** {@link editedOrderTotal}: what the box would total this basket at if it were saved now. */
  get expectedTotal(): Decimal {
    return editedOrderTotal(this.#linesSum, this.#boxTotal, this);
  }

  get #linesSum(): Decimal {
    this.#total ??= sumDecimals(this.#lines.map((line) => lineGross(line)));
    return this.#total;
  }

  #invalidatePricing(): void {
    this.#total = null;
  }

  #markDirty(byPerson = true): void {
    this.#dirty = true;
    // A pick naming no list or product cannot be sent again, so the saved edit drops it.
    for (const line of this.#lines) {
      const named = line.notOfferedExtras?.filter(
        (extra) => extra.listId !== null && extra.productId !== null,
      );
      if (named?.length) line.notOfferedExtras = named;
      else delete line.notOfferedExtras;
    }
    if (byPerson) this.emit("edited");
  }

  appendLines(lines: readonly OrderLine[], placer?: DraftPlacement): void {
    if (this.#refusesEdits || lines.length === 0) return;
    const recheck = this.#placementAfterEdit(placer);
    this.#lines.push(...lines);
    recheck?.();
    this.#changedLines(false);
  }

  #placementAfterEdit(placer = this.draftPlacement): (() => void) | undefined {
    if (placer === undefined) return;
    const before = new Map(this.#lines.map((line) => [line, lineCourseId(line)]));
    return () => placer(before, this.#lines);
  }

  addProduct(product: TillProduct, quantity: string, selection?: LineSelection): void {
    if (this.#refusesEdits) return;
    if (this.#refusesSelection(product, selection?.setMenu?.id)) return;
    const line = newLine(product, quantity, selection);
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

  #changedLines(byPerson = true): void {
    this.#invalidatePricing();
    this.#markDirty(byPerson);
    this.emit("changed");
  }

  /** Validate the whole line before changing it, so a refused raise cannot save only its note. */
  setLineDetails(
    target: number | readonly OrderLine[],
    update: {
      quantity?: string;
      note: string;
      selection: LineSelection;
      product?: TillProduct;
      course?: { id: string | undefined; value: TillCourse | undefined };
    },
  ): boolean {
    if (this.#refusesEdits) return false;
    const lines = typeof target === "number" ? [this.#lines[target]] : target;
    if (lines.length === 0) return false;
    const edits: { line: OrderLine; candidate: OrderLine }[] = [];
    const note = update.note.trim();
    for (const line of lines) {
      if (line === undefined || !this.#lines.includes(line)) return false;
      const quantity = update.quantity ?? line.quantity;
      assertQuantityPrecision(quantity, productUnit(line.product).precision, { positive: true });
      const product = withVariantOf(line, update.product);
      if (
        (compareDecimal(decimal(quantity), decimal(line.quantity)) > 0 ||
          product !== line.product) &&
        this.#refusesRaise(line, product, line.setMenuId)
      )
        return false;
      const candidate: OrderLine = { ...line, product, quantity };
      replaceLineSelection(candidate, update.selection);
      if (note === "") delete candidate.note;
      else candidate.note = note;
      if (update.course !== undefined) {
        delete candidate.course;
        delete candidate.courseId;
        if (update.course.id !== undefined) candidate.courseId = update.course.id;
        if (update.course.value !== undefined) candidate.course = update.course.value;
      }
      edits.push({ line, candidate });
    }
    const recheck = this.#placementAfterEdit();
    for (const { line, candidate } of edits) {
      const courseBefore = lineCourseId(line);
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
        const placement = this.placer?.(lineCourseId(line), this.#lines.indexOf(line));
        if (placement !== undefined) {
          if (placement.shift !== undefined) this.#shiftSlots(placement.shift.from);
          line.place = { ...placement.place };
        }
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
    line.quantity = quantity;
    this.#invalidatePricing();
    this.#markDirty();
    this.emit("changed");
  }

  addPortionOf(line: OrderLine): void {
    if (this.#refusesEdits || this.#refusesRaise(line, line.product, line.setMenuId)) return;
    const index = this.#lines.indexOf(line);
    if (index < 0 || line.workingOrderLineId !== undefined) return;
    const portion = copyLine(line);
    delete portion.draftLineId;
    portion.quantity = "1";
    this.#lines.splice(index + 1, 0, portion);
    this.#changedLines();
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

  portionsOf(line: OrderLine): readonly OrderLine[] | undefined {
    return this.#splitFamilies.get(line);
  }

  splitFamily(line: OrderLine): readonly OrderLine[] | undefined {
    const family = this.portionsOf(line);
    if (family === undefined || Number(line.quantity) !== 1) return undefined;
    const key = draftPortionKey(line);
    if (key === null) return undefined;
    const matching = family.filter(
      (member) =>
        this.#lines.includes(member) &&
        Number(member.quantity) === 1 &&
        draftPortionKey(member) === key,
    );
    return matching.length > 1 ? matching : undefined;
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
    this.#leaveFamilies(family);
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

  moveSlot(layout: readonly LayoutGroup[], key: string, next: number): number | undefined {
    if (this.#refusesEdits) return;
    const slot = moveDraftCourse(this.#lines, layout, key, next);
    if (slot !== undefined) this.#changedLines();
    return slot;
  }

  #shiftSlots(from: number): void {
    for (const line of this.#lines) {
      if (line.place?.kind === "new" && line.place.slot >= from) {
        line.place = { ...line.place, slot: line.place.slot + 1 };
      }
    }
  }

  /** The till clears a station no longer listed; only the Counter's window clears one for a person. */
  setLineMakeAt(
    index: number,
    stationId: string | undefined,
    byPerson = stationId !== undefined,
  ): void {
    if (this.#refusesEdits) return;
    const line = this.#lines[index];
    if (line === undefined) return;
    if (stationId === undefined) delete line.makeAt;
    else line.makeAt = stationId;
    this.#markDirty(byPerson);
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
    this.#changedLines(false);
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
    return snapshotLines(this.#lines, this.#splitFamilies);
  }

  restoreLines(snapshot: LinesSnapshot): void {
    if (this.#refusesEdits) return;
    putBackLines(this.#lines, this.#splitFamilies, snapshot);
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
    this.#changedLines(false);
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
      if (endedPeriodEquals(line.endedPeriod, mark)) return;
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
    this.#savedSum = undefined;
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
    this.#revision = revision;
    this.#boxTotal = undefined;
    this.#lines.length = 0;
    this.#lines.push(...lines);
    this.#invalidatePricing();
    this.#savedSum = this.#linesSum;
    this.#label = label;
    if (dining !== undefined) this.#dining = dining;
    this.#diningChosen = false;
    this.#kitchenNote = kitchenNote?.note ?? null;
    this.#savedKitchenNote = this.#kitchenNote;
    this.#kitchenNoteRevision = kitchenNote?.revision ?? 0;
    this.#kitchenNoteOwnerRevision = kitchenNote?.ownerRevision ?? revision;
    this.#kitchenNoteScopeKey = kitchenNote?.scopeKey;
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
