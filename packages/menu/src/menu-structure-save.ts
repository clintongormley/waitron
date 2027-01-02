import { prepareNameReview } from "./content-translations.js";
import { readContentLanguages } from "./content-languages.js";
import { FALLBACK_LOCALE } from "@waitron/shared";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import {
  menuItems,
  menuItemVariantOverrides,
  products,
  sectionMembers,
  sections,
  type Transaction,
} from "@waitron/db";
import {
  AppError,
  decimalToCents,
  isAppError,
  stringToCents,
  type MemberRef,
  type ShortcutRef,
  type MenuStructureSaveInput,
  type MenuStructureSaveResult,
  type SectionMember,
} from "@waitron/shared";
import { menuItemIds } from "./menu-structure.js";
import { batches } from "./batches.js";
import { checkedOverrides, columnsFromOverrides } from "./include-folder.js";
import { isProductPrice } from "./price-limits.js";
import {
  loadSectionGraph,
  menusContaining,
  reachableProducts,
  wouldCreateCycle,
} from "./section-graph.js";
import { refColumns, refKey } from "./section-members.js";
import { onStructureChanged } from "./section-structure.js";
import { keepMissingTile, sectionPatchValues } from "./sections.js";
import { manageableProduct } from "./variant-fallback.js";
import { parentsWithActiveVariants, validatePrice } from "./variants.js";
import "./errors.js";

type Dropped = MenuStructureSaveResult["dropped"];
type CheckedSection = typeof sections.$inferInsert & { id: string };
type CheckedMember = typeof sectionMembers.$inferInsert;

async function atField<T>(prefix: string, fallback: string, check: () => Promise<T>): Promise<T> {
  try {
    return await check();
  } catch (cause) {
    if (
      !isAppError(cause) ||
      !["menu_section.invalid", "content.translation_invalid", "content.language_invalid"].includes(
        cause.code,
      )
    )
      throw cause;
    const field = "field" in cause.params ? cause.params.field : undefined;
    throw new AppError(
      cause.code,
      { field: prefix + "." + (field ?? fallback) },
      { reason: cause.reason },
    );
  }
}

async function heldProducts(tx: Transaction, input: MenuStructureSaveInput) {
  const ids = new Set<string>();
  function collect(rows: MenuStructureSaveInput["rows"]): void {
    for (const row of rows) {
      if (row.kind === "product") ids.add(row.productId);
      else if (row.kind === "section") collect(row.rows);
    }
  }
  collect(input.rows);
  for (const { productId, variantId } of input.prices) {
    ids.add(productId);
    if (variantId !== undefined) ids.add(variantId);
  }
  const held = new Map<string, { active: boolean; parentId: string | null }>();
  for (const batch of batches([...ids]))
    for (const row of await tx
      .select({ id: products.id, active: products.active, parentId: products.parentId })
      .from(products)
      .where(and(inArray(products.id, batch), manageableProduct)))
      held.set(row.id, row);
  return held;
}

