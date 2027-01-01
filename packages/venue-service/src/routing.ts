import type { ExtraMakerOutcome, PreparationRoute } from "@waitron/module";
import type {
  GridCategory,
  GridProduct,
  GridRow,
  CellAddress,
  RoutingCell,
  RoutingDecision,
  RoutingModel,
  RoutingMove,
  RoutingRow,
  RoutingSelectionRules,
  SelectedCell,
} from "./routing-types.js";
export type {
  CellAddress,
  GridCategory,
  GridProduct,
  GridRow,
  RoutingCell,
  RoutingMove,
  ProductItemsRoutingPreview,
  RoutingChange,
  RoutingDecision,
  RoutingModel,
  RoutingPeriod,
  RoutingRow,
  RoutingSelectionRules,
  RoutingView,
  SelectedCell,
} from "./routing-types.js";

/** What a routing cell sends work to. */
export type RouteTarget = PreparationRoute; // { kind: "station"; stationId } | { kind: "no_preparation" }

export interface RoutingRules {
  /** At most one cell per coordinate; the list's order decides nothing. */
  readonly cells: readonly RoutingCell[];
  readonly parentOf: ReadonlyMap<string, string | null>; // categoryId → parent categoryId
  readonly activeStationIds: ReadonlySet<string>;
  readonly defaultStationId: string | null; // the active default, or null
  readonly timing: ReadonlyMap<string, StationTiming>;
  /** By cell key, then period id: what the cell sends work to while that period runs. */
  readonly cellPeriods?: ReadonlyMap<string, ReadonlyMap<string, RouteTarget>>;
  readonly zoneDepartment?: ReadonlyMap<string, string>; // zoneId → departmentId
}

export interface StationTiming {
  readonly today: "closed" | null;
  readonly todaySendsTo?: string | null;
}

export interface RoutingMoment {
  readonly weekday: number;
  readonly timeOfDay: string;
  readonly civilDate?: string;
  /** The running period by department id, null when none runs; absent: Any other time. */
  readonly periods?: ReadonlyMap<string, string | null>;
}

export type StationStatus =
  | { readonly open: true; readonly why: "default" | "open" }
  | { readonly open: false; readonly why: "switched_off" | "closed_by_hand" };

export interface ProductFacts {
  readonly productId: string;
  readonly routedProductId: string; // the parent's id for a variant, else productId
  readonly categoryId: string | null; // the EFFECTIVE category (a variant's is its parent's)
}

export interface FallbackStep {
  readonly stationId: string;
  readonly why: "switched_off" | "closed_by_hand";
}

export interface MakerChoice {
  readonly route: RouteTarget | null;
  readonly decidedBy: RoutingDecision | null;
  readonly fallbacks: readonly FallbackStep[];
  readonly noReplacement: boolean;
}

export function folderAncestors(
  parentOf: ReadonlyMap<string, string | null>,
  categoryId: string | null,
): string[] {
  const ancestors: string[] = [];
  const seen = new Set<string>();
  let current = categoryId;
  while (current !== null && !seen.has(current)) {
    seen.add(current);
    ancestors.push(current);
    current = parentOf.get(current) ?? null;
  }
  return ancestors;
}

/** The grid's `data-row` and `data-zone` attributes show these keys. */
export function rowKey(row: RoutingRow): string {
  return row.kind === "all"
    ? "all"
    : row.kind === "no_category"
      ? "no_category"
      : row.kind === "category"
        ? `c:${row.categoryId}`
        : `p:${row.productId}`;
}

export const zoneKey = (zoneId: string | null): string => zoneId ?? "every";

export const cellKey = ({ row, zoneId }: CellAddress): string =>
  `${rowKey(row)}|${zoneKey(zoneId)}`;

export function targetKey(target: RouteTarget | null): string {
  if (target === null) return "";
  return target.kind === "no_preparation" ? "no_preparation" : `station:${target.stationId}`;
}

