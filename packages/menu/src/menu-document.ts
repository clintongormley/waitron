import { alias } from "drizzle-orm/sqlite-core";
import { navigateMenuChanges, pathKey } from "./menu-navigation.js";
import { createHash } from "node:crypto";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import {
  menus,
  categories,
  optionLabels,
  optionLists,
  extraLists,
  products,
  sections,
  type Transaction,
} from "@waitron/db";
import { AppError, centsToDecimal, effectiveColor, DEFAULT_HOME_ORDER } from "@waitron/shared";
import { batches } from "./batches.js";
import { listCategories } from "./categories.js";
import { readMenuDefaultColor } from "./settings.js";
import { directMenuChildren } from "./menu-inclusion.js";
import { clashesOf } from "./menu-combine.js";
import type {
  CalendarColour,
  CombinedOffer,
  MenuClash,
  ValueSource,
  MenuOffer,
  TileRef,
  DocumentMember,
  DocumentTile,
  FrozenOffer,
  FrozenOfferVariant,
  FrozenOfferedModifier,
  LiveOffer,
  LiveOfferedModifier,
  MenuChange,
  MenuChangeBody,
  MenuChangeSource,
  MenuDocument,
  MenuPreview,
  MenuUnavailable,
  ProductChangeField,
  SectionChangeField,
  PublishedSetMenu,
  SetMenuFrozenOffer,
  SetMenuChangeField,
  ServedSetMenuOffer,
} from "@waitron/shared";
import { listMenuOffers } from "./operations.js";
import { effectiveDefaultLabelId } from "./option-default.js";
import {
  FOLLOWING_FOLDER,
  fixedNameLanguages,
  folderPresentation,
} from "./include-folder-presentation.js";
import { SECTION_NAME } from "./sections.js";
import { loadSectionGraph, type SectionGraph } from "./section-graph.js";
import { effectiveProductColumns, parentJoin, parentProducts } from "./variant-fallback.js";
import { readSetMenuDrafts } from "./set-menus.js";
import { freezeSetMenu } from "./set-menu-document.js";
import { aLaCarteUnitCents, offersByProduct } from "./a-la-carte-price.js";
import "./errors.js";

export type {
  OverlayOfferField,
  FrozenExtraItem,
  FrozenOptionLabel,
  FrozenOfferedModifier,
  FrozenOfferVariant,
  FrozenOffer,
  DocumentMember,
  DocumentList,
  DocumentTile,
  HomeOrder,
  DeviceHome,
  MenuDocument,
  LiveExtraItem,
  LiveOptionsList,
  LiveOfferedModifier,
  LiveOffer,
  MenuField,
  MenuTarget,
  MenuOccurrence,
  MenuChangeSource,
  MenuChangeBody,
  MenuChange,
  ProductChangeField,
  SectionChangeField,
  MenuStatus,
  MenuPreview,
  PublishedMenuVersion,
  OvertakenEdition,
  QueuedEdition,
  MenuEdition,
  MenuPublications,
  LocalTime,
  MenuPublicationsAnswer,
  MenuUnavailable,
  ServedMenu,
  MenuState,
} from "@waitron/shared";

/** A change here also needs a new `CONFIGURATION_FORMAT`
 * (`packages/provisioning/src/configuration-transfer.ts`). */
export const MENU_DOCUMENT_FORMAT = 9;

export interface OmittedShortcut {
  ref: TileRef;
}

interface BuiltMenu {
  workingHash: string;
  setMenuProblems: MenuPreview["setMenuProblems"];
  clashes: MenuClash[];
  combined: Map<string, CombinedOffer>;
  document: MenuDocument;
  omittedShortcuts: OmittedShortcut[];
  rootSectionId: string;
  unreviewed: { id: string; name: string; parentName: string | null }[];
}

/** Several menus' documents built together, and what they were built from. */
export interface BuiltMenus {
  graph: SectionGraph;
  menus: Map<string, BuiltMenu>;
  /** Every section's internal name, by id. */
  sectionNames: Map<string, string>;
}

type PriceOrigins = NonNullable<MenuDocument["priceOrigins"]>;
type PriceOrigin = PriceOrigins[string];

function lastIncludedPriceSource(source: Extract<ValueSource, { kind: "menu" }>) {
  while (source.from.kind === "menu") source = source.from;
  return source;
}

function priceOrigin(source: ValueSource): PriceOrigin | undefined {
  if (source.kind === "own") return { kind: "this_menu" };
  if (source.kind === "product") return { kind: "product" };
  if (source.kind === "parent") return undefined;
  const origin = lastIncludedPriceSource(source).from;
  return origin.kind === "own"
    ? { kind: "included_menu", id: source.menuId, name: source.menuName }
    : priceOrigin(origin);
}

function priceSetter(offer: CombinedOffer | undefined, variantId?: string): string | undefined {
  const setting =
    variantId === undefined
      ? offer?.price
      : offer?.variants.find((variant) => variant.variantId === variantId)?.price;
  if (setting?.state !== "decided") return undefined;
  const source =
    setting.source.kind === "parent" && offer?.price.state === "decided"
      ? offer.price.source
      : setting.source;
  if (source.kind !== "menu") return undefined;
  const setter = lastIncludedPriceSource(source);
  return setter.from.kind === "own" ? setter.menuId : undefined;
}

function priceOriginsOf(offers: Iterable<CombinedOffer>): PriceOrigins {
  const entries: [string, PriceOrigin][] = [];
  for (const { productId, price, variants } of offers) {
    const dish = price.state === "decided" ? priceOrigin(price.source) : undefined;
    if (dish !== undefined) entries.push([productId, dish]);
    for (const { variantId, price } of variants) {
      if (price.state !== "decided") continue;
      const origin = price.source.kind === "parent" ? dish : priceOrigin(price.source);
      if (origin !== undefined) entries.push([variantId, origin]);
    }
  }
  return Object.fromEntries(entries);
}

interface SectionRow {
  id: string;
  internalName: string;
  names: Record<string, string>;
  image: string | null;
  color: CalendarColour | null;
}

function groupBy<T>(values: readonly T[], keyOf: (value: T) => string | null): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const value of values) {
    const key = keyOf(value);
    if (key === null) continue;
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [value]);
    else group.push(value);
  }
  return groups;
}

/**
 * The named menus' documents, or every menu's when `menuIds` is left out, from one graph load and
 * one offers read however many menus. A menu with no details row is left out. `graph` is one the
 * caller has already loaded in this transaction.
 */
