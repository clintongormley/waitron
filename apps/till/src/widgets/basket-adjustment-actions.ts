import { removeDish } from "./basket-dish-row.js";
import { type Decimal, type PendingDiscountView, formatMoney } from "@waitron/shared";
import { html, nothing } from "lit";
import { indexRecordedBasketLines } from "./basket-recorded-lines.js";
import { unsentNutrition } from "./unsent-nutrition.js";
import { lineProductName } from "./product-name.js";
import { offeredExtraNutrition } from "./draft-row.js";
import type { TabLine } from "../api/kitchen-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { AdjustDetail } from "../screens/till-table-order-screen.js";
import { lineAdjustTarget } from "../state/adjust-target.js";
import { discountTarget, heldLinesFree } from "../state/discounted-whole.js";
import type { OrderLine, SelectedExtra } from "../state/working-order.js";
import type { AdjustKind, AdjustTarget } from "../state/adjust-target.js";
import { dishesTarget, lineIdsOf, listedDishes } from "./basket-listed-lines.js";
import type { StoredLines, TillBasket } from "./basket.js";
import { CHOICES, dishSheetAction, type DishFactsView } from "./sent-dish-sheet.js";

export function roundCancellation(
  basket: TillBasket,
  line: OrderLine,
  index: number,
  listing: StoredLines,
  busy: boolean,
) {
  const dishes = listedDishes(line, (id) => listing.lines.find((row) => row.id === id));
  if (!dishes) return undefined;
  const name = lineProductName(line.product);
  const target = () => dishesTarget(dishes, listing, name);
  return {
    remove: removeDish(name, () => emitBasketAdjustment(basket, "cancel", target()), busy),
    actions: adjustActions(
      basket,
      "line",
      String(index),
      name,
      target,
      null,
      true,
      dishes.map((dish) => dish.id),
      null,
      busy,
    ),
  };
}

/** Cancel on a dish the kitchen has, and Discount… on every dish, whose sheet also offers each of
 * its extras that still costs something and its discounts do not already take whole. */