export function groupRoutingMoves(moves: readonly RoutingMove[]): RoutingMove[][] {
  const groups = new Map<string, RoutingMove[]>();
  for (const move of moves) {
    if (move.periodIds !== null || move.dish) continue;
    const key = JSON.stringify([targetKey(move.from), targetKey(move.to)]);
    const group = groups.get(key);
    if (group) group.push(move);
    else groups.set(key, [move]);
  }
  return [...groups.values()];
}

export function parseTargetKey(key: string): RouteTarget | null {
  if (key === "") return null;
  if (key === "no_preparation") return { kind: "no_preparation" };
  if (key.startsWith("station:"))
    return { kind: "station", stationId: key.slice("station:".length) };
  throw new Error(`Not a route target key: ${key}`);
}

const cellIndexes = new WeakMap<readonly RoutingCell[], ReadonlyMap<string, RoutingCell>>();

/** Only a frozen list is cached: a cached index would go stale if the list changed. */
function cellIndex(cells: readonly RoutingCell[]): ReadonlyMap<string, RoutingCell> {
  const cached = cellIndexes.get(cells);
  if (cached !== undefined) return cached;
  const index = new Map(cells.map((cell) => [cellKey(cell), cell]));
  if (Object.isFrozen(cells)) cellIndexes.set(cells, index);
  return index;
}

/**
 * Row order decides before zone: the product, its category, each parent (or No category when the
 * effective category is null), All categories, and within each row its zone cell before Every
 * zone. All categories × Every zone is the implicit default station, never a stored cell. A
 * product row's `categoryId` is its effective category. `skipOwn` ignores the cell at exactly the
 * asked coordinate: what that coordinate shows with no setting of its own. The chosen cell's line
 * for the period running in the zone's department, if it has one, replaces the cell's own target.
 */
export function selectRoutingCell(
  rules: RoutingSelectionRules,
  row: RoutingRow,
  zoneId: string | null,
  categoryId: string | null = null,
  {
    skipOwn = false,
    periods,
  }: { readonly skipOwn?: boolean; readonly periods?: RoutingMoment["periods"] } = {},
): SelectedCell {
  const lineage: RoutingRow[] = row.kind === "product" ? [row] : [];
  if (row.kind === "no_category" || (row.kind === "product" && categoryId === null)) {
    lineage.push({ kind: "no_category" });
  } else if (row.kind !== "all") {
    const leaf = row.kind === "category" ? row.categoryId : categoryId;
    for (const id of folderAncestors(rules.parentOf, leaf)) {
      lineage.push({ kind: "category", categoryId: id });
    }
  }
  lineage.push({ kind: "all" });
  const byCoordinate = cellIndex(rules.cells);
  const own = skipOwn ? cellKey({ row, zoneId }) : null;
  const at = (address: CellAddress) => {
    const key = cellKey(address);
    return key === own ? undefined : byCoordinate.get(key);
  };
  let best: RoutingCell | undefined;
  for (const candidate of lineage) {
    if (zoneId !== null) best = at({ row: candidate, zoneId });
    if (best === undefined && candidate.kind !== "all") best = at({ row: candidate, zoneId: null });
    if (best !== undefined) break;
  }
  if (best !== undefined) {
    const address = { row: best.row, zoneId: best.zoneId };
    const departmentId = zoneId === null ? undefined : rules.zoneDepartment?.get(zoneId);
    const periodId = departmentId === undefined ? null : (periods?.get(departmentId) ?? null);
    const line =
      periodId === null ? undefined : rules.cellPeriods?.get(cellKey(best))?.get(periodId);
    return line === undefined || periodId === null
      ? { target: best.target, decidedBy: { kind: "cell", address } }
      : { target: line, decidedBy: { kind: "cell", address, periodId } };
  }
  if (rules.defaultStationId !== null && rules.activeStationIds.has(rules.defaultStationId)) {
    return {
      target: { kind: "station", stationId: rules.defaultStationId },
      decidedBy: { kind: "default" },
    };
  }
  return { target: null, decidedBy: null };
}