export async function buildMenuDocuments(
  tx: Transaction,
  menuIds?: readonly string[],
  graph?: SectionGraph,
): Promise<BuiltMenus> {
  const root = alias(sections, "root");
  const home = alias(sections, "home");
  // Match sections_one_root_per_menu_uq's literal predicate; each equality alone misses it.
  const readDetails = (where?: SQL) =>
    tx
      .select({
        menuId: menus.id,
        rootSectionId: root.id,
        homeSectionId: home.id,
        homeOrder: menus.homeOrder,
        menuName: menus.name,
        names: root.names,
        setPrice: menus.setPrice,
        updatedAt: menus.updatedAt,
      })
      .from(menus)
      .innerJoin(
        root,
        and(
          eq(root.ownerMenuId, menus.id),
          eq(root.role, "menu_root"),
          sql`${root.role} in ('menu_root','home_layout')`,
        ),
      )
      .innerJoin(
        home,
        and(
          eq(home.ownerMenuId, menus.id),
          eq(home.role, "home_layout"),
          sql`${home.role} in ('menu_root','home_layout')`,
        ),
      )
      .where(where)
      .orderBy(menus.createdAt, menus.id);
  const loaded = graph ?? (await loadSectionGraph(tx));
  const childrenByMenu = new Map<string, ReturnType<typeof directMenuChildren>>();
  const activeChildren = (menuId: string) => {
    const existing = childrenByMenu.get(menuId);
    if (existing !== undefined) return existing;
    const { included, setMenus } = directMenuChildren(loaded, menuId);
    const active = (id: string) => loaded.menu(id)?.active;
    const children = { included: included.filter(active), setMenus: setMenus.filter(active) };
    childrenByMenu.set(menuId, children);
    return children;
  };
  const requested = menuIds === undefined ? undefined : new Set(menuIds);
  const visit = (id: string): void => {
    const { included, setMenus } = activeChildren(id);
    for (const child of [...included, ...setMenus])
      if (!requested!.has(child)) {
        requested!.add(child);
        visit(child);
      }
  };
  if (requested !== undefined) for (const id of menuIds!) visit(id);
  const details: Awaited<ReturnType<typeof readDetails>> = [];
  if (menuIds === undefined) details.push(...(await readDetails()));
  else
    for (const batch of batches([...requested!]))
      details.push(...(await readDetails(inArray(menus.id, batch))));
  const menuRows = new Map<string, BuiltMenu>();
  const sectionNames = new Map<string, string>();
  if (details.length === 0) return { graph: loaded, menus: menuRows, sectionNames };
  const setMenuDrafts = await readSetMenuDrafts(
    tx,
    details
      .filter(
        (row) => loaded.menu(row.menuId)?.kind === "set_menu" && loaded.menu(row.menuId)?.active,
      )
      .map((row) => ({ ...row, names: row.names ?? {} })),
  );
  const setMenuCopies = new Map<string, PublishedSetMenu>();
  const offers = await listMenuOffers(
    tx,
    details.map((row) => row.menuId),
    { includeEveryModifierItem: true, graph: loaded },
  );
  const offeredProducts = [...new Set(offers.map((offer) => offer.productId))];
  const dishFacts = await readDishFacts(
    tx,
    offeredProducts,
    offeredProducts.length === 0 ? null : await readMenuDefaultColor(tx),
  );
  const extraImages = await readEffectiveImages(tx, [
    ...new Set(
      offers.flatMap((offer) =>
        offer.offeredModifiers.flatMap((entry) =>
          entry.kind === "extras" ? entry.items.map((item) => item.productId) : [],
        ),
      ),
    ),
  ]);
  const sectionRows: SectionRow[] = await tx
    .select({
      id: sections.id,
      internalName: SECTION_NAME,
      names: sections.names,
      image: sections.image,
      color: sections.color,
    })
    .from(sections)
    .innerJoin(menus, eq(menus.id, sections.ownerMenuId))
    .orderBy(SECTION_NAME, sections.id);
  const sectionById = new Map(sectionRows.map((row) => [row.id, row]));
  for (const row of sectionRows) sectionNames.set(row.id, row.internalName);
  const offersByMenu = groupBy(offers, (offer) => offer.menuId);
  const ordered: typeof details = [];
  const seen = new Set<string>();
  const order = (id: string): void => {
    if (seen.has(id)) return;
    seen.add(id);
    const { included, setMenus } = activeChildren(id);
    for (const child of [...included, ...setMenus]) order(child);
    const row = details.find((row) => row.menuId === id);
    if (row !== undefined) ordered.push(row);
  };
  for (const row of details) order(row.menuId);
  for (const row of ordered) {
    const onMenu = new Map(
      (offersByMenu.get(row.menuId) ?? []).map((offer) => [
        offer.productId,
        freezeOffer(offer, dishFacts.get(offer.productId)!, extraImages),
      ]),
    );
    const reachedSections = new Set<string>();
    const heldSetMenus = new Set<string>();
    const listOf = (sectionId: string, path: readonly string[]): DocumentMember[] =>
      loaded.children(sectionId).flatMap(({ id: memberId, ref }): DocumentMember[] => {
        if (ref.kind === "product") {
          const offer = onMenu.get(ref.productId);
          return offer === undefined
            ? []
            : [{ kind: "product", menuItemId: offer.id, productId: ref.productId }];
        }
        if (ref.kind === "set_menu") {
          const menu = loaded.menu(ref.menuId);
          if (!menu?.active) return [];
          heldSetMenus.add(ref.menuId);
          return [{ kind: "set_menu", menuId: ref.menuId, name: menu.name }];
        }
        if (path.includes(ref.sectionId)) return [];
        const includedMenuId =
          loaded.role(ref.sectionId) === "menu_root" ? loaded.ownerMenu(ref.sectionId) : null;
        if (includedMenuId !== null && !loaded.menu(includedMenuId)?.active) return [];
        reachedSections.add(ref.sectionId);
        const section = sectionById.get(ref.sectionId)!;
        const folder = includedMenuId === null ? FOLLOWING_FOLDER : loaded.folder(memberId);
        const shown = folderPresentation(section, folder);
        return [
          {
            kind: "section",
            sectionId: section.id,
            ...(includedMenuId === null
              ? {}
              : { includedMenu: { id: includedMenuId, name: loaded.menu(includedMenuId)!.name } }),
            ...(folder.showAsFolder ? {} : { direct: true as const }),
            ...(folder.showAsFolder && Object.keys(folder.overrides).length > 0
              ? { fixed: folder.overrides }
              : {}),
            internalName: section.internalName,
            names: shown.names,
            image: shown.image,
            color: shown.color,
            members: listOf(section.id, [...path, section.id]),
          },
        ];
      });
    const root = { members: listOf(row.rootSectionId, [row.rootSectionId]) };
    const draft = setMenuDrafts.get(row.menuId);
    if (draft !== undefined)
      setMenuCopies.set(row.menuId, freezeSetMenu([...onMenu.values()], root, draft));
    const setMenus = Object.fromEntries(
      [...heldSetMenus].flatMap((id) => {
        const copy = setMenuCopies.get(id);
        return copy === undefined ? [] : [[id, copy]];
      }),
    );
    const setMenuProblems = [...heldSetMenus].flatMap((menuId) => {
      const details = setMenuDrafts.get(menuId);
      return details !== undefined && details.problems.length > 0
        ? [{ menuId, name: details.name, problems: details.problems }]
        : [];
    });
    const omittedShortcuts: OmittedShortcut[] = [];
    const shortcuts: DocumentTile[] = [];
    for (const { ref } of loaded.tiles(row.homeSectionId)) {
      const onThisMenu =
        ref.kind === "product"
          ? onMenu.has(ref.productId)
          : ref.kind === "section" && reachedSections.has(ref.sectionId);
      if (ref.kind !== "missing" && onThisMenu) shortcuts.push(ref);
      else {
        shortcuts.push({ kind: "empty" });
        omittedShortcuts.push({ ref });
      }
    }
    const setMenuUnreviewed = Object.entries(setMenus).flatMap(([id, copy]) => {
      const offeredIds = new Set(
        Object.values(copy.offers).flatMap((offer) => [
          offer.productId,
          ...offer.variants.map((variant) => variant.id),
        ]),
      );
      return menuRows.get(id)!.unreviewed.filter((product) => offeredIds.has(product.id));
    });
    const combined = new Map(
      (offersByMenu.get(row.menuId) ?? []).map((offer) => [offer.productId, offer.combined]),
    );
    const built = {
      setMenuProblems,
      unreviewed: [
        ...(offersByMenu.get(row.menuId) ?? []).flatMap((offer) => [
          ...(offer.allergens === null
            ? [{ id: offer.productId, name: offer.name, parentName: null }]
            : []),
          ...offer.variants
            .filter((variant) => variant.allergens === null)
            .map((variant) => ({ id: variant.id, name: variant.name, parentName: offer.name })),
        ]),
        ...setMenuUnreviewed,
      ],
      rootSectionId: row.rootSectionId,
      clashes: (offersByMenu.get(row.menuId) ?? []).flatMap((offer) => clashesOf(offer.combined)),
      combined,
      omittedShortcuts,
      document: {
        format: MENU_DOCUMENT_FORMAT,
        includedMenuHashes: Object.fromEntries(
          activeChildren(row.menuId)
            .included.filter((id) => menuRows.has(id))
            .map((id) => [id, menuRows.get(id)!.workingHash]),
        ),
        menuId: row.menuId,
        menuName: row.menuName,
        menuNames: row.names,
        root,
        offers: Object.fromEntries([...onMenu.values()].map((offer) => [offer.id, offer])),
        ...(Object.keys(setMenus).length === 0 ? {} : { setMenus }),
        priceOrigins: priceOriginsOf(combined.values()),
        home: { shortcuts, order: row.homeOrder },
      },
    } satisfies Omit<BuiltMenu, "workingHash">;
    menuRows.set(row.menuId, { ...built, workingHash: menuDocumentHash(built.document) });
  }
  if (menuIds !== undefined)
    for (const id of menuRows.keys()) if (!menuIds.includes(id)) menuRows.delete(id);
  return { graph: loaded, menus: menuRows, sectionNames };
}

