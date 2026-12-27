import type { CustomerMenuSnapshot } from "@waitron/customer-menu/snapshot";
import type { collectionLive } from "./customer-menu-public-view.js";

export type CollectionLive = Awaited<ReturnType<ReturnType<typeof collectionLive>>>;

export function frontSnapshot(
  live: CollectionLive,
  language: string,
  entries: CustomerMenuSnapshot[],
  cloudOrigin?: string,
) {
  const { defaultLanguage, languages, venue, ordering, now, at, timeZone } = live;
  return {
    language,
    defaultLanguage,
    languages,
    name: venue.name,
    address: venue.address,
    ordering,
    readyAt: now?.readyAt,
    at,
    timeZone,
    menus: entries.map(({ address, menu }) => ({ address, name: menu.name })),
    cloudOrigin,
  };
}