export type StationRules = Pick<RoutingRules, "activeStationIds" | "defaultStationId" | "timing">;

export function stationStatus(
  rules: StationRules,
  stationId: string,
  moment: RoutingMoment | null,
): StationStatus {
  if (!rules.activeStationIds.has(stationId)) return { open: false, why: "switched_off" };
  return activeStationStatus(
    stationId === rules.defaultStationId,
    moment !== null && rules.timing.get(stationId)?.today === "closed",
  );
}

export function activeStationStatus(isDefault: boolean, closedToday: boolean): StationStatus {
  if (isDefault) return { open: true, why: "default" };
  if (closedToday) return { open: false, why: "closed_by_hand" };
  return { open: true, why: "open" };
}

function walkFallbacks(
  rules: StationRules,
  start: string | null,
  moment: RoutingMoment | null,
  seen: Set<string>,
) {
  const steps: FallbackStep[] = [];
  let current = start;
  while (current !== null && !seen.has(current)) {
    seen.add(current);
    const status = stationStatus(rules, current, moment);
    if (status.open) return { stationId: current, steps };
    steps.push({ stationId: current, why: status.why });
    const timing = rules.timing.get(current);
    const todayDestination = status.why === "closed_by_hand" ? timing?.todaySendsTo : null;
    current = todayDestination ?? rules.defaultStationId;
  }
  const defaultId = rules.defaultStationId;
  const stationId = defaultId !== null && rules.activeStationIds.has(defaultId) ? defaultId : null;
  return { stationId, steps };
}

export function followFallbacks(
  rules: RoutingRules,
  stationId: string,
  moment: RoutingMoment | null,
): { readonly stationId: string | null; readonly steps: readonly FallbackStep[] } {
  return walkFallbacks(rules, stationId, moment, new Set());
}

export function closedSendsTo(
  rules: StationRules,
  stationId: string,
  moment: RoutingMoment | null,
): string | null {
  if (stationId === rules.defaultStationId)
    return rules.activeStationIds.has(stationId) ? stationId : null;
  const timing = rules.timing.get(stationId);
  const todayDestination =
    stationStatus(rules, stationId, moment).why === "closed_by_hand" ? timing?.todaySendsTo : null;
  return walkFallbacks(
    rules,
    todayDestination ?? rules.defaultStationId,
    moment,
    new Set([stationId]),
  ).stationId;
}

export function chooseMaker(
  rules: RoutingRules,
  product: ProductFacts,
  zoneId: string | null,
  moment: RoutingMoment | null,
): MakerChoice {
  return chooseFromRow(
    rules,
    { kind: "product", productId: product.routedProductId },
    product.categoryId,
    zoneId,
    moment,
  );
}

/** As {@link chooseMaker} answers a product with no category and no routing row of its own. */
export function chooseUncategorisedMaker(
  rules: RoutingRules,
  zoneId: string | null,
  moment: RoutingMoment | null,
): MakerChoice {
  return chooseFromRow(rules, { kind: "no_category" }, null, zoneId, moment);
}

function chooseFromRow(
  rules: RoutingRules,
  row: RoutingRow,
  categoryId: string | null,
  zoneId: string | null,
  moment: RoutingMoment | null,
): MakerChoice {
  const { target, decidedBy } = selectRoutingCell(rules, row, zoneId, categoryId, {
    periods: moment?.periods,
  });
  if (target === null || decidedBy === null || decidedBy.kind === "default") {
    return { route: target, decidedBy, fallbacks: [], noReplacement: false };
  }
  if (target.kind === "no_preparation") {
    return { route: target, decidedBy, fallbacks: [], noReplacement: false };
  }
  const { stationId, steps } = followFallbacks(rules, target.stationId, moment);
  return {
    route: stationId === null ? null : { kind: "station", stationId },
    decidedBy,
    fallbacks: steps,
    noReplacement: stationId === null,
  };
}

