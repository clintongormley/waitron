import type { Decimal, PendingDiscountView } from "@waitron/shared";
import { html, nothing } from "lit";
import type { TabLine } from "../api/kitchen-api.js";
import { fill, t } from "../i18n/t.js";
import type { AdjustDetail } from "../screens/till-table-order-screen.js";
import { lineAdjustTarget, rowAdjustTarget } from "../state/adjust-target.js";
import { discountsTakeTarget, discountsTakeWhole } from "../state/discounted-whole.js";
import type { OrderLine, SelectedExtra } from "../state/working-order.js";
import type { AdjustKind, AdjustTarget } from "./adjustment-dialog.js";
import { dishesTarget, lineIdsOf, listedDishes } from "./basket-listed-lines.js";
import type { StoredLines } from "./basket.js";

/** Cancel on a dish the kitchen has, and Discount… on every dish, which covers its extras. */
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
  const target = () => dishesTarget(dishes, listing, name);
  const lineNos = new Set(dishes.map((dish) => dish.lineNo));
  const lineIds = listing.lines
    .filter((row) => lineNos.has(row.lineNo) || lineNos.has(row.parentLineNo ?? NaN))
    .map((row) => row.id);
  return adjustActions(
    basket,
    "line",
    String(index),
    name,
    target,
    !discountsTakeWhole(discounts, lineIds, target().total),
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

/** The same, on an extra, whole: on a row of several portions, that extra under every one.
 * Cancel only on a line of one while its dish is with the kitchen: the server cancels an extra
 * on its own only from its own line (`standInRow`, `apps/server/src/adjustments-apply.ts`). */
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
  discounts: readonly PendingDiscountView[],
) {
  const name = fill(t("table.extra_of"), { extra: extra.name, dish: dishName });
  const dishes = listedDishes(line, byId);
  if (dishes === null) return nothing;
  const target = (): AdjustTarget => {
    if (dishes.length === 1) return lineAdjustTarget(listedExtra, listing.lines, name);
    const across = rowAdjustTarget(dishes, listing.lines, name).extras!.find((one) =>
      one.lineIds!.includes(listedExtra.id),
    )!;
    return { ...across, name };
  };
  return adjustActions(
    basket,
    "extra",
    place,
    name,
    target,
    !discountsTakeTarget(discounts, target()),
    sent && dishes.length === 1,
    [listedExtra.id],
  );
}

function adjustActions(
  basket: EventTarget,
  row: "line" | "extra",
  place: string,
  name: string,
  target: () => AdjustTarget,
  discountable: boolean,
  sent: boolean,
  cancelIds: readonly string[],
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
            @click=${() => basket.dispatchEvent(new CustomEvent("move-station", { detail: { ...move, counter: true }, bubbles: true, composed: true }))}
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
            data-cancel-dish=${cancelIds.join(" ")}
            aria-label=${`${t("table.cancel_line")} · ${name}`}
            @click=${() => emitBasketAdjustment(basket, "cancel", target())}
          >
            ${t("table.cancel_line")}
          </wt-button>`
        : nothing
    }
    ${
      discountable
        ? html`<wt-button
            class="line-adjust"
            size="sm"
            variant="secondary"
            data-comp-line=${row === "line" ? place : nothing}
            data-comp-extra=${row === "extra" ? place : nothing}
            aria-label=${`${t("comp.title")} · ${name}`}
            @click=${() => emitBasketAdjustment(basket, "comp", target())}
          >
            ${t("comp.title")}
          </wt-button>`
        : nothing
    }
  </div>`;
}

export function basketBillAdjust(basket: EventTarget, total: Decimal) {
  return html`<div class="bill-adjust">
    <wt-button
      size="sm"
      variant="secondary"
      data-discount-bill
      @click=${() =>
        emitBasketAdjustment(basket, "discount", {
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

export function emitBasketAdjustment(
  basket: EventTarget,
  kind: AdjustKind,
  target: AdjustTarget,
): void {
  const detail: AdjustDetail = { kind, target, counter: true };
  basket.dispatchEvent(new CustomEvent("adjust", { detail, bubbles: true, composed: true }));
}
