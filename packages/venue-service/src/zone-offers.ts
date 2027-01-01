import type { Transaction } from "@waitron/db";
import { applyLiveFields, type MenuDocument, type ServedMenu } from "@waitron/menu";
import type { ZoneOffers } from "@waitron/module";
import type { DepartmentService } from "./menu-timetable-types.js";
import { servedDefault } from "./menu-timetable.js";
import {
  type PublishedSetMenu,
  type ServedSetMenu,
  type ServedSetMenuOffer,
} from "@waitron/shared";
import { markNewestOnSale, serveSetMenuCopy, setMenuCopyKey } from "./set-menu-copies.js";
export interface ServiceZoneOffers extends ZoneOffers {
  readonly menus: readonly (ServedMenu & {
    readonly audience: "customer" | "staff";
    readonly orderable: boolean;
    readonly endedPeriodName: string | null;
    readonly pricingMenuId?: string;
  })[];
}

export async function publishedOffers(
  tx: Transaction,
  published: readonly { menuId: string; versionId: string; document: MenuDocument }[],
  state: {
    closedOrder?: ZoneOffers["service"]["closedOrder"];
    service: DepartmentService;
    zoneOpen: boolean;
    closedZoneName: string | null;
  } | null,
  membership?: readonly { menuId: string; periodId: string; audience: "customer" | "staff" }[],
  menuItemIds?: Set<string>,
): Promise<ServiceZoneOffers> {
  const service = state?.service ?? null;
  const defaultMenuId = service?.open
    ? servedDefault(
        service,
        published.map((menu) => menu.menuId),
      )
    : null;
  const ended = new Map(service?.endedMenus.map((menu) => [menu.menuId, menu]));
  const isOrderable = (menuId: string) =>
    service === null || service.orderableMenuIds.includes(menuId);
  const menus: ServiceZoneOffers["menus"] = published.map(({ menuId, versionId, document }) => ({
    id: menuId,
    name: document.menuName,
    isDefault: menuId === defaultMenuId,
    audience:
      membership === undefined
        ? "customer"
        : (membership.find((row) => row.menuId === menuId && row.periodId === service?.periodId) ??
            membership.find((row) => row.menuId === menuId))!.audience,
    orderable: isOrderable(menuId),
    endedPeriodName: ended.get(menuId)?.periodName ?? null,
    pricingMenuId:
      ended.get(menuId)?.sourceMenuIds[0] ??
      (service?.orderableMenuIds.includes(menuId)
        ? (service.customerMenuId ?? undefined)
        : undefined),
    versionId,
    structure: document.root,
    home: document.home,
  }));
  const copies = menuItemIds === undefined ? zoneSetMenuCopies(published, isOrderable) : new Map();
  const {
    offers: served,
    setMenuOffers,
    liveFields,
  } = await applyLiveFields(
    tx,
    published.map((menu) => menu.document),
    menuItemIds,
    [...copies.values()],
  );
  return {
    defaultMenuId,
    service: {
      ...(state?.closedOrder && { closedOrder: state.closedOrder }),
      open: service?.open ?? true,
      zoneOpen: state?.zoneOpen ?? true,
      periodName: service?.periodName ?? null,
      periodOccurrenceKey: service?.periodOccurrenceKey ?? null,
      nextPeriod: service?.nextPeriod ?? null,
      keepOpen: service?.keepOpen ?? null,
      closedZoneName: state?.closedZoneName ?? null,
    },
    menus,
    offers: published.flatMap((menu) => served.get(menu.menuId)!),
    setMenus: servedSetMenus(copies, setMenuOffers),
    liveFields,
  };
}

type ZoneSetMenuCopies = Map<
  string,
  {
    menuId: string;
    copy: PublishedSetMenu;
    versions: { versionId: string; document: MenuDocument }[];
    orderable: boolean;
  }
>;

export function zoneSetMenuCopies(
  published: readonly { menuId: string; versionId: string; document: MenuDocument }[],
  isOrderable: (menuId: string) => boolean,
): ZoneSetMenuCopies {
  const copies: ZoneSetMenuCopies = new Map();
  for (const { menuId, document, versionId } of published) {
    const orderable = isOrderable(menuId);
    for (const [setMenuId, copy] of Object.entries(document.setMenus ?? {})) {
      const key = setMenuCopyKey(setMenuId, copy);
      const previous = copies.get(key);
      if (previous === undefined) {
        copies.set(key, {
          menuId: setMenuId,
          copy,
          versions: [{ versionId, document }],
          orderable,
        });
      } else {
        previous.versions.push({ versionId, document });
        previous.orderable ||= orderable;
      }
    }
  }
  return copies;
}

export function servedSetMenus(
  copies: ZoneSetMenuCopies,
  setMenuOffers: Map<PublishedSetMenu, ServedSetMenuOffer[]>,
): ServedSetMenu[] {
  return markNewestOnSale(
    [...copies].map(([key, { menuId, copy, versions, orderable }]) => ({
      ...serveSetMenuCopy(key, menuId, copy, setMenuOffers.get(copy)!),
      versionIds: versions.map(({ versionId }) => versionId).sort(),
      orderable,
    })),
  );
}