export interface ExtraChoice {
  readonly outcome: ExtraMakerOutcome;
  readonly decidedBy: RoutingDecision | null;
  readonly fallbacks: readonly FallbackStep[];
}

export function chooseExtraMaker(
  rules: RoutingRules,
  extra: ProductFacts,
  zoneId: string | null,
  moment: RoutingMoment | null,
  dishStationId: string | null,
): ExtraChoice {
  const { route, decidedBy, fallbacks } = chooseMaker(rules, extra, zoneId, moment);
  const outcome: ExtraMakerOutcome =
    decidedBy?.kind === "cell" && route?.kind === "station" && route.stationId !== dishStationId
      ? { kind: "made", stationId: route.stationId }
      : { kind: "follows_dish" };
  return { outcome, decidedBy, fallbacks };
}

/** Where an extra goes beside a dish routed as `dish`, or null while the dish has no route: its
 * extras then wait on it. */
export function chooseExtraMakerBeside(
  rules: RoutingRules,
  dish: MakerChoice,
  extra: ProductFacts,
  zoneId: string | null,
  moment: RoutingMoment | null,
): ExtraChoice | null {
  if (dish.route === null) return null;
  const dishStationId = dish.route.kind === "station" ? dish.route.stationId : null;
  return chooseExtraMaker(rules, extra, zoneId, moment, dishStationId);
}

export interface ChangeReach {
  readonly reachesZone: (zoneId: string | null) => boolean;
  readonly covers: (product: ProductFacts) => boolean;
}

/**
 * The zones and products whose `chooseMaker` can read the cell at `address`. `covers` compares
 * ids as given, as `selectRoutingCell` does.
 */
export function changeReach(
  parentOf: ReadonlyMap<string, string | null>,
  { row, zoneId }: CellAddress,
): ChangeReach {
  const reachesZone = (zone: string | null) => zoneId === null || zone === zoneId;
  if (row.kind === "all") return { reachesZone, covers: () => true };
  if (row.kind === "no_category")
    return { reachesZone, covers: (product) => product.categoryId === null };
  if (row.kind === "product")
    return { reachesZone, covers: (product) => product.routedProductId === row.productId };
  const under = new Map<string, boolean>();
  return {
    reachesZone,
    covers: ({ categoryId }) => {
      if (categoryId === null) return false;
      let found = under.get(categoryId);
      if (found === undefined)
        under.set(
          categoryId,
          (found = folderAncestors(parentOf, categoryId).includes(row.categoryId)),
        );
      return found;
    },
  };
}

/** The cells are copied and frozen so `selectRoutingCell` can cache its index for them. */
export function selectionRulesFromModel(model: RoutingModel): RoutingSelectionRules {
  return {
    cells: Object.freeze([...model.cells]),
    parentOf: new Map(model.categories.map((category) => [category.id, category.parentId])),
    activeStationIds: new Set(
      model.stations.filter((station) => station.active).map((station) => station.id),
    ),
    defaultStationId: model.defaultStationId,
  };
}

function append<T>(lists: Map<string, T[]>, key: string, value: T): void {
  const list = lists.get(key);
  if (list === undefined) lists.set(key, [value]);
  else list.push(value);
}

function hasNoCategoryCell(model: Pick<RoutingModel, "cells">): boolean {
  return model.cells.some((cell) => cell.row.kind === "no_category");
}

/**
 * The grid's rows in tree order: All categories, the root categories, every row whose ancestors
 * are all expanded, every category or product holding a cell together with every ancestor of it,
 * then the No category row — while a product has no category or the row holds a cell — and the
 * products with no category under it. A shown category that is not in `expanded` lists only the
 * children that hold a cell or have a descendant that does; one in `expanded` lists all of them.
 * Siblings are sorted by name with the shared label comparison, equal names keeping the model's
 * order. A category that is its own parent is sorted with the roots. Categories on or below a
 * longer parent cycle follow the roots, and the cycle members placed at the top level are not
 * sorted by name; a category's subcategories come before its products.
 */
