import { grossOf } from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import { lineAdjustTarget, rowAdjustTarget } from "../state/adjust-target.js";
import { t } from "../i18n/t.js";
import { dishGross, extraGross, lineGross } from "../state/order-line.js";
import { cancelledFree, partlyActive } from "../state/sent-panel.js";
import type { CoursePrice } from "../state/table-set-menu-bill.js";
import type { OrderLine, SelectedExtra } from "../state/working-order.js";
import type { AdjustTarget } from "../state/adjust-target.js";
import type { StoredLines } from "./basket.js";
import { lineTotal } from "./price-was.js";

/** The stored dishes a basket line stands for: every member of a retrieved row of identical
 * portions, or its one dish. Null when the listing lacks one of them. */
export function listedDishes(
  line: OrderLine,
  byId: (id: string | undefined) => TabLine | undefined,
): TabLine[] | null {
  const ids = line.portionLineIds ?? [line.workingOrderLineId];
  const dishes = ids.map(byId);
  return dishes.every((dish) => dish !== undefined) ? dishes : null;
}

export const lineIdsOf = (dishes: readonly TabLine[]) =>
  dishes.length > 1 ? { lineIds: dishes.map((dish) => dish.id) } : {};

export function stationMove(line: OrderLine, listing: StoredLines | null, name: () => string) {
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
        name: name(),
        stationId: dishes[0]!.stationId,
        counter: true as const,
      }
    : null;
}

/** What a dish, or a row of portions alike, wholly cancelled says: "Cancelled, charged" while it, an
 * extra or its set menu is charged for, else "Cancelled". */
export function cancelledWords(
  line: OrderLine,
  listed: TabLine | undefined,
  coursePrice: CoursePrice | undefined,
): string | undefined {
  if (listed === undefined || partlyActive(listed)) return undefined;
  const inSetMenu = { has: () => coursePrice?.covered === true };
  return t(
    cancelledFree(listed.id, lineGross(line), inSetMenu)
      ? "station.notice.void"
      : "table.cancelled_charged",
  );
}

/** A row of several portions is cancelled as one target over all of them. */
export function dishesTarget(
  dishes: readonly TabLine[],
  listing: { lines: readonly TabLine[] },
  name: string,
): AdjustTarget {
  if (dishes.length === 1) return lineAdjustTarget(dishes[0]!, listing.lines, name);
  const row = rowAdjustTarget(dishes, listing.lines, name);
  delete row.extras;
  return row;
}

/** The dish's total, and before it the total at its listed price when an adjustment changed it. */
export function dishTotal(line: OrderLine, listed: TabLine | undefined, placedPrice?: string) {
  const now = placedPrice === undefined ? dishGross(line) : grossOf(placedPrice, line.quantity);
  const unit = listed?.listUnitPriceGross;
  return lineTotal(unit === undefined ? now : grossOf(unit, line.quantity), now);
}

export function extraTotal(line: OrderLine, extra: SelectedExtra, listed: TabLine | undefined) {
  const now = extraGross(line, extra);
  const unit = listed?.listUnitPriceGross;
  const before =
    unit === undefined ? now : extraGross(line, { price: unit, quantity: extra.quantity });
  return lineTotal(before, now, "option-total");
}

/** Whether `cancellingId`, the line a Cancel sheet is open for, is the basket line's dish, one of
 * its portions, or one of its listed `extras`. */
export function rowCancelling(
  cancellingId: string | undefined,
  line: OrderLine,
  extras: readonly TabLine[] | undefined,
): boolean {
  if (cancellingId === undefined) return false;
  return (
    (line.portionLineIds ?? [line.workingOrderLineId]).includes(cancellingId) ||
    !!extras?.some((row) => row.id === cancellingId)
  );
}