export async function buildMenuDocument(tx: Transaction, menuId: string): Promise<BuiltMenu> {
  const built = (await buildMenuDocuments(tx, [menuId])).menus.get(menuId);
  if (built === undefined) throw new AppError("menu.not_found", { menuId: menuId });
  return built;
}

interface DishFacts {
  image: string | null;
  description: Record<string, string> | null;
  color: CalendarColour | null;
}

/** The dish's own photo and description, which `MenuOffer` does not carry, and its effective colour
 * (a variant's is its parent's), ending at `fallback`: one read of the category tree, then one read
 * of the products per batch. */
export async function readDishFacts(
  tx: Transaction,
  productIds: readonly string[],
  fallback: CalendarColour | null,
): Promise<Map<string, DishFacts>> {
  const facts = new Map<string, DishFacts>();
  if (productIds.length === 0) return facts;
  const tree = new Map((await listCategories(tx)).map((category) => [category.id, category]));
  for (const batch of batches(productIds))
    for (const row of await tx
      .select({
        id: products.id,
        image: products.image,
        description: products.description,
        color: effectiveProductColumns.color,
        categoryId: effectiveProductColumns.categoryId,
      })
      .from(products)
      .leftJoin(parentProducts, parentJoin)
      .where(inArray(products.id, batch)))
      facts.set(row.id, {
        image: row.image,
        description: row.description,
        color: effectiveColor(row.color, row.categoryId, tree, fallback),
      });
  return facts;
}

/** Each product's photo, a variant's borrowed from its parent when it has none of its own. */
async function readEffectiveImages(
  tx: Transaction,
  productIds: readonly string[],
): Promise<Map<string, string | null>> {
  const images = new Map<string, string | null>();
  for (const batch of batches(productIds))
    for (const row of await tx
      .select({ id: products.id, image: effectiveProductColumns.image })
      .from(products)
      .leftJoin(parentProducts, parentJoin)
      .where(inArray(products.id, batch)))
      images.set(row.id, row.image);
  return images;
}

/** A copy of `value` without `keys`. */
function without<T extends object, K extends keyof T>(value: T, keys: readonly K[]): Omit<T, K> {
  const dropped = new Set<PropertyKey>(keys);
  return Object.fromEntries(Object.entries(value).filter(([key]) => !dropped.has(key))) as Omit<
    T,
    K
  >;
}

function freezeOffer(
  offer: MenuOffer,
  facts: DishFacts,
  extraImages: ReadonlyMap<string, string | null>,
): FrozenOffer {
  return {
    ...without(offer, ["courseId", "category", "offeredModifiers", "variants", "combined"]),
    image: facts.image,
    description: facts.description,
    color: facts.color,
    variants: offer.variants.map((variant) =>
      without(variant, ["available", "courseId", "category"]),
    ),
    offeredModifiers: offer.offeredModifiers.map((entry): FrozenOfferedModifier =>
      entry.kind === "options"
        ? { ...entry, labels: entry.labels.map((label) => without(label, ["available"])) }
        : {
            ...entry,
            items: entry.items.map((item) => ({
              ...item,
              image: extraImages.get(item.productId)!,
            })),
          },
    ),
  };
}

/** JSON with every object's keys sorted, all the way down; arrays keep their order. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const object = value as Record<string, unknown>;
  const keys = Object.keys(object)
    .filter((key) => object[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`).join(",")}}`;
}

/** Preview's price origins do not change the published content or its hash. */
export function menuDocumentHash(document: MenuDocument): string {
  const content = without(document, ["priceOrigins"]);
  return createHash("sha256").update(canonicalJson(content)).digest("hex");
}

export function setMenuCopyHash(copy: PublishedSetMenu): string {
  // Menus with identical selling terms share one till choice even if their customer labels differ.
  return createHash("sha256")
    .update(canonicalJson(without(copy, ["courses"])))
    .digest("hex");
}

/** Every photo the document names, each once, sorted. */
export function documentImages(document: MenuDocument): string[] {
  const images = new Set<string>();
  const add = (image: string | null): void => {
    if (image !== null) images.add(image);
  };
  const walk = (members: readonly DocumentMember[]): void => {
    for (const member of members)
      if (member.kind === "section") {
        add(member.image);
        walk(member.members);
      }
  };
  walk(document.root.members);
  for (const offer of [...Object.values(document.offers), ...documentSetMenuOffers(document)]) {
    add(offer.image);
    for (const variant of offer.variants) add(variant.image);
    for (const entry of offer.offeredModifiers)
      if (entry.kind === "extras") for (const item of entry.items) add(item.image);
  }
  return [...images].sort();
}

/** The document's offers in menu order: depth first, each product at its first place. */
export function documentOffers(document: MenuDocument): FrozenOffer[] {
  const seen = new Set<string>();
  const ordered: FrozenOffer[] = [];
  const walk = (members: readonly DocumentMember[]): void => {
    for (const member of members)
      if (member.kind === "section") walk(member.members);
      else if (member.kind === "product" && !seen.has(member.menuItemId)) {
        seen.add(member.menuItemId);
        ordered.push(document.offers[member.menuItemId]!);
      }
  };
  walk(document.root.members);
  return ordered;
}

/** Each set menu's offers in its root's order, with copies ordered by set-menu id. */
export function documentSetMenuOffers(document: MenuDocument): SetMenuFrozenOffer[] {
  const copies = document.setMenus ?? {};
  return Object.keys(copies)
    .sort()
    .flatMap((id) => setMenuOffersInOrder(copies[id]!));
}

function setMenuOffersInOrder(copy: PublishedSetMenu): SetMenuFrozenOffer[] {
  return copy.root.members.flatMap((member) =>
    member.kind === "product" ? [copy.offers[member.menuItemId]!] : [],
  );
}

interface LiveProductRow {
  active: boolean;
  available: boolean;
  unitPrice: number;
  courseId: string | null;
  category: string | null;
}

/** The current rows behind some published offers. */
interface LiveRows {
  /** Each product, variant and extras item's product the offers name, by id; a gone one is absent. */
  products: Map<string, LiveProductRow>;
  /** Each option label the offers name that still exists, with its availability. */
  labels: Map<string, boolean>;
  missingLists: Set<string>;
  setMenuProductIds: Set<string>;
}