async function writePrices(
  tx: Transaction,
  menuId: string,
  prices: MenuStructureSaveInput["prices"],
  catalogue: Awaited<ReturnType<typeof heldProducts>>,
  reachable: ReadonlySet<string>,
  dropped: Dropped,
): Promise<void> {
  const hasVariants = new Set<string>();
  for (const batch of batches(
    prices.filter(({ variantId }) => variantId === undefined).map(({ productId }) => productId),
  ))
    for (const productId of await parentsWithActiveVariants(tx, batch)) hasVariants.add(productId);
  const offers = await menuItemIds(tx, menuId);
  const parents = new Map<string, number>();
  const variants: (typeof menuItemVariantOverrides.$inferInsert)[] = [];
  const seen = new Set<string>();
  for (const [index, { productId, variantId, price }] of prices.entries()) {
    const path = "prices." + index;
    const key = productId + ":" + variantId;
    if (seen.has(key)) throw new AppError("product.invalid", { field: path + ".price" });
    seen.add(key);
    if (variantId === undefined && !isProductPrice(price))
      throw new AppError("product.invalid", { field: path + ".price" });
    const cents =
      variantId === undefined
        ? stringToCents(price)
        : decimalToCents(validatePrice(price, path + ".price")!);
    const variant = variantId === undefined ? undefined : catalogue.get(variantId);
    if (variantId !== undefined && variant?.active && variant.parentId !== productId)
      throw new AppError("product.variant_not_found", { variantId, field: path + ".variantId" });
    const reason =
      !catalogue.get(productId)?.active || (variantId !== undefined && !variant?.active)
        ? "deleted"
        : variantId === undefined && hasVariants.has(productId)
          ? "has_variants"
          : !reachable.has(productId)
            ? "unreachable"
            : undefined;
    if (reason !== undefined) {
      dropped.push({ productId, ...(variantId === undefined ? {} : { variantId }), reason });
      continue;
    }
    const menuItemId = offers.get(productId)!;
    if (variantId === undefined) parents.set(menuItemId, cents);
    else variants.push({ menuItemId, productId, variantId, price: cents });
  }

  await tx
    .delete(menuItemVariantOverrides)
    .where(
      inArray(
        menuItemVariantOverrides.menuItemId,
        tx.select({ id: menuItems.id }).from(menuItems).where(eq(menuItems.menuId, menuId)),
      ),
    );
  await tx
    .update(menuItems)
    .set({ grossPrice: null })
    .where(and(eq(menuItems.menuId, menuId), isNotNull(menuItems.grossPrice)));
  for (const [menuItemId, grossPrice] of parents)
    await tx.update(menuItems).set({ grossPrice }).where(eq(menuItems.id, menuItemId));
  for (const batch of batches(variants)) await tx.insert(menuItemVariantOverrides).values(batch);
}

