import { isCalendarColour, type CalendarColour } from "../calendar-colours.js";
import type { DocumentMember, HomeOrder } from "./menu-document-types.js";

/**
 * How a menu's Device Home Page is presented, shared by the server's checks, the till's menu
 * browser and the dashboard's preview. Browser-safe: it imports no database or server code.
 */

export const HOME_ORDERS = ["home_first", "menu_first"] as const satisfies readonly HomeOrder[];
export const DEFAULT_HOME_ORDER: HomeOrder = "home_first";

export type HomeBlock = "shortcuts" | "menu";

/** The blocks under search in the display's order, leaving out one with nothing to show; the
 * divider only between two. It never reorders anything inside a block. */
export function arrangeHome(
  order: HomeOrder,
  shortcutsShown: boolean,
  menuShown: boolean,
): { blocks: HomeBlock[]; divider: boolean } {
  const both: HomeBlock[] = order === "menu_first" ? ["menu", "shortcuts"] : ["shortcuts", "menu"];
  const blocks = both.filter((block) => (block === "shortcuts" ? shortcutsShown : menuShown));
  return { blocks, divider: blocks.length === 2 };
}

export type TileFill = { kind: "color"; color: CalendarColour } | { kind: "neutral" };

export function tileFill(color: string | null | undefined): TileFill {
  return isCalendarColour(color) ? { kind: "color", color } : { kind: "neutral" };
}

type DocumentSection = Extract<DocumentMember, { kind: "section" }>;

/** The members a device draws for `members`: an include shown directly gives way to its own
 * members, in their order; a direct include among those gives way too. */
type ShownMember = Exclude<DocumentMember, { kind: "set_menu" }>;

export function shownMembers(
  members: readonly DocumentMember[],
  includeSetMenus: boolean,
): DocumentMember[];
export function shownMembers(members: readonly DocumentMember[]): ShownMember[];
export function shownMembers(
  members: readonly DocumentMember[],
  includeSetMenus = false,
): DocumentMember[] {
  return members.flatMap((member) => {
    if (member.kind === "set_menu" && !includeSetMenus) return [];
    return member.kind === "section" && member.direct === true
      ? shownMembers(member.members, includeSetMenus)
      : [member];
  });
}

export interface HomeIndex<P> {
  /** Keyed by section id: every section with something to order somewhere beneath it. */
  sections: Map<string, DocumentSection>;
  /** Keyed by product id: each product the structure reaches and `offerOf` answers, once. */
  products: Map<string, P>;
  /** The members home's list shows, before tiles with nothing to order are dropped. */
  home: ShownMember[];
  /** Keyed by section id: the first copy `home` draws of each section in `sections`. */
  homeCopies: Map<string, DocumentSection>;
}

/** One step of an open section's path: the section, and which of its list's drawn copies, from 0.
 * A drawn list can hold one section twice only through an include shown directly. */
export interface SectionStep {
  sectionId: string;
  copy: number;
}

/** The copy of section `id` a device opens from home: the first one home draws, else the one the
 * index holds. A shortcut tile is drawn from this copy too, so its label matches the page. */
export function openedSection(
  id: string,
  index: Pick<HomeIndex<unknown>, "sections" | "homeCopies">,
): DocumentSection | undefined {
  return index.homeCopies.get(id) ?? index.sections.get(id);
}

/** For each member of a list drawn beneath `path`, the path its tile opens; a product's is empty. */
export function tilePaths(
  list: readonly DocumentMember[],
  path: readonly SectionStep[],
): SectionStep[][] {
  const seen = new Map<string, number>();
  return list.map((member) => {
    if (member.kind !== "section") return [];
    const copy = seen.get(member.sectionId) ?? 0;
    seen.set(member.sectionId, copy + 1);
    return [...path, { sectionId: member.sectionId, copy }];
  });
}

function drawnCopy(
  list: readonly DocumentMember[],
  { sectionId, copy }: SectionStep,
): DocumentSection | undefined {
  let seen = 0;
  for (const member of list)
    if (member.kind === "section" && member.sectionId === sectionId && seen++ === copy)
      return member;
  return undefined;
}

/** The sections `path` opens, or null once a step's section is not in the index or its list no
 * longer draws that copy. A first copy is also looked for among a list's own members, so a folder
 * left open stays open when a new menu shows it directly, and at home in the index, which is where
 * a shortcut opens it. */
export function sectionTrail(
  path: readonly SectionStep[],
  index: Pick<HomeIndex<unknown>, "sections" | "home" | "homeCopies">,
): DocumentSection[] | null {
  const trail: DocumentSection[] = [];
  for (const step of path) {
    if (!index.sections.has(step.sectionId)) return null;
    const previous = trail.at(-1);
    let next: DocumentSection | undefined;
    if (previous === undefined)
      next = step.copy === 0 ? openedSection(step.sectionId, index) : drawnCopy(index.home, step);
    else
      next =
        drawnCopy(shownMembers(previous.members), step) ??
        (step.copy === 0 ? drawnCopy(previous.members, step) : undefined);
    if (next === undefined) return null;
    trail.push(next);
  }
  return trail;
}

export function indexDocument<P>(
  members: readonly DocumentMember[],
  offerOf: (menuItemId: string) => P | undefined,
  hasSetMenu?: (menuId: string) => boolean,
): HomeIndex<P> {
  const index: HomeIndex<P> = {
    sections: new Map(),
    products: new Map(),
    home: shownMembers(members),
    homeCopies: new Map(),
  };
  const walk = (list: readonly DocumentMember[]): boolean => {
    let holdsSomething = false;
    for (const member of list) {
      if (member.kind === "product") {
        const offer = offerOf(member.menuItemId);
        if (offer === undefined) continue;
        holdsSomething = true;
        // A product placed twice keeps its first place: a Map keeps a key where it was first set.
        index.products.set(member.productId, offer);
      } else if (member.kind === "set_menu") {
        if (hasSetMenu?.(member.menuId)) holdsSomething = true;
      } else if (walk(member.members)) {
        holdsSomething = true;
        index.sections.set(member.sectionId, member);
      }
    }
    return holdsSomething;
  };
  walk(members);
  for (const member of index.home)
    if (
      member.kind === "section" &&
      index.sections.has(member.sectionId) &&
      !index.homeCopies.has(member.sectionId)
    )
      index.homeCopies.set(member.sectionId, member);
  return index;
}

/** Keep empty tracks so a short last row uses the same width and order as the other rows. A grid
 * setting `--menu-tile-min-width` makes no column narrower than it. */
export const HOME_GRID_COLUMNS =
  "repeat(auto-fill, minmax(min(100%, max(clamp(100px, 15%, 160px), var(--menu-tile-min-width, 0px), calc((100% - 6 * var(--wt-space-3)) / 7))), 1fr))";