export function visibleRoutingRows(
  model: Pick<RoutingModel, "categories" | "products" | "cells">,
  expanded: ReadonlySet<string>,
  compare: (a: string, b: string) => number,
): GridRow[] {
  const known = new Map(model.categories.map((category) => [category.id, category]));
  const childCategories = new Map<string, GridCategory[]>();
  const productsIn = new Map<string, GridProduct[]>();
  const uncategorised: GridProduct[] = [];
  const roots: GridCategory[] = [];
  for (const category of model.categories) {
    const parent = category.parentId;
    if (parent === null || parent === category.id || !known.has(parent)) {
      roots.push(category);
    } else {
      append(childCategories, parent, category);
    }
  }
  for (const product of model.products) {
    if (product.categoryId === null || !known.has(product.categoryId)) {
      uncategorised.push(product);
    } else {
      append(productsIn, product.categoryId, product);
    }
  }
  const byName = (a: { name: string }, b: { name: string }): number => compare(a.name, b.name);
  roots.sort(byName);
  uncategorised.sort(byName);
  for (const list of childCategories.values()) list.sort(byName);
  for (const list of productsIn.values()) list.sort(byName);
  const categoriesWithCells = new Set<string>();
  const productsWithCells = new Set<string>();
  for (const { row } of model.cells) {
    if (row.kind === "category") categoriesWithCells.add(row.categoryId);
    if (row.kind === "product") productsWithCells.add(row.productId);
  }

  const entries: GridRow[] = [{ row: { kind: "all" }, name: "", path: [], depth: 0 }];
  const placed = new Set<string>();

  // Returns whether the subtree holds a cell, which shows the category even under a closed
  // parent. A category that turns out hidden takes back the rows its subtree wrote.
  function place(category: GridCategory, path: string[], parentOpen: boolean): boolean {
    placed.add(category.id);
    const mark = entries.length;
    const depth = path.length + 1;
    const open = expanded.has(category.id);
    const childPath = [...path, category.name];
    entries.push({
      row: { kind: "category", categoryId: category.id },
      name: category.name,
      path,
      depth,
    });
    let forced = categoriesWithCells.has(category.id);
    for (const child of childCategories.get(category.id) ?? []) {
      if (placed.has(child.id)) continue;
      if (place(child, childPath, open)) forced = true;
    }
    for (const product of productsIn.get(category.id) ?? []) {
      const own = productsWithCells.has(product.id);
      if (own) forced = true;
      if (open || own) {
        entries.push({
          row: { kind: "product", productId: product.id },
          name: product.name,
          path: childPath,
          depth: depth + 1,
        });
      }
    }
    if (!parentOpen && !forced) entries.length = mark;
    return forced;
  }

  for (const root of roots) place(root, [], true);
  // What is left sits on or below a parent cycle, every ancestor unplaced and listed. Walking up
  // reaches a cycle member, placed as a root so the rest of its cycle and subtree fall under it.
  for (const category of model.categories) {
    if (placed.has(category.id)) continue;
    const seen = new Set<string>();
    let member = category;
    while (!seen.has(member.id)) {
      seen.add(member.id);
      member = known.get(member.parentId!)!;
    }
    place(member, [], true);
  }

  if (uncategorised.length > 0 || hasNoCategoryCell(model)) {
    entries.push({
      row: { kind: "no_category" },
      name: "",
      path: [],
      depth: 0,
    });
    for (const product of uncategorised) {
      entries.push({
        row: { kind: "product", productId: product.id },
        name: product.name,
        path: [],
        depth: 1,
      });
    }
  }
  return entries;
}
