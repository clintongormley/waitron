import {
  addDecimal,
  centsToDecimal,
  decimal,
  shareByWeight,
  subtractDecimal,
  sumDecimals,
  type Decimal,
} from "@waitron/shared";
import type { DraftPreview, DraftPreviewLine } from "../api/drafts-api.js";
import type { PartyBill } from "../api/floor-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillZoneMenu } from "../api/menu-api.js";
import { optionNames } from "../widgets/option-snapshot.js";
import { lineProductName } from "../widgets/product-name.js";
import { tabLineGross } from "./adjust-target.js";
import { draftLinePrice, panelTotal } from "./draft-layout.js";
import { draftPlacementId, draftPlacements, menusWithCopies } from "./set-menus.js";
import { tabLinePortionKey } from "./portion-groups.js";
import type { OrderLine } from "./working-order.js";

type Place = NonNullable<DraftPreviewLine["setMenu"]>;
type TermsLine = { count: number; courseIds: readonly string[] };

export interface BillDish {
  name: string;
  quantity: Decimal;
  amount: Decimal;
  options: string[];
  unsent: boolean;
  cancelled: boolean;
  place: Place | null;
  line?: OrderLine;
}

export interface BillMenu {
  key: string;
  kind: string;
  name: string;
  saved: boolean;
  amount: Decimal;
  places: { term: TermsLine; dishes: BillDish[] }[];
}

export interface TableSetMenuBill {
  menus: BillMenu[];
  other: BillDish[];
  total: string;
  exact: boolean;
  sent: ReadonlyMap<string, CoursePrice>;
  draft: ReadonlyMap<OrderLine, CoursePrice>;
}

export type CoursePrice = { amount: Decimal; covered: boolean };

type Member = TillZoneMenu["structure"]["members"][number];

function menuMembers(members: readonly Member[]): string[] {
  return members.flatMap((member) => {
    if (member.kind === "set_menu") return [member.menuId];
    return member.kind === "section" ? menuMembers(member.members) : [];
  });
}

export function setMenuOrder(menus: readonly TillZoneMenu[]): string[] {
  return [...new Set(menus.flatMap(({ structure }) => menuMembers(structure.members)))];
}

