import { asc, eq, inArray } from "drizzle-orm";
import { menus, menuReleases, type Transaction } from "@waitron/db";
import { directIncludedMenus, loadSectionGraph } from "@waitron/menu";
import { calendarDateKey } from "@waitron/shared";

export async function periodMenus(tx: Transaction, at: Date, timeZone: string | null) {
  const menuRows = await tx
    .select({ id: menus.id, name: menus.name, active: menus.active })
    .from(menus)
    .where(eq(menus.kind, "menu"))
    .orderBy(asc(menus.name), asc(menus.id));
  const graph = await loadSectionGraph(tx);
  const menuNames = new Map(menuRows.map((menu) => [menu.id, menu.name]));
  const releases = await tx
    .select({ id: menuReleases.menuId, state: menuReleases.state, start: menuReleases.activatesAt })
    .from(menuReleases)
    .where(inArray(menuReleases.state, ["live", "queued"]))
    .orderBy(asc(menuReleases.activatesAt));
  const withoutWarning = new Set<string>();
  const first = new Map<string, string>();
  for (const { id, state, start } of releases) {
    if (state === "live" || start <= at || timeZone === null) withoutWarning.add(id);
    else if (!first.has(id)) first.set(id, calendarDateKey(start, timeZone));
  }
  return menuRows.map((menu) => ({
    ...menu,
    ...(withoutWarning.has(menu.id) ? {} : { firstSaleDay: first.get(menu.id) ?? null }),
    includes: directIncludedMenus(graph, menu.id).map((id) => menuNames.get(id)!),
  }));
}
