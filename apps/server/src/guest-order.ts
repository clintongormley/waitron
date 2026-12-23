import { refuseOverSimplifiedLimit } from "@waitron/core";
import { groupCollectionPrices } from "./collection-grouping.js";
import { newId, type Database, type Transaction } from "@waitron/db";
import { readExtraSelections, readOptionSelections } from "@waitron/menu";
import { takesExtras } from "@waitron/menu/src/unit-extras.js";
import { AppError, centsToDecimal, fitSetMenus, setMenuOfferOf } from "@waitron/shared";
import { bodyId, invalid, nullOrUuid, object } from "./menu-request-fields.js";
import { VENUE_SERVICE } from "./modules.js";
import { SET_MENU_DRAFT_LINE } from "./set-menu-bill.js";
import type { TradingContext } from "./trading-context.js";
import type { ParkOrderRequest } from "./working-order-open.js";
import { routingOnce, type PricingRouting } from "./working-order-kitchen-fire.js";
import { priceOrderLines } from "./working-order-pricing.js";

export function only(row: Record<string, unknown>, fields: string[]) {
  for (const name of Object.keys(row)) if (!fields.includes(name)) invalid(name);
}
const pickFields = ["menuItemId", "variantId", "options", "extras"];
function pick(row: Record<string, unknown>) {
  return {
    menuItemId: bodyId(row.menuItemId, "menuItemId"),
    variantId: nullOrUuid(row.variantId, "variantId") ?? undefined,
    options: readOptionSelections(row.options),
    extras: readExtraSelections(row.extras),
  };
}

/** The scope every guest's send is looked up and recorded under; it names no real bill. */
export const GUEST_ORDER_SCOPE = {
  kind: "bill",
  workingOrderId: "00000000-0000-8000-8000-000000000001",
} as const;

export function guestBasket(value: unknown) {
  const body = object(value, "basket");
  only(body, ["menuVersionId", "dishes", "expectedTotal"]);
  const menuVersionId = bodyId(body.menuVersionId, "menuVersionId");
  const { expectedTotal, dishes } = body;
  if (typeof expectedTotal !== "string" || !/^\d+\.\d{2}$/.test(expectedTotal))
    invalid("expectedTotal");
  if (!Array.isArray(dishes) || !dishes.length || dishes.length > 50) invalid("dishes");
  const keys = new Set<string>();
  let count = 0;
  const lines = dishes.map((value) => {
    const row = object(value, "dish");
    const { key, quantity, picks } = row;
    if (typeof key !== "string" || !key.length || key.length > 16 || keys.has(key)) invalid("key");
    keys.add(key);
    if (row.kind === "dish") {
      only(row, ["kind", "key", "quantity", ...pickFields]);
      if (
        typeof quantity !== "number" ||
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        quantity > 50
      )
        invalid("quantity");
      count++;
      return { key, quantity, setMenuId: null, picks: [pick(row)] };
    }
    if (row.kind !== "set_menu") invalid("kind");
    only(row, ["kind", "key", "setMenuId", "picks"]);
    if (!Array.isArray(picks) || !picks.length || picks.length > 200) invalid("picks");
    count += picks.length;
    return {
      key,
      quantity: 1,
      setMenuId: bodyId(row.setMenuId, "setMenuId"),
      picks: picks.map((value) => {
        const row = object(value, "pick");
        only(row, pickFields);
        return pick(row);
      }),
    };
  });
  if (count > 200) invalid("dishes");
  return { menuVersionId, expectedTotal, lines };
}

export function refused(
  what: "time_closed" | "not_on_menu" | "choice" | "sold_out",
  key: string | null = null,
) {
  return { total: "0.00", lines: [], differences: [{ key, what, now: null }], warnings: [] };
}

export async function checkGuestBasket(
  db: Database,
  cfg: TradingContext,
  zoneId: string,
  value: unknown,
  time?: Date,
) {
  const input = guestBasket(value);
  return db.withReadTransaction(async (tx) => {
    const at = time ?? new Date();
    const menuId = await VENUE_SERVICE.resolveZoneMainMenu(tx, zoneId, at);
    if (menuId === null) return refused("time_closed");
    const offers = await VENUE_SERVICE.listZoneOffers(tx, zoneId, { at });
    return (await quoteGuestBasket(tx, cfg, zoneId, input, menuId, offers, routingOnce(tx, at)))
      .quote;
  });
}