/** A product can be sold now. */
const sellable = (row: LiveProductRow) => row.active && row.available;

/** An option label can be picked now; a label deleted since the version was published cannot. */
const labelAvailable = (rows: LiveRows, labelId: string) => rows.labels.get(labelId) === true;

/** One read of each table, however many offers, each id list split into {@link batches}. */
async function readLiveRows(
  tx: Transaction,
  offers: readonly FrozenOffer[],
  setMenuOffers: readonly SetMenuFrozenOffer[] = [],
): Promise<LiveRows> {
  const productIds = new Set<string>();
  const labelIds = new Set<string>();
  const setMenuProductIds = new Set<string>();
  for (const offer of setMenuOffers) {
    setMenuProductIds.add(offer.productId);
    for (const variant of offer.variants) setMenuProductIds.add(variant.id);
  }
  const allOffers = setMenuOffers.length === 0 ? offers : [...offers, ...setMenuOffers];
  for (const offer of allOffers) {
    productIds.add(offer.productId);
    for (const variant of offer.variants) productIds.add(variant.id);
    for (const entry of offer.offeredModifiers)
      if (entry.kind === "extras")
        for (const item of entry.items) {
          productIds.add(item.productId);
        }
      else for (const label of entry.labels) labelIds.add(label.id);
  }

  const productRows = new Map<string, LiveProductRow>();
  for (const batch of batches([...productIds]))
    for (const row of await tx
      .select({
        id: products.id,
        active: products.active,
        available: products.available,
        unitPrice: effectiveProductColumns.unitPrice,
        courseId: effectiveProductColumns.courseId,
        category: categories.name,
      })
      .from(products)
      .leftJoin(parentProducts, parentJoin)
      .leftJoin(categories, eq(categories.id, effectiveProductColumns.categoryId))
      .where(inArray(products.id, batch)))
      productRows.set(row.id, row);
  const labels = new Map<string, boolean>();
  for (const batch of batches([...labelIds]))
    for (const row of await tx
      .select({ id: optionLabels.id, available: optionLabels.available })
      .from(optionLabels)
      .where(inArray(optionLabels.id, batch)))
      labels.set(row.id, row.available);
  const missingLists = new Set<string>();
  for (const [kind, table] of [
    ["options", optionLists],
    ["extras", extraLists],
  ] as const) {
    const ids = new Set(
      allOffers.flatMap((offer) =>
        offer.offeredModifiers.filter((entry) => entry.kind === kind).map((entry) => entry.id),
      ),
    );
    for (const batch of batches([...ids]))
      for (const row of await tx
        .select({ id: table.id })
        .from(table)
        .where(inArray(table.id, batch)))
        ids.delete(row.id);
    for (const id of ids) missingLists.add(`${kind}:${id}`);
  }
  return { products: productRows, labels, missingLists, setMenuProductIds };
}

function liveFieldsDigest({
  products,
  missingLists,
  setMenuProductIds,
}: Pick<LiveRows, "products" | "missingLists" | "setMenuProductIds">): string {
  const rows = [...products]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, row]) => [id, row.courseId, row.category]);
  const ordinary = missingLists.size === 0 ? rows : [rows, [...missingLists].sort()];
  // The till applies polled availability to ordinary offers. Copies refresh on a full read.
  const snapshot =
    setMenuProductIds.size === 0
      ? ordinary
      : [
          ordinary,
          [...setMenuProductIds].sort().map((id) => {
            const row = products.get(id);
            return [id, row !== undefined && sellable(row), row?.unitPrice ?? null];
          }),
        ];
  return createHash("sha256").update(canonicalJson(snapshot)).digest("hex");
}

/** The digest of no rows, which every read of no documents answers. */
export const NO_LIVE_FIELDS = createHash("sha256").update("[]").digest("hex");

/**
 * Each product, variant or extras item's product the documents' offers name that is Inactive or
 * Unavailable, each option label in a surviving list that is unavailable or deleted, and the digest
 * {@link applyLiveFields} answers for the same documents.
 */
export async function readLiveState(
  tx: Transaction,
  documents: readonly MenuDocument[],
  includeSetMenus = false,
): Promise<{ unavailable: MenuUnavailable; liveFields: string }> {
  const offers = documents.flatMap(documentOffers);
  const copyOffers = includeSetMenus ? documents.flatMap(documentSetMenuOffers) : [];
  const rows = await readLiveRows(tx, offers, copyOffers);
  const unsellableProducts = new Set<string>();
  const labels = new Set<string>();
  const unsellable = (productId: string) => {
    const row = rows.products.get(productId);
    if (row !== undefined && !sellable(row)) unsellableProducts.add(productId);
  };
  for (const offer of [...offers, ...copyOffers]) {
    unsellable(offer.productId);
    for (const variant of offer.variants) unsellable(variant.id);
    for (const entry of offer.offeredModifiers) {
      if (rows.missingLists.has(`${entry.kind}:${entry.id}`)) continue;
      if (entry.kind === "options") {
        for (const label of entry.labels) if (!labelAvailable(rows, label.id)) labels.add(label.id);
      } else
        for (const item of entry.items) {
          unsellable(item.productId);
        }
    }
  }
  return {
    unavailable: { products: [...unsellableProducts], optionLabels: [...labels] },
    liveFields: liveFieldsDigest(rows),
  };
}

/**
 * The documents' offers, per menu and in menu order, with the live fields taken from the current
 * rows: availability, course and reporting category.
 * With `menuItemIds`, only the offers it names are read and returned, and `liveFields` digests
 * only their rows, so it is not comparable with {@link readLiveState}'s.
 *
 * Set-menu copies get their own offers, so editions of one item can preserve different frozen
 * prices or wording. Deleted modifier lists and missing products are left out.
 */
export async function applyLiveFields(
  tx: Transaction,
  documents: readonly MenuDocument[],
  menuItemIds?: ReadonlySet<string>,
  setMenuCopies: readonly {
    copy: PublishedSetMenu;
    versions: readonly { versionId: string; document: MenuDocument }[];
  }[] = [],
): Promise<{
  offers: Map<string, LiveOffer[]>;
  setMenuOffers: Map<PublishedSetMenu, ServedSetMenuOffer[]>;
  liveFields: string;
}> {
  const offers = new Map<string, LiveOffer[]>();
  const setMenuOffers = new Map<PublishedSetMenu, ServedSetMenuOffer[]>();
  if (documents.length === 0 && setMenuCopies.length === 0)
    return { offers, setMenuOffers, liveFields: NO_LIVE_FIELDS };

  const offersOf = new Map(
    documents.map((document) => [
      document.menuId,
      documentOffers(document).filter(
        (offer) => menuItemIds === undefined || menuItemIds.has(offer.id),
      ),
    ]),
  );
  const copies = setMenuCopies.map((entry) => ({
    ...entry,
    frozen: setMenuOffersInOrder(entry.copy),
  }));
  const ordinaryByDocument = new Map<MenuDocument, ReadonlyMap<string, FrozenOffer>>();
  const rows = await readLiveRows(
    tx,
    [...offersOf.values()].flat(),
    copies.flatMap(({ frozen }) => frozen),
  );
  for (const [menuId, frozen] of offersOf)
    offers.set(
      menuId,
      frozen.flatMap((offer) => {
        const live = serveOffer(offer, rows);
        return live === undefined ? [] : [live];
      }),
    );
  for (const { copy, versions, frozen } of copies) {
    const ordinary = versions.map(({ versionId, document }) => {
      let offers = ordinaryByDocument.get(document);
      if (offers === undefined)
        ordinaryByDocument.set(document, (offers = offersByProduct(document)));
      return [versionId, offers] as const;
    });
    setMenuOffers.set(
      copy,
      frozen.flatMap((offer) => {
        const live = serveSetMenuOffer(offer, rows, ordinary);
        return live === undefined ? [] : [live];
      }),
    );
  }
  return { offers, setMenuOffers, liveFields: liveFieldsDigest(rows) };
}