export function tableSetMenuBill(
  bill: Pick<PartyBill, "total" | "setMenus">,
  lines: readonly TabLine[],
  draft: readonly OrderLine[],
  quote: DraftPreview | undefined,
  order: readonly string[],
  nameOf: (line: TabLine) => string,
): TableSetMenuBill {
  const grouping = bill.setMenus;
  const byId = new Map(lines.map((line) => [line.id, line]));
  const extras = new Map<number, TabLine[]>();
  for (const line of lines) {
    if (line.parentLineNo == null) continue;
    const children = extras.get(line.parentLineNo) ?? [];
    children.push(line);
    extras.set(line.parentLineNo, children);
  }
  const savedMenus = new Map(
    (grouping === undefined ? [] : menusWithCopies(grouping)).map(({ menu, copy }) => [
      menu.lineId,
      copy,
    ]),
  );
  const menuRows = new Map<string, BillMenu>();
  const addMenu = (
    key: string,
    kind: string,
    name: string,
    amount: Decimal,
    terms: readonly TermsLine[],
  ) =>
    menuRows.set(key, {
      key,
      kind,
      name,
      amount,
      saved: savedMenus.has(key),
      places: terms.map((term) => ({ term, dishes: [] })),
    });

  if (quote === undefined) {
    for (const [key, copy] of savedMenus) {
      const row = byId.get(key);
      addMenu(
        key,
        copy.setMenuId,
        copy.name,
        row === undefined ? decimal(centsToDecimal(copy.priceCents)) : tabLineGross(row),
        copy.lines,
      );
    }
  } else {
    const copies = new Map(
      quote.copies.map((copy) => [copy.versionId + ":" + copy.setMenuId, copy]),
    );
    for (const { key, setMenuId, menuVersionId, charge } of quote.menus) {
      const copy = copies.get(menuVersionId + ":" + setMenuId)!;
      addMenu(key, setMenuId, copy.name, decimal(charge), copy.terms.lines);
    }
  }

  const other = new Map<string, BillDish>();
  const sentPrices = new Map<string, CoursePrice>();
  const draftPrices = new Map<OrderLine, CoursePrice>();
  const firstDish = new Map<string, number>();
  let position = 0;
  const placeOf = (place: Place | null) =>
    place?.place == null ? undefined : menuRows.get(place.key)?.places[place.place];
  function addDish(dish: BillDish, scope: string) {
    const place = dish.place;
    const destination = placeOf(place);
    if (destination !== undefined) {
      destination.dishes.push(dish);
      if (!firstDish.has(place!.key)) firstDish.set(place!.key, position++);
      return;
    }
    const key = JSON.stringify([scope, dish.name, dish.options, dish.unsent, dish.cancelled]);
    const prior = other.get(key);
    other.set(
      key,
      prior === undefined
        ? dish
        : {
            ...prior,
            quantity: addDecimal(prior.quantity, dish.quantity),
            amount: addDecimal(prior.amount, dish.amount),
          },
    );
  }

  function addSaved(line: TabLine, amount: Decimal, place: Place | null) {
    const children = extras.get(line.lineNo) ?? [];
    sentPrices.set(line.id, { amount, covered: placeOf(place) !== undefined });
    const quantity = decimal(line.quantity);
    const cancelled = decimal(line.cancelledQuantity ?? "0");
    const active = subtractDecimal(quantity, cancelled);
    const dish = {
      name: nameOf(line),
      quantity,
      amount,
      place,
      unsent: false,
      cancelled: Number(cancelled) > 0 && Number(active) === 0,
      options: [...optionNames(line.optionSnapshots), ...children.map(nameOf)],
    };
    const scope = tabLinePortionKey(line, lines) ?? line.id;
    if (Number(cancelled) === 0 || dish.cancelled) {
      addDish(dish, scope);
      return;
    }
    const [cancelledAmount, activeAmount] = shareByWeight(amount, [cancelled, active]);
    addDish({ ...dish, quantity: active, amount: activeAmount! }, scope);
    addDish({ ...dish, quantity: cancelled, amount: cancelledAmount!, cancelled: true }, scope);
  }

  function addDraft(
    line: OrderLine,
    quantity: string,
    amount: Decimal,
    place: Place | null,
    scope: string,
  ) {
    const prior = draftPrices.get(line);
    draftPrices.set(line, {
      amount: prior === undefined ? amount : addDecimal(prior.amount, amount),
      covered: placeOf(place) !== undefined && (prior?.covered ?? true),
    });
    addDish(
      {
        name: lineProductName(line.product),
        quantity: decimal(quantity),
        amount,
        place,
        unsent: true,
        cancelled: false,
        line,
        options: [
          ...optionNames(line.optionSnapshots),
          ...(line.extras ?? []).map(({ name }) => name),
          ...(line.notOfferedExtras ?? []).map(({ name }) => name),
        ],
      },
      scope,
    );
  }

  let total: string;
  if (quote === undefined) {
    const sentPlaces = new Map(grouping?.dishes.map((dish) => [dish.lineId, dish]));
    for (const line of lines) {
      if (line.parentLineNo != null || savedMenus.has(line.id)) continue;
      const placed = sentPlaces.get(line.id);
      addSaved(
        line,
        sumDecimals([line, ...(extras.get(line.lineNo) ?? [])].map(tabLineGross)),
        placed === undefined ? null : { key: placed.setMenuLineId, place: placed.place },
      );
    }
    const placed = new Map(
      grouping === undefined
        ? []
        : draftPlacements(grouping, draft).placed.map((dish) => [dish.id, dish]),
    );
    const priceOf = new Map<OrderLine, string>();
    draft.forEach((line, index) => {
      const id = draftPlacementId(line, index);
      const dish = placed.get(id);
      const supplement = dish === undefined ? undefined : centsToDecimal(dish.priceCents);
      if (supplement !== undefined) priceOf.set(line, supplement);
      addDraft(
        line,
        line.quantity,
        draftLinePrice(line, () => supplement),
        dish === undefined ? null : { key: dish.setMenuLineId, place: dish.place },
        id,
      );
    });
    total = panelTotal(bill.total, draft, (line) => priceOf.get(line));
  } else {
    const draftById = new Map(draft.map((line, index) => [line.draftLineId, { line, index }]));
    const quotedLines = [...quote.lines].sort((a, b) => {
      if ("lineId" in a) return "lineId" in b ? 0 : -1;
      if ("lineId" in b) return 1;
      return (
        (draftById.get(a.draftLineId)?.index ?? Infinity) -
          (draftById.get(b.draftLineId)?.index ?? Infinity) || a.portion - b.portion
      );
    });
    for (const row of quotedLines) {
      const amount = sumDecimals([row, ...row.extras].map(({ charge }) => decimal(charge)));
      if ("lineId" in row) {
        const line = byId.get(row.lineId);
        if (line !== undefined) addSaved(line, amount, row.setMenu);
      } else {
        const line = draftById.get(row.draftLineId)?.line;
        if (line !== undefined) addDraft(line, row.quantity, amount, row.setMenu, row.draftLineId);
      }
    }
    total = quote.total;
  }

  const kinds = [...new Set([...order, ...Array.from(menuRows.values(), ({ kind }) => kind)])];
  const menus = [...menuRows.values()].sort(
    (a, b) =>
      kinds.indexOf(a.kind) - kinds.indexOf(b.kind) ||
      (firstDish.get(a.key) ?? Infinity) - (firstDish.get(b.key) ?? Infinity),
  );
  return {
    menus,
    other: [...other.values()],
    total,
    exact: quote?.exact ?? grouping?.exact ?? true,
    sent: sentPrices,
    draft: draftPrices,
  };
}

/** What a New order's lines come to: each at the price its row shows, plus the charge of each new
 * set menu that holds at least one of these lines and no other dish, since no row carries it. */
export function newOrderAmount(
  lines: readonly OrderLine[],
  bill: TableSetMenuBill | undefined,
): Decimal {
  const ordered = new Set<OrderLine | undefined>(lines);
  const own = new Set<string>();
  const shared = new Set<string>();
  const menus = bill?.menus ?? [];
  const dishes = menus.flatMap(({ places }) => places.flatMap(({ dishes }) => dishes));
  for (const { line, place } of [...dishes, ...(bill?.other ?? [])]) {
    if (place !== null) (ordered.has(line) ? own : shared).add(place.key);
  }
  return sumDecimals([
    ...lines.map((line) => bill?.draft.get(line)?.amount ?? draftLinePrice(line)),
    ...menus
      .filter(({ key, saved }) => !saved && own.has(key) && !shared.has(key))
      .map(({ amount }) => amount),
  ]);
}