export async function saveMenuStructure(
  tx: Transaction,
  menuId: string,
  input: MenuStructureSaveInput & { reviewedNames?: unknown },
): Promise<MenuStructureSaveResult> {
  const before = await loadSectionGraph(tx);
  const target = before.menu(menuId);
  const roots = before.rootByMenu;
  const root = roots.get(menuId);
  if (target === undefined || root === undefined) throw new AppError("menu.not_found", { menuId });
  if (!target.active) throw new AppError("menu.deleted", { menuId });
  if (target.kind === "set_menu") throw new AppError("set_menu.wrong_place", { menuId });
  const owned = await tx
    .select({ id: sections.id })
    .from(sections)
    .where(and(eq(sections.ownerMenuId, menuId), eq(sections.role, "section")));
  const oldLists = new Set([root, ...owned.map(({ id }) => id)]);
  const catalogue = await heldProducts(tx, input);
  const dropped: Dropped = [];
  const checkedSections = new Map<string, CheckedSection>();
  const checkedMembers: CheckedMember[] = [];
  const children = new Map<string, SectionMember[]>();
  const rowIds = new Set<string>();
  async function visit(
    sectionId: string,
    rows: MenuStructureSaveInput["rows"],
    listPath: string,
  ): Promise<void> {
    const seen = new Set<string>();
    const list: SectionMember[] = [];
    children.set(sectionId, list);
    for (const [index, row] of rows.entries()) {
      const path = listPath + "." + index;
      const { id } = row;
      let ref: MemberRef;
      let storedRef: ShortcutRef;
      if (row.kind === "section") {
        const childSectionId = row.sectionId;
        if (childSectionId === root || checkedSections.has(childSectionId))
          throw new AppError("menu_section.member_cycle", {
            sectionId,
            childSectionId,
            field: path,
          });
        const role = before.role(childSectionId);
        if (role !== undefined && !oldLists.has(childSectionId))
          throw new AppError("menu_section.wrong_role", {
            sectionId: childSectionId,
            role,
            field: path + ".sectionId",
          });
        const values = await atField(path, "names", () => sectionPatchValues(tx, row));
        checkedSections.set(childSectionId, { ...values, id: childSectionId, ownerMenuId: menuId });
        await visit(childSectionId, row.rows, path + ".rows");
        ref = storedRef = { kind: "section", sectionId: childSectionId };
      } else if (row.kind === "product") {
        const held = catalogue.get(row.productId);
        if (!held?.active) {
          dropped.push({ memberId: id, reason: "deleted" });
          continue;
        }
        if (held.parentId !== null)
          throw new AppError("menu_section.membership_invalid", { field: path + ".productId" });
        ref = storedRef = { kind: "product", productId: row.productId };
      } else {
        const childSectionId = roots.get(row.menuId);
        const menu = before.menu(row.menuId);
        if (!childSectionId || !menu?.active) {
          dropped.push({ memberId: id, reason: "deleted" });
          continue;
        }
        if (wouldCreateCycle(before, root!, childSectionId))
          throw new AppError("menu_section.member_cycle", {
            sectionId,
            childSectionId,
            field: path,
          });
        if ((row.kind === "set_menu") !== (menu.kind === "set_menu"))
          throw new AppError(
            row.kind === "set_menu" ? "set_menu.not_found" : "set_menu.wrong_place",
            { menuId: row.menuId, field: path + ".menuId" },
          );
        storedRef = { kind: "section", sectionId: childSectionId };
        ref = row.kind === "include" ? storedRef : { kind: "set_menu", menuId: row.menuId };
      }
      const heldIn = before.sectionOfRow(id);
      if (rowIds.has(id) || (heldIn !== undefined && !oldLists.has(heldIn)))
        throw new AppError("menu_section.membership_invalid", { field: path + ".id" });
      rowIds.add(id);
      const key = refKey(ref);
      if (seen.has(key))
        throw new AppError("menu_section.member_duplicate", { sectionId, field: path });
      seen.add(key);
      const position = list.length;
      list.push({ id, ref, position });
      const columns = { id, sectionId, position, ...refColumns(storedRef) };
      if (row.kind !== "include") checkedMembers.push(columns);
      else {
        const overrides = await atField(path + ".folder", "names", () =>
          checkedOverrides(tx, row.folder.overrides),
        );
        checkedMembers.push({
          ...columns,
          showAsFolder: row.folder.showAsFolder,
          ...columnsFromOverrides(overrides),
        });
      }
    }
  }
  await visit(root, input.rows, "rows");

  const settle =
    input.reviewedNames === undefined
      ? undefined
      : await prepareNameReview(
          tx,
          input.reviewedNames,
          await readContentLanguages(tx, FALLBACK_LOCALE),
          [
            ...Array.from(checkedSections.values(), ({ id, names }) => ({
              kind: "section" as const,
              id,
              customerName: names,
            })),
            ...checkedMembers
              .filter((row) => row.showAsFolder !== undefined)
              .map(({ id, folderNames }) => ({
                kind: "included_menu" as const,
                id,
                customerName: folderNames,
              })),
          ],
        );
  const removed = owned.filter(({ id }) => !checkedSections.has(id)).map(({ id }) => id);
  for (const id of removed)
    for (const parent of before.parents(id))
      if (before.role(parent) === "home_layout") await keepMissingTile(tx, before, parent, id);
  for (const batch of batches([...oldLists]))
    await tx.delete(sectionMembers).where(inArray(sectionMembers.sectionId, batch));
  for (const batch of batches(removed))
    await tx.delete(sections).where(inArray(sections.id, batch));
  for (const { id, ...values } of checkedSections.values()) {
    if (oldLists.has(id)) await tx.update(sections).set(values).where(eq(sections.id, id));
    else await tx.insert(sections).values({ id, ...values });
  }
  for (const batch of batches(checkedMembers)) await tx.insert(sectionMembers).values(batch);
  await onStructureChanged(tx, menusContaining(before, root), before);

  const draftGraph = {
    ...before,
    children: (id: string) => children.get(id) ?? before.children(id),
  };
  await writePrices(
    tx,
    menuId,
    input.prices,
    catalogue,
    new Set(reachableProducts(draftGraph, root)),
    dropped,
  );
  await settle?.();
  return { dropped };
}
