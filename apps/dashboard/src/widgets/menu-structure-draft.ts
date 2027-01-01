import { translationCellKey } from "@waitron/menu/src/content-translation-types.js";
import { FOLLOWING_FOLDER } from "@waitron/menu/src/include-folder-presentation.js";
import {
  addDecimal,
  percentOf,
  decimal,
  stringToCents,
  type CombinedOffer,
  type Decimal,
  type MenuPriceRow,
  type MenuStructureMemberInput,
  type MenuStructurePriceInput,
  type MenuStructureSaveInput,
  type IncludeFolderInput,
  type SectionInput,
} from "@waitron/shared";
import { combineOffer } from "@waitron/menu/src/menu-combine.js";
import { isProductPrice } from "@waitron/menu/src/price-limits.js";
import type { Product } from "../api/client.js";
import type { MenuStructure, MenuStructureNode } from "../api/menu-api.js";

export type Review = { reviewedNames?: import("@waitron/menu").TranslationBatch };
type Member = { listId: string; memberId: string };
export type IncludePlacement = { listId: string; path: string[]; node: MenuStructureNode };
type IncludedMenu = { structure: MenuStructure; offers: Map<string, CombinedOffer> };

export const structurePriceKey = (productId: string, variantId?: string): string =>
  variantId === undefined ? productId : `${productId}:${variantId}`;

function explicitPrices(rows: readonly MenuPriceRow[]): MenuStructurePriceInput[] {
  return rows.flatMap(({ productId, override, variants }) => [
    ...(override === null ? [] : [{ productId, price: override }]),
    ...variants.flatMap(({ variantId, price }) =>
      price === null ? [] : [{ productId, variantId, price }],
    ),
  ]);
}

function memberInput(node: MenuStructureNode): MenuStructureMemberInput {
  const { memberId: id, ref, includedMenuId } = node;
  if (ref.kind !== "section") return { id, ...ref };
  if (includedMenuId !== undefined)
    return { id, kind: "include", menuId: includedMenuId, folder: node.folder ?? FOLLOWING_FOLDER };
  return {
    id,
    ...ref,
    internalName: node.internalName ?? "",
    names: node.names ?? {},
    image: node.image ?? null,
    color: node.color ?? null,
    rows: (node.children ?? []).map(memberInput),
  };
}

function editList(
  structure: MenuStructure,
  listId: string,
  edit: (nodes: MenuStructureNode[]) => MenuStructureNode[],
): MenuStructure {
  function walk(nodes: MenuStructureNode[]): MenuStructureNode[] {
    return nodes.map((node) => {
      if (node.ref.kind !== "section" || node.includedMenuId !== undefined) return node;
      const children = node.children ?? [];
      return { ...node, children: node.ref.sectionId === listId ? edit(children) : walk(children) };
    });
  }
  const nodes = listId === structure.rootSectionId ? edit(structure.nodes) : walk(structure.nodes);
  return { ...structure, nodes };
}

