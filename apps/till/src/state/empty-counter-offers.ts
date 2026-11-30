import type { ZoneOffers } from "../api/menu-api.js";

export function emptyCounterOffers(
  zoneOpen: boolean,
): Pick<ZoneOffers, "offers" | "menus" | "service"> {
  return {
    offers: [],
    menus: [],
    service: {
      open: false,
      zoneOpen,
      periodName: null,
      periodOccurrenceKey: null,
      keepOpen: null,
      closedZoneName: null,
    },
  };
}
