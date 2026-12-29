import { customerOrderPath } from "@waitron/shared";
import type { CustomerMenuSnapshot } from "@waitron/customer-menu/snapshot";
import type { collectionLive } from "./customer-menu-public-view.js";

export type CollectionLive = Exclude<
  Awaited<ReturnType<ReturnType<typeof collectionLive>>>,
  unknown[]
>;

export function collectionDestination(
  page: { address?: string; language?: string },
  live: CollectionLive | undefined,
  departments: CollectionLive[],
) {
  if (!live && page.address) return { canonical: "/_order/collect", selected: undefined };
  if (!live || !live.languages.includes(page.language ?? live.defaultLanguage)) return;
  const selected = departments.length
    ? departments.find((item) => item.departmentAddress === page.address && page.address)
    : !page.address || live.departmentAddress === page.address
      ? live
      : undefined;
  return {
    selected,
    canonical: customerOrderPath(
      live.defaultLanguage,
      page.language,
      departments.length && !selected ? undefined : page.address,
    ),
  };
}

function timing(live?: CollectionLive) {
  return {
    ordering: live?.ordering,
    readyAt: live?.now?.readyAt,
    firstTime: live?.now ? undefined : live?.times?.[0]?.at,
    at: live?.at,
    timeZone: live?.timeZone,
  };
}

export function frontSnapshot(
  live: CollectionLive | undefined,
  language: string,
  entries: CustomerMenuSnapshot[],
  name: string,
  address: string | null,
  cloudOrigin?: string,
  departments: CollectionLive[] = [],
  collectionOnly = false,
) {
  const first = entries[0]!;
  const choices = collectionOnly && live && !departments.length ? [live] : departments;
  return {
    language,
    defaultLanguage: live?.defaultLanguage ?? first.defaultLanguage,
    languages: live?.languages ?? first.menu.languages,
    name: live?.venue.name ?? name,
    address: live ? live.venue.address : address,
    ...timing(live),
    collectionOnly: collectionOnly || undefined,
    departments: choices.length
      ? choices.map((item) => ({
          departmentAddress: item.departmentAddress,
          departmentName: item.departmentName,
          ...timing(item),
        }))
      : undefined,
    menus: entries
      .map(({ address, menu }) => ({ address, name: menu.name }))
      .sort((a, b) => a.name.localeCompare(b.name, language)),
    cloudOrigin,
  };
}