function listAt(
  structure: MenuStructure,
  listId: string,
): readonly MenuStructureNode[] | undefined {
  function find(nodes: readonly MenuStructureNode[]): readonly MenuStructureNode[] | undefined {
    for (const node of nodes) {
      if (node.ref.kind !== "section" || node.includedMenuId !== undefined) continue;
      if (node.ref.sectionId === listId) return node.children ?? [];
      const found = find(node.children ?? []);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  return listId === structure.rootSectionId ? structure.nodes : find(structure.nodes);
}

function refKey({ ref }: MenuStructureNode): string {
  switch (ref.kind) {
    case "product":
      return `product:${ref.productId}`;
    case "section":
      return `section:${ref.sectionId}`;
    case "set_menu":
      return `set_menu:${ref.menuId}`;
  }
}

function placedProducts(nodes: readonly MenuStructureNode[], ownedOnly = false): Set<string> {
  const ids = new Set<string>();
  function walk(rows: readonly MenuStructureNode[]): void {
    for (const node of rows) {
      if (node.ref.kind === "product") ids.add(node.ref.productId);
      if (node.children && (!ownedOnly || !node.includedMenuId)) walk(node.children);
    }
  }
  walk(nodes);
  return ids;
}

function ownedNodes(nodes: readonly MenuStructureNode[]): MenuStructureNode[] {
  return nodes.flatMap((node) =>
    node.includedMenuId === undefined ? [node, ...ownedNodes(node.children ?? [])] : [node],
  );
}

function findIncludePlacement(
  structure: MenuStructure | null,
  id: string,
): IncludePlacement | undefined {
  function find(
    nodes: readonly MenuStructureNode[],
    listId: string,
    parent: string[],
  ): IncludePlacement | undefined {
    for (const node of nodes) {
      if (node.includedMenuId !== undefined) {
        if (node.memberId === id) return { listId, path: [...parent, id], node };
      } else if (node.ref.kind === "section") {
        const placement = find(node.children ?? [], node.ref.sectionId, [...parent, node.memberId]);
        if (placement) return placement;
      }
    }
  }
  if (structure) return find(structure.nodes, structure.rootSectionId, []);
}

const asPrice = (value: string): Decimal | null => (isProductPrice(value) ? decimal(value) : null);

export class MenuStructureDraft {
  #saved: MenuStructure | null = null;
  #savedPrices: MenuStructurePriceInput[] = [];
  #comparison = "";
  #prices: MenuStructurePriceInput[] = [];
  #removedPrices = new Set<string>();
  #increase?: { prices: MenuStructurePriceInput[]; count: number };
  #removal?: { structure: MenuStructure; removedPrices: Set<string> };
  #includes = new Map<string, IncludedMenu>();
  structure: MenuStructure | null = null;

  get dirty(): boolean {
    return this.structure !== null && JSON.stringify(this.input()) !== this.#comparison;
  }

  hasSavedSection(id: string): boolean {
    return this.#saved !== null && listAt(this.#saved, id) !== undefined;
  }

  hasSavedPlacement(id: string): boolean {
    return findIncludePlacement(this.#saved, id) !== undefined;
  }

  savedProductIds(ownedOnly = false): ReadonlySet<string> {
    return placedProducts(this.#saved?.nodes ?? [], ownedOnly);
  }

  includePlacement(id: string): IncludePlacement | undefined {
    return findIncludePlacement(this.structure, id);
  }

  accept(structure: MenuStructure, rows: readonly MenuPriceRow[]): void {
    const dirty = this.dirty;
    this.#saved = structure;
    this.#savedPrices = explicitPrices(rows);
    if (!dirty) this.restore();
  }

  restore(): void {
    this.structure = this.#saved;
    this.#prices = this.#savedPrices;
    this.#removedPrices.clear();
    this.#applyIncludes();
    this.commit();
  }

  commit(): void {
    this.clearRemoval();
    for (const node of ownedNodes(this.structure?.nodes ?? []))
      delete (node as Review).reviewedNames;
    const input = this.input();
    this.#comparison = JSON.stringify(input);
    this.#saved = this.structure;
    this.#savedPrices = input.prices;
    this.#prices = this.#savedPrices;
    this.#removedPrices.clear();
  }

  reset(): void {
    this.#saved = null;
    this.#savedPrices = [];
    this.#includes.clear();
    this.restore();
  }

  append(listId: string, rows: MenuStructureNode[]): void {
    if (this.structure === null) return;
    this.clearRemoval();
    this.structure = editList(this.structure, listId, (nodes) => {
      const held = new Set(nodes.map(refKey));
      return [...nodes, ...rows.filter((node) => !held.has(refKey(node)))];
    });
    this.#applyIncludes();
  }

  editSection(id: string, input: SectionInput & Review): void {
    if (!this.structure) return;
    this.clearRemoval();
    const visit = (nodes: MenuStructureNode[]): MenuStructureNode[] =>
      nodes.map((node) => {
        if (node.ref.kind !== "section" || node.includedMenuId !== undefined) return node;
        return node.ref.sectionId === id
          ? { ...node, reviewedNames: undefined, ...input }
          : { ...node, children: visit(node.children ?? []) };
      });
    this.structure = { ...this.structure, nodes: visit(this.structure.nodes) };
  }

  editFolder(listId: string, memberId: string, input: IncludeFolderInput & Review): void {
    if (!this.structure) return;
    this.clearRemoval();
    const folder = { showAsFolder: input.showAsFolder, overrides: input.overrides ?? {} };
    this.structure = editList(this.structure, listId, (nodes) =>
      nodes.map((node) =>
        node.memberId === memberId ? { ...node, folder, reviewedNames: input.reviewedNames } : node,
      ),
    );
  }

  get directIncludes(): string[] {
    return [
      ...new Set(
        ownedNodes(this.structure?.nodes ?? []).flatMap(
          ({ includedMenuId }) => includedMenuId ?? [],
        ),
      ),
    ];
  }

  include(menuId: string, structure: MenuStructure, prices: readonly MenuPriceRow[]): void {
    this.#includes.set(menuId, {
      structure,
      offers: new Map(prices.map(({ productId, combined }) => [productId, combined])),
    });
    this.#applyIncludes();
  }

  #applyIncludes(): void {
    if (this.structure === null || this.#includes.size === 0) return;
    const walk = (nodes: MenuStructureNode[]): MenuStructureNode[] =>
      nodes.map((node) => {
        if (node.includedMenuId !== undefined) {
          const source = this.#includes.get(node.includedMenuId)?.structure;
          if (!source) return node;
          const { internalName, names, color, image } = source.root;
          return { ...node, internalName, names, color, image, children: source.nodes };
        }
        return node.children ? { ...node, children: walk(node.children) } : node;
      });
    this.structure = { ...this.structure, nodes: walk(this.structure.nodes) };
  }

  price(productId: string, variantId?: string): string {
    return (
      this.#prices.find((entry) => entry.productId === productId && entry.variantId === variantId)
        ?.price ?? ""
    );
  }

  priceChanged(productId: string, variantId?: string): boolean {
    const saved = this.#savedPrices.find(
      (price) => price.productId === productId && price.variantId === variantId,
    );
    return (saved?.price ?? "") !== this.price(productId, variantId);
  }

  setPrice(productId: string, variantId: string | undefined, text: string): void {
    const value = text.trim();
    const previous = this.price(productId, variantId);
    const amount = asPrice(value);
    if (
      value === previous ||
      (amount !== null &&
        asPrice(previous) !== null &&
        stringToCents(value) === stringToCents(previous))
    )
      return;
    this.clearRemoval();
    const match = (entry: MenuStructurePriceInput) =>
      entry.productId === productId && entry.variantId === variantId;
    const changed = { productId, variantId, price: value };
    this.#prices =
      value === ""
        ? this.#prices.filter((entry) => !match(entry))
        : this.#prices.some(match)
          ? this.#prices.map((entry) => (match(entry) ? changed : entry))
          : [...this.#prices, changed];
  }

  raisePrices(
    products: readonly Product[],
    amount: string,
    percentage: boolean,
    typePrice: MenuStructureDraft["setPrice"],
    blocked?: (reason: "clash" | "invalid" | "overflow" | "unloaded", productId: string) => void,
  ): number {
    const delta = asPrice(amount);
    const includes = this.directIncludes;
    if (!delta || !stringToCents(delta) || !includes.length) return 0;
    const unloaded = includes.find((id) => !this.#includes.has(id));
    if (unloaded !== undefined) {
      blocked?.("unloaded", unloaded);
      return 0;
    }
    const invalid = this.input().prices.find(({ price }) => !isProductPrice(price));
    if (invalid) {
      blocked?.("invalid", invalid.productId);
      return 0;
    }
    const edits: MenuStructurePriceInput[] = [];
    for (const offer of this.offers(products, new Map()).values()) {
      const rows = offer.variants.length
        ? offer.variants
        : [{ variantId: undefined, price: offer.price }];
      for (const { variantId, price } of rows) {
        if (price.state === "clash") {
          blocked?.("clash", offer.productId);
          return 0;
        }
        const next = addDecimal(price.value, percentage ? percentOf(price.value, delta) : delta);
        if (!isProductPrice(next)) {
          blocked?.("overflow", offer.productId);
          return 0;
        }
        if (stringToCents(next) === stringToCents(price.value)) continue;
        edits.push({ productId: offer.productId, variantId, price: next });
      }
    }
    const prices = this.#prices;
    for (const { productId, variantId, price } of edits) typePrice(productId, variantId, price);
    if (this.#prices === prices) return 0;
    this.#increase = { prices, count: edits.length };
    return edits.length;
  }

  get raisedCount(): number {
    return this.#increase?.count ?? 0;
  }

  offers(
    products: readonly Product[],
    menus: ReadonlyMap<string, string>,
  ): Map<string, CombinedOffer> {
    const directlyPlaced = new Set(
      ownedNodes(this.structure?.nodes ?? []).flatMap(({ ref }) =>
        ref.kind === "product" ? ref.productId : [],
      ),
    );
    const includes = this.directIncludes;
    const offers = new Map<string, CombinedOffer>();
    for (const product of products) {
      const productId = product.id;
      const placedInOwnSections = directlyPlaced.has(productId);
      const included = includes.flatMap((menuId) => {
        const offer = this.#includes.get(menuId)?.offers.get(productId);
        return offer === undefined ? [] : [{ menuId, menuName: menus.get(menuId) ?? "", offer }];
      });
      if (product.unitPrice === undefined || (!placedInOwnSections && included.length === 0))
        continue;
      const variants = (product.variants ?? []).filter(({ active }) => active !== false);
      offers.set(
        productId,
        combineOffer({
          productId,
          product: {
            price: decimal(product.unitPrice),
            variants: variants.map(({ id, unitPrice }) => ({
              variantId: id,
              price: unitPrice ? decimal(unitPrice) : null,
            })),
          },
          own: {
            price: variants.length === 0 ? asPrice(this.price(productId)) : null,
            variants: variants.map(({ id }) => ({
              variantId: id,
              price: asPrice(this.price(productId, id)),
            })),
          },
          placedInOwnSections,
          included,
        }),
      );
    }
    return offers;
  }

  requiresDeleteConfirmation(members: readonly Member[]): boolean {
    const structure = this.structure;
    if (!structure) return false;
    const savedSections = new Set(
      ownedNodes(this.#saved?.nodes ?? []).flatMap((node) =>
        node.ref.kind === "section" && node.includedMenuId === undefined
          ? [node.ref.sectionId]
          : [],
      ),
    );
    return members.some(({ listId, memberId }) => {
      const node = listAt(structure, listId)?.find((row) => row.memberId === memberId);
      return (
        node &&
        ownedNodes([node]).some(
          (child) =>
            child.ref.kind === "section" &&
            child.includedMenuId === undefined &&
            savedSections.has(child.ref.sectionId),
        )
      );
    });
  }

  get canUndoRemoval(): boolean {
    return this.#removal !== undefined || this.#increase !== undefined;
  }

  clearRemoval(): void {
    this.#removal = undefined;
    this.#increase = undefined;
  }

  undoRemoval(): void {
    if (this.#increase) {
      this.#prices = this.#increase.prices;
      this.clearRemoval();
      return;
    }
    if (!this.#removal) return;
    this.structure = this.#removal.structure;
    this.#removedPrices = this.#removal.removedPrices;
    this.clearRemoval();
    this.#applyIncludes();
  }

  remove(members: readonly Member[], undoable = true): void {
    if (this.structure === null || members.length === 0) return;
    this.clearRemoval();
    this.#removal = undoable
      ? { structure: this.structure, removedPrices: new Set(this.#removedPrices) }
      : undefined;
    const before = placedProducts(this.structure.nodes);
    const sections = new Set<string>();
    const removals = new Map<string, Set<string>>();
    for (const { listId, memberId } of members) {
      const ids = removals.get(listId) ?? new Set<string>();
      ids.add(memberId);
      removals.set(listId, ids);
      const node = listAt(this.structure, listId)?.find((row) => row.memberId === memberId);
      if (node?.ref.kind !== "section" || node.includedMenuId !== undefined) continue;
      for (const child of ownedNodes([node]))
        if (child.ref.kind === "section" && child.includedMenuId === undefined)
          sections.add(child.ref.sectionId);
    }
    const keep = (list: string, nodes: MenuStructureNode[]): MenuStructureNode[] =>
      nodes.flatMap((node) => {
        if (removals.get(list)?.has(node.memberId)) return [];
        if (node.ref.kind !== "section" || node.includedMenuId !== undefined) return [node];
        if (sections.has(node.ref.sectionId)) return [];
        return [{ ...node, children: keep(node.ref.sectionId, node.children ?? []) }];
      });
    this.structure = {
      ...this.structure,
      nodes: keep(this.structure.rootSectionId, this.structure.nodes),
    };
    const after = placedProducts(this.structure.nodes);
    for (const productId of before) if (!after.has(productId)) this.#removedPrices.add(productId);
  }

  move(members: readonly Member[], destination: string, position?: number): boolean {
    let structure = this.structure;
    if (structure === null) return false;
    const moved: MenuStructureNode[] = [];
    const remove = new Map<string, Set<string>>();
    for (const { listId, memberId } of members) {
      const node = listAt(structure, listId)?.find((row) => row.memberId === memberId);
      if (node === undefined) return false;
      moved.push(node);
      const ids = remove.get(listId) ?? new Set<string>();
      ids.add(memberId);
      remove.set(listId, ids);
    }
    for (const [listId, ids] of remove)
      structure = editList(structure, listId, (nodes) =>
        nodes.filter((node) => !ids.has(node.memberId)),
      );
    const remaining = listAt(structure, destination);
    if (remaining === undefined) return false;
    const refs = [...remaining, ...moved].map(refKey);
    if (refs.length !== new Set(refs).size) return false;
    this.clearRemoval();
    this.structure = editList(structure, destination, (nodes) => {
      const to = position ?? nodes.length;
      return [...nodes.slice(0, to), ...moved, ...nodes.slice(to)];
    });
    return true;
  }

  input(): MenuStructureSaveInput & Review {
    const nodes = this.structure?.nodes ?? [];
    const reviews = ownedNodes(nodes).flatMap(
      (node: MenuStructureNode & Review) => node.reviewedNames?.edits ?? [],
    );
    const edits = [...new Map(reviews.map((edit) => [translationCellKey(edit), edit])).values()];
    const placed = this.#removedPrices.size ? placedProducts(nodes) : undefined;
    return {
      ...(edits.length ? { reviewedNames: { edits } } : {}),
      rows: nodes.map(memberInput),
      prices: this.#prices.filter(
        ({ productId }) => !this.#removedPrices.has(productId) || placed?.has(productId),
      ),
    };
  }
}
