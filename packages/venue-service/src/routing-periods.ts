import { asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { departments, menuPeriods, products, type Transaction } from "@waitron/db";
import { loadSectionGraph, reachableFrom, reachableProducts } from "@waitron/menu";
import type { OnlineMenu, ZoneMenu } from "./menu-timetable-types.js";
import type { RoutingPeriod } from "./routing-types.js";
import { readDepartmentSeasonWeeks } from "./season-weeks.js";
import { rangeSpan } from "./service-day.js";

type PeriodRow = Omit<RoutingPeriod, "productIds" | "departmentInactive"> & {
  menuId: string;
  staffMenuIds: readonly string[];
  zoneMenus: readonly ZoneMenu[];
  onlineMenu: OnlineMenu;
  departmentActive: boolean;
};

/** The venue's periods, or only those of `ids`. */
export async function readPeriods(tx: Transaction, ids?: readonly string[]): Promise<PeriodRow[]> {
  if (ids?.length === 0) return [];
  return tx
    .select({
      id: menuPeriods.id,
      departmentId: menuPeriods.departmentId,
      departmentName: departments.name,
      departmentActive: departments.active,
      name: menuPeriods.name,
      colour: menuPeriods.colour,
      menuId: menuPeriods.menuId,
      staffMenuIds: menuPeriods.staffMenuIds,
      zoneMenus: menuPeriods.zoneMenus,
      onlineMenu: menuPeriods.onlineMenu,
    })
    .from(menuPeriods)
    .innerJoin(departments, eq(departments.id, menuPeriods.departmentId))
    .where(ids === undefined ? undefined : inArray(menuPeriods.id, [...ids]));
}

/**
 * Routing names variants by their parent’s id.
 */
export async function periodProductIds(
  tx: Transaction,
  periods: readonly {
    id: string;
    menuId: string;
    staffMenuIds: readonly string[];
    zoneMenus?: readonly ZoneMenu[];
    onlineMenu?: OnlineMenu;
  }[],
): Promise<Map<string, string[]>> {
  const found = new Map<string, string[]>();
  if (periods.length === 0) return found;
  const menusOf = new Map(
    periods.map(({ id, menuId, staffMenuIds, zoneMenus, onlineMenu }) => {
      const ids = new Set([menuId, ...staffMenuIds]);
      for (const choice of zoneMenus ?? []) ids.add(choice.menuId);
      if (onlineMenu?.menuId) ids.add(onlineMenu.menuId);
      return [id, ids] as const;
    }),
  );
  const graph = await loadSectionGraph(tx);
  const rootOf = new Map(graph.roots().map((root) => [root.menuId, root.sectionId]));
  const parentOf = new Map(
    (
      await tx
        .select({ id: products.id, parentId: products.parentId })
        .from(products)
        .where(isNotNull(products.parentId))
    ).map((row) => [row.id, row.parentId!]),
  );
  const reached = new Map<string, string[]>();
  for (const [periodId, menuIds] of menusOf) {
    const ids = new Set<string>();
    for (const menuId of menuIds) {
      const root = rootOf.get(menuId);
      if (root === undefined) continue;
      let products = reached.get(root);
      if (products === undefined) {
        const direct = reachableFrom(graph, root);
        products = direct.products;
        const setMenus = new Set(
          [...direct.sections, root].flatMap((sectionId) =>
            graph
              .children(sectionId)
              .flatMap(({ ref }) =>
                ref.kind === "set_menu" && graph.menu(ref.menuId)?.active ? [ref.menuId] : [],
              ),
          ),
        );
        for (const setMenuId of setMenus) {
          const setRoot = rootOf.get(setMenuId);
          if (setRoot !== undefined) products.push(...reachableProducts(graph, setRoot));
        }
        reached.set(root, products);
      }
      for (const productId of products) ids.add(parentOf.get(productId) ?? productId);
    }
    found.set(periodId, [...ids]);
  }
  return found;
}

/** The venue's periods with their products, in `inPeriodOrder`. */
export async function readRoutingPeriods(
  tx: Transaction,
  dayCutover: string,
): Promise<RoutingPeriod[]> {
  const periods = await readPeriods(tx);
  const productIds = await periodProductIds(tx, periods);
  return (await inPeriodOrder(tx, periods, dayCutover)).map(
    ({ id, departmentId, departmentName, departmentActive, name, colour }) => ({
      id,
      departmentId,
      departmentName,
      ...(departmentActive ? {} : { departmentInactive: true as const }),
      name,
      colour,
      productIds: productIds.get(id)!,
    }),
  );
}

/**
 * Departments default first, then by name; within one, by each period's earliest start in any
 * season's week, Monday first and each day from the changeover, a period the week never places last,
 * then by name.
 */
export async function inPeriodOrder<T extends { id: string; departmentId: string; name: string }>(
  tx: Transaction,
  periods: readonly T[],
  dayCutover: string,
): Promise<T[]> {
  const departmentRows = await tx
    .select({ id: departments.id })
    .from(departments)
    .orderBy(desc(departments.isDefault), asc(departments.name), asc(departments.id));
  const departmentOrder = new Map(departmentRows.map((row, index) => [row.id, index]));
  const weeks = await readDepartmentSeasonWeeks(tx, undefined, dayCutover);
  const firstStart = new Map<string, number>();
  for (const seasonWeeks of weeks.values())
    for (const week of seasonWeeks.values())
      week.forEach((ranges, weekday) => {
        for (const range of ranges) {
          const span = rangeSpan(range, dayCutover.slice(0, 5));
          const start = ((weekday + 6) % 7) * 1440 + span.start;
          firstStart.set(range.periodId, Math.min(start, firstStart.get(range.periodId) ?? start));
        }
      });
  const startOf = (id: string) => firstStart.get(id) ?? Number.POSITIVE_INFINITY;
  return [...periods].sort(
    (a, b) =>
      departmentOrder.get(a.departmentId)! - departmentOrder.get(b.departmentId)! ||
      startOf(a.id) - startOf(b.id) ||
      // A department's period names are unique (`menu_periods_department_name_key`).
      a.name.localeCompare(b.name),
  );
}
