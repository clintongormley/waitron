// The deep menu import keeps the browser out of the database operations exported by its barrel.
import { assertQuantityPrecision } from "@waitron/menu/src/unit-validation.js";
import type { OptionSelection, OptionSnapshot } from "@waitron/shared";
import type { TillCourse } from "../api/device-session-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { CustomLine } from "../api/order-types.js";
import type { HeldExtra } from "../api/orders-api.js";
import { productUnit } from "../widgets/product-name.js";
import { orderLineMergeKey } from "./draft-lines.js";
import type { Place } from "./draft-place.js";
import { deriveOptionSelections } from "./held-options.js";
import type { EndedPeriod } from "./late-send.js";
import type { BlockReason } from "./menu-refresh.js";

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
  /** Read when a line is created. */
  note?: string;
}

export interface OrderLine {
  placementReview?: {
    place: string;
    zone: string;
    setPrice?: { name: string; now: string; before?: string };
    before?: OrderLine;
  };
  counterAddition?: true;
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
  /** The period that ended earlier today on this unsent line's menu, with no orderable menu selling
   * the dish; or, with `station` set, the period whose station has stopped taking the dish. Display
   * only; never sent. */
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

/** Refuses a quantity the product's unit cannot take. */
export function newLine(
  product: TillProduct,
  quantity: string,
  selection?: LineSelection,
): OrderLine {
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
export function copyLine(line: OrderLine): OrderLine {
  const copy: OrderLine = { ...line };
  if (line.extras !== undefined) copy.extras = line.extras.map((extra) => ({ ...extra }));
  if (line.options !== undefined) copy.options = line.options.map((answer) => ({ ...answer }));
  if (line.optionSnapshots !== undefined)
    copy.optionSnapshots = line.optionSnapshots.map((snapshot) => ({ ...snapshot }));
  return copy;
}

/** `added`'s key is taken once, and only once a kept line
 * has a key to compare it with. */
export function mergeTarget(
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
export function reloadedLine(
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
export function withVariantOf(line: OrderLine, product: TillProduct | undefined): TillProduct {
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

export function replaceLineSelection(line: OrderLine, selection: LineSelection): void {
  const kept = extrasKeptForWithdrawnChoice(line, selection.options ?? []);
  delete line.extras;
  delete line.notOfferedExtras;
  delete line.options;
  delete line.optionSnapshots;
  applySelection(line, selection);
  if (kept?.length) line.notOfferedExtras = kept;
}