function serveSetMenuOffer(
  offer: SetMenuFrozenOffer,
  rows: LiveRows,
  ordinary: readonly (readonly [string, ReadonlyMap<string, FrozenOffer>])[],
): ServedSetMenuOffer | undefined {
  const { countsAsCourseId, variants, ...frozen } = offer;
  const live = serveOffer(
    { ...frozen, variants: variants.map((variant) => without(variant, ["countsAsCourseId"])) },
    rows,
  );
  if (live === undefined) return;
  const variantCountsAs = Object.fromEntries(
    variants.map((variant) => [variant.id, variant.countsAsCourseId]),
  );
  const dishCents = rows.products.get(live.productId)!.unitPrice;
  const aLaCartePrices = Object.fromEntries(
    ordinary.map(([versionId, offers]) => {
      const offer = offers.get(live.productId);
      const price = (id: string | null) =>
        centsToDecimal(
          aLaCarteUnitCents(offer, id, {
            dishCents,
            variantCents: id === null ? null : rows.products.get(id)!.unitPrice,
          }),
        );
      return [
        versionId,
        Object.fromEntries([
          [live.productId, price(null)],
          ...live.variants.map(({ id }) => [id, price(id)]),
        ]),
      ];
    }),
  );
  return { ...live, countsAsCourseId, variantCountsAs, aLaCartePrices };
}

function serveOffer(offer: FrozenOffer, rows: LiveRows): LiveOffer | undefined {
  const dish = rows.products.get(offer.productId);
  if (dish === undefined) return;
  return {
    ...offer,
    available: sellable(dish),
    courseId: dish.courseId,
    category: dish.category,
    variants: offer.variants.flatMap((variant) => {
      const row = rows.products.get(variant.id);
      return row === undefined
        ? []
        : [
            {
              ...variant,
              available: sellable(row),
              courseId: row.courseId,
              category: row.category,
            },
          ];
    }),
    offeredModifiers: offer.offeredModifiers
      .filter((entry) => !rows.missingLists.has(`${entry.kind}:${entry.id}`))
      .map((entry): LiveOfferedModifier => {
        if (entry.kind === "options") {
          const withAvailability = entry.labels.map((label) => ({
            ...label,
            available: labelAvailable(rows, label.id),
          }));
          return {
            ...entry,
            labels: withAvailability,
            defaultLabelId: effectiveDefaultLabelId(withAvailability, entry.defaultLabelId),
            publishedDefaultLabelId: entry.defaultLabelId,
          };
        }
        return {
          ...entry,
          items: entry.items.flatMap((item) => {
            const row = rows.products.get(item.productId);
            return row === undefined
              ? []
              : [
                  {
                    ...item,
                    available: sellable(row),
                  },
                ];
          }),
        };
      }),
  };
}

export interface DiffEntry {
  change: MenuChangeBody;
  section?: string;
  // A price can come from a menu nested inside the include named in the change.
  priceSourceMenuId?: string;
}

type SectionNode = Extract<DocumentMember, { kind: "section" }>;
type SetMenuPlacement = {
  member: Extract<DocumentMember, { kind: "set_menu" }>;
  path: string[];
};

interface Shape {
  document: MenuDocument;
  /** Each section in menu order, with every path of section ids to a list holding it. */
  sections: Map<string, { node: SectionNode; parents: string[][] }>;
  /** Every copy of every section, by the path of section ids ending at it. */
  copies: Map<string, SectionNode>;
  setMenuPlacements: Map<string, SetMenuPlacement>;
  /** Each offer in menu order, by product id. */
  offers: Map<string, FrozenOffer>;
  /** Each extras item's product, at its first appearance. */
  extras: Map<string, FrozenExtraItemFacts>;
  extraItemsByList: Map<string, { listId: string; listName: string; item: FrozenExtraItemFacts }>;
}

type FrozenExtraItemFacts = Extract<FrozenOfferedModifier, { kind: "extras" }>["items"][number];

const portionFacts = ({ portion, unit }: FrozenExtraItemFacts) => ({
  portion,
  abbreviation: unit?.abbreviation ?? {},
  ...(unit?.hardwareUnit ? { hardwareUnit: unit.hardwareUnit } : {}),
});

function shapeOf(document: MenuDocument): Shape {
  const sections = new Map<string, { node: SectionNode; parents: string[][] }>();
  const copies = new Map<string, SectionNode>();
  const setMenuPlacements = new Map<string, SetMenuPlacement>();
  const walk = (members: readonly DocumentMember[], path: string[]): void => {
    for (const member of members) {
      if (member.kind === "set_menu")
        setMenuPlacements.set(pathKey([...path, member.menuId]), { member, path });
      if (member.kind !== "section" || path.includes(member.sectionId)) continue;
      const known = sections.get(member.sectionId);
      if (known !== undefined) known.parents.push(path);
      else sections.set(member.sectionId, { node: member, parents: [path] });
      copies.set(pathKey([...path, member.sectionId]), member);
      walk(member.members, [...path, member.sectionId]);
    }
  };
  walk(document.root.members, []);
  const offers = new Map(documentOffers(document).map((offer) => [offer.productId, offer]));
  const extras = new Map<string, FrozenExtraItemFacts>();
  const extraItemsByList = new Map<
    string,
    { listId: string; listName: string; item: FrozenExtraItemFacts }
  >();
  for (const offer of offers.values())
    for (const entry of offer.offeredModifiers)
      if (entry.kind === "extras")
        for (const item of entry.items) {
          if (!extras.has(item.productId)) extras.set(item.productId, item);
          extraItemsByList.set(`${entry.id}:${item.productId}`, {
            listId: entry.id,
            listName: entry.name,
            item,
          });
        }
  return { document, sections, copies, setMenuPlacements, offers, extras, extraItemsByList };
}

/** Products that disappeared from this menu's extras and were not dishes in its live version. */
export function removedExtraOnlyProducts(
  live: MenuDocument | null,
  proposed: MenuDocument,
): { productId: string; name: string }[] {
  if (live === null) return [];
  const prev = shapeOf(live);
  const next = shapeOf(proposed);
  return [...prev.extras]
    .filter(([productId]) => !prev.offers.has(productId) && !next.extras.has(productId))
    .map(([productId, item]) => ({ productId, name: item.name }));
}

const same = (a: unknown, b: unknown): boolean => canonicalJson(a) === canonicalJson(b);
const memberKeys = (members: readonly DocumentMember[]): string[] =>
  members.flatMap((member) => {
    if (member.kind === "product") return [`p:${member.productId}`];
    if (member.kind === "section") return [`s:${member.sectionId}`];
    return [];
  });

function namesOf(shape: Shape, path: readonly string[]): string[] {
  return path.map((sectionId) => shape.sections.get(sectionId)!.node.internalName);
}

function listSource(
  path: readonly string[],
  ...shapes: Shape[]
): { source: MenuChangeSource; section?: string; includedMenu?: { id: string; name: string } } {
  for (const section of path)
    for (const shape of shapes) {
      const includedMenu = shape.sections.get(section)?.node.includedMenu;
      if (includedMenu !== undefined) return { source: "included_menu", section, includedMenu };
    }
  return { source: "this_menu" };
}