export function basketLineActions(
  basket: EventTarget,
  name: string,
  byId: Parameters<typeof listedDishes>[1],
  lineDetails: boolean,
  line: OrderLine,
  index: number,
  listed: TabLine,
  sent: boolean,
  listing: StoredLines,
  discounts: readonly PendingDiscountView[],
) {
  const dishes = listedDishes(line, byId);
  if (dishes === null) return nothing;
  return adjustActions(
    basket,
    "line",
    String(index),
    name,
    () => dishesTarget(dishes, listing, name),
    heldLinesFree(dishes, listing.lines, discounts)
      ? null
      : () => dishDiscountTarget(dishes, listing, name, line, discounts),
    sent,
    dishes.map((dish) => dish.id),
    !lineDetails && sent && dishes.every((dish) => dish.movable)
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

function dishDiscountTarget(
  dishes: readonly TabLine[],
  listing: StoredLines,
  name: string,
  line: OrderLine,
  discounts: readonly PendingDiscountView[],
): AdjustTarget {
  const picks = [...(line.extras ?? []), ...(line.notOfferedExtras ?? [])];
  const ownName = (row: TabLine) =>
    picks.find((pick) => pick.productId === row.productId && pick.listId === row.listId)?.name ??
    row.name ??
    "";
  return discountTarget(
    dishes,
    listing.lines,
    name,
    (row) => fill(t("table.extra_of"), { extra: ownName(row), dish: name }),
    ownName,
    discounts,
  );
}

/** Cancel on an extra, whole, only on a line of one while its dish is with the kitchen: the server
 * cancels an extra on its own only from its own line (`oneRowOf`,
 * `apps/server/src/adjustment-rows.ts`). Its Discount is its dish's sheet's. */
export function basketExtraActions(
  basket: EventTarget,
  dishName: string,
  byId: Parameters<typeof listedDishes>[1],
  line: OrderLine,
  extra: SelectedExtra,
  place: string,
  listedExtra: TabLine,
  sent: boolean,
  listing: StoredLines,
) {
  const dishes = listedDishes(line, byId);
  if (dishes === null || !sent || dishes.length !== 1) return nothing;
  const name = fill(t("table.extra_of"), { extra: extra.name, dish: dishName });
  return adjustActions(
    basket,
    "extra",
    place,
    name,
    () => ({ ...lineAdjustTarget(listedExtra, listing.lines, name), dishLineId: dishes[0]!.id }),
    null,
    true,
    [listedExtra.id],
  );
}

/** A parked dish uses the menu's current declarations, even when its listing carries older ones. */
export function savedDishView(
  basket: EventTarget & Pick<TillBasket, "discounts" | "store">,
  line: OrderLine,
  listing: StoredLines,
  price: Decimal,
) {
  const rows = indexRecordedBasketLines(listing.lines);
  const dishes = listedDishes(line, (id) => (id === undefined ? undefined : rows.byId.get(id)));
  const listed = dishes?.[0];
  if (!listed || !dishes) return undefined;
  const name = lineProductName(line.product);
  const discounts = basket.discounts?.discounts ?? [];
  const { icon, words } = CHOICES.comp;
  const discount = heldLinesFree(dishes, listing.lines, discounts)
    ? nothing
    : html`<button
        type="button"
        data-row-choice
        data-sent-action
        data-comp-line=${basket.store.lines.indexOf(line)}
        aria-label=${`${t(words).replace(/…$/, "")} · ${name}`}
        @click=${() => emitBasketAdjustment(basket, "comp", dishDiscountTarget(dishes, listing, name, line, discounts))}
      >
        ${dishSheetAction(icon, t(words), true)}
      </button>`;
  return {
    row: {
      name,
      note: line.note ?? null,
      nutrition: unsentNutrition(line),
      countsWholePortions: listed.countsWholePortions,
      unitName: listed.unitName,
      extras: (line.extras ?? []).map((extra) => ({
        name: extra.name,
        perDish: extra.quantity,
        extra,
      })),
    },
    line: listed,
    extraLine: ({ extra }) => {
      const row = rows.extra(listed, extra);
      const own = offeredExtraNutrition(line, extra);
      return (
        row && {
          ...row,
          nutrition: own && {
            allergens: own.addAllergens,
            dietaryDeclarations: [...own.suitableFor],
          },
        }
      );
    },
    quantity: line.quantity,
    price: formatMoney(price, currentLocale()),
    discount,
  } satisfies DishFactsView<{ name: string; perDish: number; extra: SelectedExtra }> & {
    discount: typeof discount;
  };
}

function adjustActions(
  basket: EventTarget,
  row: "line" | "extra",
  place: string,
  name: string,
  target: () => AdjustTarget,
  discount: (() => AdjustTarget) | null,
  sent: boolean,
  lineIds: readonly string[],
  move: {
    workingOrderId: string;
    lineId: string;
    lineIds?: string[];
    name: string;
    stationId: string | null;
  } | null = null,
  disabled = false,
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
            @click=${() => basket.dispatchEvent(new CustomEvent("move-station", { detail: { ...move, counter: true }, bubbles: true, composed: true }))}
            >${t("table.move_station")}</wt-button
          >`
    }
    ${
      sent
        ? html`<wt-button
            class="line-cancel"
            ?disabled=${disabled}
            size="sm"
            variant="danger"
            data-cancel-line=${row === "line" ? place : nothing}
            data-cancel-extra=${row === "extra" ? place : nothing}
            data-cancel-dish=${lineIds.join(" ")}
            aria-label=${`${t("table.cancel_line")} · ${name}`}
            @click=${() => emitBasketAdjustment(basket, "cancel", target())}
          >
            ${t("table.cancel_line")}
          </wt-button>`
        : nothing
    }
    ${
      discount !== null
        ? html`<wt-button
            class="line-adjust"
            size="sm"
            variant="secondary"
            data-comp-line=${place}
            data-comp-dish=${lineIds.join(" ")}
            aria-label=${`${t("comp.title")} · ${name}`}
            @click=${() => emitBasketAdjustment(basket, "comp", discount())}
          >
            ${t("comp.title")}
          </wt-button>`
        : nothing
    }
  </div>`;
}

export function discountBill(basket: EventTarget, total: Decimal) {
  emitBasketAdjustment(basket, "discount", {
    lineId: null,
    name: t("adjust.whole_bill"),
    quantity: null,
    total,
    unitTotal: null,
  });
}

export function basketBillAdjust(basket: EventTarget, total: Decimal) {
  return html`<div class="bill-adjust">
    <wt-button
      size="sm"
      variant="secondary"
      data-discount-bill
      @click=${() => discountBill(basket, total)}
    >
      ${t("table.discount_bill")}
    </wt-button>
  </div>`;
}

export function emitBasketAdjustment(
  basket: EventTarget,
  kind: AdjustKind,
  target: AdjustTarget,
): void {
  const detail: AdjustDetail = { kind, target, counter: true };
  basket.dispatchEvent(new CustomEvent("adjust", { detail, bubbles: true, composed: true }));
}
