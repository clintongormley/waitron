import type { CustomerMenuSnapshot } from "@waitron/customer-menu/snapshot";
import type { collectionLive } from "./customer-menu-public-view.js";

export type CollectionLive = Exclude<
  Awaited<ReturnType<ReturnType<typeof collectionLive>>>,
  unknown[]
>;

export function frontSnapshot(
  live: CollectionLive | undefined,
  language: string,
  entries: CustomerMenuSnapshot[],
  name: string,
  address: string | null,
  cloudOrigin?: string,
) {
  const first = entries[0]!;
  return {
    language,
    defaultLanguage: live?.defaultLanguage ?? first.defaultLanguage,
    languages: live?.languages ?? first.menu.languages,
    name: live?.venue.name ?? name,
    address: live ? live.venue.address : address,
    ordering: live?.ordering,
    readyAt: live?.now?.readyAt,
    firstTime: live?.now ? undefined : live?.times?.[0]?.at,
    at: live?.at,
    timeZone: live?.timeZone,
    menus: entries
      .map(({ address, menu }) => ({ address, name: menu.name }))
      .sort((a, b) => a.name.localeCompare(b.name, language)),
    cloudOrigin,
  };
}