const SECTION_FIELD_ORDER: readonly SectionChangeField[] = ["names", "image", "color", "direct"];

/**
 * The fields that differ between two copies of a section at one path, each with the path whose
 * source it takes. What an include fixes, and whether it is shown directly, is the change of the
 * list holding it; a name, photo or colour it follows is the included menu's.
 */
function changedSectionFields(
  was: SectionNode,
  node: SectionNode,
  parent: readonly string[],
): { field: SectionChangeField; path: readonly string[] }[] {
  const own = [...parent, node.sectionId];
  if (node.includedMenu === undefined)
    return [
      ...(was.internalName !== node.internalName || !same(was.names, node.names)
        ? [{ field: "names" as const, path: own }]
        : []),
      ...(was.image !== node.image ? [{ field: "image" as const, path: own }] : []),
      ...(was.color !== node.color ? [{ field: "color" as const, path: own }] : []),
    ];
  const before = was.fixed ?? {},
    after = node.fixed ?? {};
  const changes: { field: SectionChangeField; path: readonly string[] }[] = [];
  if (!same(before.names, after.names)) changes.push({ field: "names", path: parent });
  const fixedLanguages = fixedNameLanguages(before, after);
  const followed = (names: Record<string, string>) =>
    Object.fromEntries(Object.entries(names).filter(([language]) => !fixedLanguages.has(language)));
  if (was.internalName !== node.internalName || !same(followed(was.names), followed(node.names)))
    changes.push({ field: "names", path: own });
  for (const field of ["image", "color"] as const)
    if (!same(before[field], after[field])) changes.push({ field, path: parent });
    else if (after[field] === undefined && was[field] !== node[field])
      changes.push({ field, path: own });
  if (was.direct !== node.direct) changes.push({ field: "direct", path: parent });
  return changes;
}

const PRODUCT_FIELD_ORDER: readonly ProductChangeField[] = [
  "names",
  "description",
  "image",
  "color",
  "unit",
  "allergens",
  "diet",
  "ordering",
  "variants",
  "extras",
  "options",
];

/** The facts a dish and each of its variants carry, by the field a change to them is named as. */
const PRODUCT_FACTS: readonly [ProductChangeField, readonly string[]][] = [
  ["names", ["name", "customerName", "kitchenName"]],
  ["image", ["image"]],
  ["unit", ["unit", "pricingUnit"]],
  ["allergens", ["allergens"]],
  ["diet", ["diet", "dietOverride", "dietaryDeclarations"]],
];

const EXTRA_FACTS: readonly [ProductChangeField, readonly string[]][] = [
  ["names", ["name", "customerName", "kitchenName", "presentation"]],
  ["image", ["image"]],
  ["allergens", ["addAllergens"]],
  ["diet", ["suitableFor"]],
];

function changedFacts(
  facts: readonly [ProductChangeField, readonly string[]][],
  a: object,
  b: object,
  into: Set<ProductChangeField>,
): void {
  const read = (value: object, key: string) => (value as Record<string, unknown>)[key];
  for (const [field, keys] of facts)
    if (keys.some((key) => !same(read(a, key), read(b, key)))) into.add(field);
}

const DECLARATIONS: readonly ProductChangeField[] = ["allergens", "diet"];
const declarationsOf = (facts: readonly [ProductChangeField, readonly string[]][]) =>
  facts.filter(([field]) => DECLARATIONS.includes(field));
const PRODUCT_DECLARATIONS = declarationsOf(PRODUCT_FACTS);
const EXTRA_DECLARATIONS = declarationsOf(EXTRA_FACTS);

function extraItemsOf(offer: SetMenuFrozenOffer) {
  return new Map(
    offer.offeredModifiers.flatMap((list) =>
      list.kind === "extras"
        ? list.items.map((item) => [`${list.id}:${item.productId}`, item] as const)
        : [],
    ),
  );
}

/** The declarations that changed on a set menu's dishes, their variants and their extras. */
function setMenuDeclarations(
  was: Record<string, SetMenuFrozenOffer>,
  copy: Record<string, SetMenuFrozenOffer>,
): Set<ProductChangeField> {
  const changed = new Set<ProductChangeField>();
  for (const [id, offer] of Object.entries(copy)) {
    const before = was[id];
    if (before === undefined) continue;
    changedFacts(PRODUCT_DECLARATIONS, before, offer, changed);
    const variants = new Map(before.variants.map((variant) => [variant.id, variant]));
    for (const variant of offer.variants) {
      const previous = variants.get(variant.id);
      if (previous !== undefined) changedFacts(PRODUCT_DECLARATIONS, previous, variant, changed);
    }
    const items = extraItemsOf(before);
    for (const [key, item] of extraItemsOf(offer)) {
      const previous = items.get(key);
      if (previous !== undefined) changedFacts(EXTRA_DECLARATIONS, previous, item, changed);
    }
  }
  return changed;
}

/** A set menu's dishes with their declarations left out, so a declaration edit is not a dish edit. */
function withoutDeclarations(offers: Record<string, SetMenuFrozenOffer>) {
  const strip = (value: object, facts: readonly [ProductChangeField, readonly string[]][]) => {
    const kept: Record<string, unknown> = { ...value };
    for (const [, keys] of facts) for (const key of keys) delete kept[key];
    return kept;
  };
  return Object.fromEntries(
    Object.entries(offers).map(([id, offer]) => [
      id,
      {
        ...strip(offer, PRODUCT_DECLARATIONS),
        variants: offer.variants.map((variant) => strip(variant, PRODUCT_DECLARATIONS)),
        offeredModifiers: offer.offeredModifiers.map((list) =>
          list.kind === "extras"
            ? { ...list, items: list.items.map((item) => strip(item, EXTRA_DECLARATIONS)) }
            : list,
        ),
      },
    ]),
  );
}

/** What an extras list offers on its dish, without the facts its items borrow from products. */
function extrasTerms(offer: FrozenOffer) {
  return offer.offeredModifiers.map((entry) =>
    entry.kind === "extras"
      ? {
          ...entry,
          items: entry.items.map(({ productId, price, preselected }) => ({
            productId,
            price,
            preselected,
          })),
        }
      : null,
  );
}

function changedPriceOrigin(
  productId: string,
  placements: FrozenOffer["placements"],
  prev: Shape,
  next: Shape,
): Exclude<PriceOrigin, { kind: "this_menu" }> | undefined {
  const previous = prev.document.priceOrigins?.[productId];
  const proposed = next.document.priceOrigins?.[productId];
  if (previous === undefined || proposed === undefined) return undefined;
  if (proposed.kind === "included_menu") return proposed;
  if (previous.kind === "included_menu") {
    for (const path of placements) {
      const current = listSource(path, next).includedMenu;
      if (current?.id === previous.id) return { kind: "included_menu", ...current };
    }
  }
  return { kind: "product" };
}

function variantPriceAttribution(
  was: FrozenOffer,
  offer: FrozenOffer,
  variant: FrozenOfferVariant,
  previous: FrozenOfferVariant,
  decision: CombinedOffer | undefined,
  prev: Shape,
  next: Shape,
): Pick<MenuChangeBody, "source" | "includedMenu"> {
  const setting = decision?.variants.find((candidate) => candidate.variantId === variant.id)?.price;
  if (previous.menuPrice !== variant.menuPrice) return { source: "this_menu" };
  const source = setting?.state === "decided" ? setting.source : undefined;
  const ownProductPriceChanged = was.grossPrice !== offer.grossPrice;
  if ((source === undefined || source.kind === "parent") && ownProductPriceChanged)
    return { source: "this_menu" };
  const origin = changedPriceOrigin(variant.id, offer.placements, prev, next);
  if (origin?.kind === "included_menu")
    return { source: "included_menu", includedMenu: { id: origin.id, name: origin.name } };
  if (origin?.kind === "product") return { source: "shared_product" };
  const resolved =
    source?.kind === "parent" && decision?.price.state === "decided"
      ? decision.price.source
      : source;
  if (resolved?.kind === "menu")
    return {
      source: "included_menu",
      includedMenu: { id: resolved.menuId, name: resolved.menuName },
    };
  return { source: ownProductPriceChanged ? "this_menu" : "shared_product" };
}