export async function quoteGuestBasket(
  tx: Transaction,
  cfg: TradingContext,
  zoneId: string,
  input: ReturnType<typeof guestBasket>,
  menuId: string,
  offers: Awaited<ReturnType<typeof VENUE_SERVICE.listZoneOffers>>,
  routing: PricingRouting,
  collection = false,
) {
  const { menuVersionId, expectedTotal, lines } = input;
  const basketLines: ParkOrderRequest["lines"] = [];
  if (!offers.menus.some((m) => m.id === menuId && m.versionId === menuVersionId))
    return { quote: refused("not_on_menu"), requested: [] };

  async function price(
    lines: typeof input.lines,
    requested: ParkOrderRequest["lines"] = [],
    fullCollection = false,
  ) {
    const amounts = lines.map(() => 0);
    const parents: number[] = [];
    for (const [i, { key, quantity, setMenuId, picks }] of lines.entries()) {
      const copy = offers.setMenus.find(
        (m) => m.menuId === setMenuId && m.versionIds.includes(menuVersionId),
      );
      const dishes = [];
      for (const p of picks) {
        const offer =
          setMenuId === null
            ? offers.offers.find((o) => o.menuId === menuId && o.id === p.menuItemId)
            : copy?.offers.find((o) => o.id === p.menuItemId);
        if (
          !offer ||
          offer.ordering === "staff_only" ||
          (!copy && offer.ordering === "not_sold_separately")
        )
          return refused(copy ? "choice" : "not_on_menu", key);
        if (!offer.available) return refused("sold_out", key);
        const variant = offer.variants.find((v) => v.id === p.variantId);
        if (variant?.available === false) return refused("sold_out", key);
        if ((offer.variants.length > 0 || p.variantId !== undefined) && !variant)
          return refused("choice", key);
        if (!takesExtras(variant?.unit ?? offer.unit)) return refused("choice", key);
        for (const { listId, picks } of p.extras) {
          const list = offer.offeredModifiers.find((entry) => entry.id === listId);
          if (list?.kind !== "extras") continue;
          for (const { productId } of picks) {
            if (list.items.find((item) => item.productId === productId)?.available === false)
              return refused("sold_out", key);
          }
        }
        dishes.push({
          id: String(dishes.length),
          productId: offer.productId,
          variantId: p.variantId ?? null,
          pinnedTo: null,
        });
        parents.push(i);
        requested.push({
          ...p,
          quantity: String(quantity),
          menuVersionId,
          ...(setMenuId !== null && {
            [SET_MENU_DRAFT_LINE]: { position: requested.length, setMenuId },
          }),
        });
      }
      if (copy) {
        const offer = setMenuOfferOf(copy);
        if (offer.lines.reduce((n, line) => n + line.count, 0) !== picks.length)
          return refused("choice", key);
        const fit = fitSetMenus({
          offers: [offer],
          setMenus: [{ id: key, fixedOfferId: offer.id }],
          dishes,
          previous: null,
        });
        if (fit.kind !== "fitted") return refused("choice", key);
        amounts[i] = fit.totalCents;
      }
    }
    try {
      const billId = newId();
      const priced = await priceOrderLines(
        tx,
        cfg,
        billId,
        requested,
        zoneId,
        offers,
        "refuse",
        "added",
        undefined,
        routing,
      );
      let parent = -1;
      for (const row of priced.lineRows) {
        if (row.parentLineId === null) parent++;
        const i = parents[parent]!;
        if (row.parentLineId !== null || lines[i]!.setMenuId === null)
          amounts[i] = amounts[i]! + row.lineTotal;
      }
      if (fullCollection) await groupCollectionPrices(tx, billId, priced, parents, amounts);
    } catch (error) {
      if (error instanceof AppError) {
        const { menuItemId, menuItemIds, productId, optionListId, extraListId } = error.params;
        const matching = lines.filter(({ picks }) =>
          picks.some(
            (p) =>
              p.menuItemId === menuItemId ||
              (Array.isArray(menuItemIds) && menuItemIds.includes(p.menuItemId)) ||
              p.options.some((o) => o.listId === optionListId) ||
              p.extras.some(
                (e) =>
                  e.listId === extraListId || e.picks.some((item) => item.productId === productId),
              ),
          ),
        );
        const key =
          matching.length === 1 ? matching[0]!.key : lines.length === 1 ? lines[0]!.key : null;
        if (error.code === "service_zone.closed" || error.code === "menu_period.not_running")
          return refused("time_closed");
        if (error.code === "menu_period.ended" || error.code === "menu_period.last_orders") {
          if (!matching.length) return refused("choice");
          return {
            ...refused("time_closed"),
            differences: matching.map(({ key }) => ({
              key,
              what: "time_closed" as const,
              now: null,
            })),
          };
        }
        if (error.code === "product.unavailable") return refused("sold_out", key);
        if (
          error.code === "product.variant_required" ||
          error.code.startsWith("options.") ||
          error.code.startsWith("extras.")
        )
          return refused("choice", key);
      }
      throw error;
    }
    const total = centsToDecimal(amounts.reduce((sum, n) => sum + n, 0));
    if (fullCollection) refuseOverSimplifiedLimit(cfg.simplifiedInvoiceLimit, total);
    return {
      total,
      lines: lines.map(({ key }, i) => ({ key, price: centsToDecimal(amounts[i]!) })),
      differences:
        total === expectedTotal ? [] : [{ key: null, what: "price" as const, now: total }],
      warnings: [],
    };
  }

  const quote = await price(lines, basketLines, collection);
  if (!collection || !quote.differences.some((d) => d.what !== "price"))
    return { quote, requested: basketLines };

  const differences: ReturnType<typeof refused>["differences"] = [];
  let remaining = lines;
  let result: Awaited<ReturnType<typeof price>> = quote;
  while (remaining.length) {
    const refusals = (from: typeof result) => from.differences.filter((d) => d.what !== "price");
    let refusedLines = refusals(result);
    if (!refusedLines.length) break;
    if (remaining.length > 1 && refusedLines.some((d) => d.key === null)) {
      // A shared option or product can leave the refusal without a line key.
      const each: typeof refusedLines = [];
      for (const line of remaining) each.push(...refusals(await price([line])));
      if (each.length) refusedLines = each;
    }
    differences.push(...refusedLines);
    const keys = new Set(refusedLines.map((d) => d.key));
    remaining = remaining.filter((line) => !keys.has(line.key));
    if (remaining.length < 1 || keys.has(null)) break;
    result = await price(remaining, [], true);
  }
  return { quote: { ...result, differences }, requested: [] };
}
