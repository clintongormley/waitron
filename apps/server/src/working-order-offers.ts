import type { Transaction } from "@waitron/db";
import { menusOfVersions } from "@waitron/menu";
import type { ZoneMenuOffer, ZoneOffers } from "@waitron/module";
import { AppError, isUuid } from "@waitron/shared";
import { mainMenuOffers } from "@waitron/venue-service";
import { VENUE_SERVICE } from "./modules.js";
import { SET_MENU_DRAFT_LINE, type SetMenuDraftLine } from "./set-menu-bill.js";

export async function readBasketOffers(
  tx: Transaction,
  workingOrderId: string,
  zoneId: string | undefined,
  lines: readonly { menuVersionId?: unknown; [SET_MENU_DRAFT_LINE]?: SetMenuDraftLine }[],
  menuItemIds: readonly unknown[],
): Promise<ZoneOffers> {
  if (zoneId === undefined) {
    throw new AppError("order.service_context_missing", { workingOrderId });
  }
  const versionIds = new Set<string>();
  for (const { menuVersionId, [SET_MENU_DRAFT_LINE]: draft } of lines) {
    if (menuVersionId === undefined || draft !== undefined) continue;
    if (typeof menuVersionId !== "string" || !isUuid(menuVersionId)) {
      throw new AppError("management.request_invalid", { field: "menuVersionId" });
    }
    versionIds.add(menuVersionId.toLowerCase());
  }
  const named = menuItemIds.filter((id): id is string => typeof id === "string");
  const offers = await VENUE_SERVICE.listZoneOffers(tx, zoneId, {
    menuItemIds: named,
    includeProductMatches: true,
    withDefault: false,
  });
  const live = new Set(offers.menus.map((menu) => menu.versionId));
  const stale = [...versionIds].filter((versionId) => !live.has(versionId));
  if (stale.length === 0) return offers;
  // Only a refusal is left: its details name each stale version's menu, which is looked up here.
  const menus = await menusOfVersions(tx, stale);
  if (menus.size < stale.length) {
    throw new AppError("management.request_invalid", { field: "menuVersionId" });
  }
  return VENUE_SERVICE.listZoneOffers(tx, zoneId, {
    asserted: [...menus].map(([versionId, menuId]) => ({ menuId, versionId })),
    menuItemIds: named,
    includeProductMatches: true,
    withDefault: false,
  });
}

export function basketPriceOffer(offers: ZoneOffers, versions: ReadonlyMap<string, string>) {
  const mainOffer = mainMenuOffers(offers.offers);
  return (
    main: string | null,
    original: ZoneMenuOffer,
    variantId: string | null,
    versioned: boolean,
  ) => {
    const offer = mainOffer(main, original, variantId);
    if (versioned && offer.id !== original.id)
      throw new AppError("menu.version_changed", {
        menus: [{ menuId: offer.menuId, liveVersionId: versions.get(offer.menuId)! }],
      });
    return offer;
  };
}