function productFields(
  a: FrozenOffer,
  b: FrozenOffer,
  previousVariants: ReadonlyMap<string, FrozenOfferVariant>,
): ProductChangeField[] {
  const shared = new Set<ProductChangeField>();
  changedFacts(PRODUCT_FACTS, a, b, shared);
  if (!same(a.description, b.description)) shared.add("description");
  if (!same(a.color, b.color)) shared.add("color");
  if (a.ordering !== b.ordering) shared.add("ordering");
  if (
    !same(
      a.variants.map((variant) => variant.id),
      b.variants.map((variant) => variant.id),
    )
  )
    shared.add("variants");
  for (const variant of b.variants) {
    const was = previousVariants.get(variant.id);
    if (was === undefined) continue;
    // A variant whose value matched the dish's both before and after moved with the dish, and the
    // dish's own field names that change.
    const read = (value: object, key: string) => (value as Record<string, unknown>)[key];
    const inherited = (keys: readonly string[]) =>
      keys.every(
        (key) => same(read(variant, key), read(b, key)) && same(read(was, key), read(a, key)),
      );
    for (const [field, keys] of PRODUCT_FACTS)
      if (keys.some((key) => !same(read(was, key), read(variant, key))) && !inherited(keys)) {
        shared.add("variants");
        if (DECLARATIONS.includes(field)) shared.add(field);
      }
  }
  if (!same(extrasTerms(a), extrasTerms(b))) shared.add("extras");
  const options = (offer: FrozenOffer) =>
    offer.offeredModifiers.map((entry) => (entry.kind === "options" ? entry : null));
  if (!same(options(a), options(b))) shared.add("options");
  return PRODUCT_FIELD_ORDER.filter((field) => shared.has(field));
}

export function diffEntries(
  live: MenuDocument | null,
  proposed: MenuDocument,
  combined: ReadonlyMap<string, CombinedOffer> = new Map(),
): DiffEntry[] {
  const next = shapeOf(proposed);
  const prev = shapeOf(live ?? { ...proposed, root: { members: [] }, offers: {} });
  const entries: DiffEntry[] = [];
  const push = (change: MenuChangeBody, section?: string): void => {
    if (
      change.source === "included_menu" &&
      change.includedMenu === undefined &&
      section !== undefined
    )
      change.includedMenu = listSource(
        [
          ...(next.sections.get(section)?.parents[0] ??
            prev.sections.get(section)?.parents[0] ??
            []),
          section,
        ],
        next,
        prev,
      ).includedMenu;
    const publicChange = { ...change } as MenuChangeBody & { section?: string };
    delete publicChange.section;
    const entry: DiffEntry =
      section === undefined ? { change: publicChange } : { change: publicChange, section };
    if (change.kind === "price_changed" && change.source === "included_menu") {
      const setter = priceSetter(combined.get(change.productId), change.variant?.id);
      if (setter !== undefined) entry.priceSourceMenuId = setter;
    }
    entries.push(entry);
  };

  if (live !== null && live.menuName !== proposed.menuName)
    push({ kind: "menu_renamed", from: live.menuName, to: proposed.menuName, source: "this_menu" });

  if (live !== null && !same(live.menuNames, proposed.menuNames))
    push({ kind: "menu_customer_names_changed", source: "this_menu" });

  for (const [before, after, kind] of [
    [prev, next, "set_menu_removed"],
    [next, prev, "set_menu_added"],
  ] as const)
    for (const [key, { member, path }] of before.setMenuPlacements) {
      if (after.setMenuPlacements.has(key)) continue;
      const { section, ...source } = listSource(path, before, after);
      push(
        {
          kind,
          setMenu: { id: member.menuId, name: member.name },
          sectionIds: path,
          under: namesOf(before, path),
          ...source,
        },
        section,
      );
    }

  for (const [id, copy] of Object.entries(proposed.setMenus ?? {})) {
    const was = live?.setMenus?.[id];
    if (was === undefined) continue;
    const fields: SetMenuChangeField[] = [];
    if (was.terms.price !== copy.terms.price) fields.push("price");
    if (was.name !== copy.name || !same(was.terms.names, copy.terms.names)) fields.push("names");
    if (!same(was.terms.lines, copy.terms.lines)) fields.push("lines");
    if (
      Object.entries(copy.courses).some(
        ([id, course]) => Object.hasOwn(was.courses, id) && !same(was.courses[id], course),
      )
    )
      fields.push("course_names");
    const offersChanged = !same(was.offers, copy.offers);
    if (offersChanged) {
      const declarations = setMenuDeclarations(was.offers, copy.offers);
      for (const field of ["allergens", "diet"] as const)
        if (declarations.has(field)) fields.push(field);
    }
    if (
      (offersChanged && !same(withoutDeclarations(was.offers), withoutDeclarations(copy.offers))) ||
      !same(was.root, copy.root)
    )
      fields.push("dishes");
    if (fields.length > 0 || copy.changedAt !== was.changedAt)
      push({
        kind: "set_menu_changed",
        setMenu: { id, name: copy.name },
        fields,
        source: "set_menu",
      });
  }

  for (const [sectionId, { node, parents }] of prev.sections) {
    const held = new Set(next.sections.get(sectionId)?.parents.map(pathKey));
    for (const parent of parents)
      if (!held.has(pathKey(parent))) {
        const { source, section } = listSource(parent, next, prev);
        push(
          {
            kind: "section_removed",
            sectionId,
            parentSectionIds: [...parent],
            name: node.internalName,
            under: namesOf(prev, parent),
            source,
          },
          section,
        );
      }
  }
  for (const [sectionId, { node, parents }] of next.sections) {
    const held = new Set(prev.sections.get(sectionId)?.parents.map(pathKey));
    for (const parent of parents)
      if (!held.has(pathKey(parent))) {
        const { source, section } = listSource(parent, next, prev);
        push(
          {
            kind: "section_added",
            sectionId,
            parentSectionIds: [...parent],
            name: node.internalName,
            under: namesOf(next, parent),
            source,
          },
          section,
        );
      }
  }
  for (const [sectionId, { node, parents }] of next.sections) {
    const first = prev.sections.get(sectionId)?.node;
    if (first === undefined) continue;
    const pairs = parents.flatMap((parent) => {
      const key = pathKey([...parent, sectionId]);
      const was = prev.copies.get(key);
      return was === undefined ? [] : [{ was, now: next.copies.get(key)!, parent }];
    });
    // A section that moved holds no path it held before; comparing its first copies keeps a
    // change made with the move listed.
    if (pairs.length === 0) pairs.push({ was: first, now: node, parent: parents[0]! });
    const bySource = new Map<
      MenuChangeSource,
      { fields: Set<SectionChangeField>; includedMenu?: { id: string; name: string } }
    >();
    for (const { was, now, parent } of pairs)
      for (const { field, path } of changedSectionFields(was, now, parent)) {
        const { source, includedMenu } = listSource(path, next, prev);
        const found = bySource.get(source) ?? { fields: new Set(), includedMenu };
        bySource.set(source, found);
        found.fields.add(field);
      }
    for (const source of ["this_menu", "included_menu"] as const) {
      const found = bySource.get(source);
      if (found === undefined) continue;
      push(
        {
          kind: "section_changed",
          sectionId,
          name: node.internalName,
          fields: SECTION_FIELD_ORDER.filter((field) => found.fields.has(field)),
          source,
          ...(found.includedMenu === undefined ? {} : { includedMenu: found.includedMenu }),
        },
        sectionId,
      );
    }
  }

  for (const [productId, was] of prev.offers) {
    const offer = next.offers.get(productId);
    if (offer === undefined) {
      const { source, section } = listSource(was.placements[0]!, prev, next);
      push(
        {
          kind: "product_removed",
          productId,
          name: was.name,
          under: namesOf(prev, was.placements[0]!),
          source,
        },
        section,
      );
      continue;
    }
    const from = new Set(was.placements.map(pathKey));
    const to = new Set(offer.placements.map(pathKey));
    const moved = [
      ...was.placements.filter((path) => !to.has(pathKey(path))),
      ...offer.placements.filter((path) => !from.has(pathKey(path))),
    ];
    if (moved.length > 0) {
      const attribution = moved
        .map((path) => listSource(path, next, prev))
        .find((source) => source.source === "included_menu") ?? { source: "this_menu" as const };
      push(
        {
          kind: "product_moved",
          productId,
          name: offer.name,
          from: was.placements.map((path) => namesOf(prev, path)),
          to: offer.placements.map((path) => namesOf(next, path)),
          ...attribution,
        },
        "section" in attribution ? attribution.section : undefined,
      );
    }
    const decision = combined.get(productId);
    if (was.unitPrice !== offer.unitPrice || was.grossPrice !== offer.grossPrice) {
      const price = decision?.price;
      const origin = changedPriceOrigin(productId, offer.placements, prev, next);
      const includedMenu =
        origin?.kind === "included_menu"
          ? { id: origin.id, name: origin.name }
          : origin === undefined && price?.state === "decided" && price.source.kind === "menu"
            ? { id: price.source.menuId, name: price.source.menuName }
            : undefined;
      push({
        kind: "price_changed",
        productId,
        name: offer.name,
        from: was.unitPrice,
        to: offer.unitPrice,
        ...(was.grossPrice !== offer.grossPrice
          ? {
              source: "this_menu" as const,
              ...(was.unitPrice === offer.unitPrice
                ? { override: offer.grossPrice === null ? ("cleared" as const) : ("set" as const) }
                : {}),
            }
          : includedMenu === undefined
            ? { source: "shared_product" as const }
            : { source: "included_menu" as const, includedMenu }),
      });
    }
    const previousVariants = new Map(was.variants.map((variant) => [variant.id, variant]));
    for (const variant of offer.variants) {
      const previous = previousVariants.get(variant.id);
      if (previous === undefined) continue;
      if (previous.unitPrice === variant.unitPrice && previous.menuPrice === variant.menuPrice)
        continue;
      const attribution = variantPriceAttribution(
        was,
        offer,
        variant,
        previous,
        decision,
        prev,
        next,
      );
      push({
        kind: "price_changed",
        productId,
        name: offer.name,
        variant: { id: variant.id, name: variant.name },
        from: previous.unitPrice,
        to: variant.unitPrice,
        ...(previous.unitPrice === variant.unitPrice
          ? { override: variant.menuPrice === null ? ("cleared" as const) : ("set" as const) }
          : {}),
        ...attribution,
      });
    }
    const fields = productFields(was, offer, previousVariants);
    if (fields.length > 0)
      push({
        kind: "product_changed",
        productId,
        name: offer.name,
        fields,
        source: "shared_product",
      });
  }
  for (const [productId, offer] of next.offers) {
    if (prev.offers.has(productId)) continue;
    const { source, section } = listSource(offer.placements[0]!, next, prev);
    push(
      {
        kind: "product_added",
        productId,
        name: offer.name,
        under: namesOf(next, offer.placements[0]!),
        source,
      },
      section,
    );
  }

  for (const [productId, item] of next.extras) {
    const was = prev.extras.get(productId);
    if (was === undefined || (prev.offers.has(productId) && next.offers.has(productId))) continue;
    const fields = new Set<ProductChangeField>();
    changedFacts(EXTRA_FACTS, was, item, fields);
    if (fields.size > 0)
      push({
        kind: "product_changed",
        productId,
        name: item.name,
        fields: PRODUCT_FIELD_ORDER.filter((field) => fields.has(field)),
        source: "shared_product",
      });
  }
  for (const [key, { listId, listName, item }] of next.extraItemsByList) {
    const was = prev.extraItemsByList.get(key)?.item;
    if (was === undefined) continue;
    if (was.maxQuantity !== item.maxQuantity)
      push({
        kind: "extra_max_quantity_changed",
        productId: item.productId,
        name: item.name,
        listId,
        listName,
        from: was.maxQuantity,
        to: item.maxQuantity,
        source: "shared_product",
      });
    if (was.portion !== item.portion)
      push({
        kind: "extra_portion_changed",
        productId: item.productId,
        name: item.name,
        listId,
        listName,
        from: portionFacts(was),
        to: portionFacts(item),
        source: "shared_product",
      });
    if (same(was.unit, item.unit)) continue;
    const unitFacts = (unit: FrozenExtraItemFacts["unit"]) => ({
      name: unit?.name ?? {},
      staffName: unit?.staffName ?? "Each",
      abbreviation: unit?.abbreviation ?? {},
      staffAbbreviation: unit?.staffAbbreviation ?? "",
      precision: unit?.precision ?? 0,
    });
    push({
      kind: "extra_unit_changed",
      productId: item.productId,
      name: item.name,
      listId,
      listName,
      from: unitFacts(was.unit),
      to: unitFacts(item.unit),
      source: "shared_product",
    });
  }

  const listKeys = (shape: Shape, list: string | null) => {
    const members =
      list === null ? shape.document.root.members : shape.sections.get(list)?.node.members;
    return members === undefined ? undefined : memberKeys(members);
  };
  for (const list of [null, ...next.sections.keys()]) {
    const before = listKeys(prev, list);
    if (before === undefined) continue;
    const after = listKeys(next, list)!;
    const common = (keys: string[], other: string[]) => keys.filter((key) => other.includes(key));
    if (same(common(before, after), common(after, before))) continue;
    if (list === null)
      push({ kind: "order_changed", listSectionId: null, list: [], source: "this_menu" });
    else {
      const path = [...next.sections.get(list)!.parents[0]!, list];
      push(
        {
          kind: "order_changed",
          listSectionId: list,
          list: namesOf(next, path),
          ...listSource(path, next, prev),
        },
        list,
      );
    }
  }

  const shortcutsChanged =
    live === null
      ? proposed.home.shortcuts.length > 0
      : !same(live.home.shortcuts, proposed.home.shortcuts);
  if (shortcutsChanged) push({ kind: "home_shortcuts_changed", source: "this_menu" });
  if ((live?.home.order ?? DEFAULT_HOME_ORDER) !== proposed.home.order)
    push({ kind: "home_display_changed", source: "this_menu" });
  return entries;
}

/** What publishing `proposed` would change from `live`; null is a menu never published. */
export function diffMenuDocuments(live: MenuDocument | null, proposed: MenuDocument): MenuChange[] {
  return navigateMenuChanges(
    live,
    proposed,
    diffEntries(live, proposed).map((entry) => entry.change),
  );
}
