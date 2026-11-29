import { eq, inArray } from "drizzle-orm";
import { menus, menuItems, newId, sectionMembers, sections, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { batches } from "./batches.js";
import { dropMenuPricesOfProductsWithVariants } from "./menu-removal.js";
import { insertMenu, type Menu } from "./operations.js";
import { sectionPatchValues } from "./sections.js";
import { copyMenuItemChoices, copySetMenuLines } from "./set-menus.js";
import "./errors.js";

/**
 * A new menu holding the source's working copy as stored: its sections, their members, its details,
 * its menu items and their variant prices, less an ordinary menu's own price on a product with an
 * Active variant (`menu_item.has_variants`). Nothing published or scheduled is copied, and nothing
 * outside the menu is changed to point at the copy. A member naming a section another menu owns (an
 * include, or a shortcut reached through one) keeps naming it.
 */
export async function duplicateMenu(
  tx: Transaction,
  sourceMenuId: string,
  name: string,
): Promise<Menu> {
  const [details] = await tx.select().from(menus).where(eq(menus.id, sourceMenuId));
  if (details === undefined) throw new AppError("menu.not_found", { menuId: sourceMenuId });
  if (!details.active) throw new AppError("menu.deleted", { menuId: sourceMenuId });
  const { internalName } = await sectionPatchValues(tx, { internalName: name });
  const owned = await tx.select().from(sections).where(eq(sections.ownerMenuId, sourceMenuId));
  const members = [];
  for (const batch of batches(owned.map((section) => section.id)))
    members.push(
      ...(await tx.select().from(sectionMembers).where(inArray(sectionMembers.sectionId, batch))),
    );
  const items = await tx.select().from(menuItems).where(eq(menuItems.menuId, sourceMenuId));

  const copy = await insertMenu(tx, internalName!, {
    kind: details.kind,
    setPrice: details.setPrice,
  });
  const sectionIds = new Map(owned.map((section) => [section.id, newId()]));
  const itemIds = new Map(items.map((item) => [item.id, newId()]));
  // Readers break a position tie by member id, so the new ids keep the old ids' order.
  const byId = (a: string, b: string) => (a < b ? -1 : 1);
  const memberIds = members.map(() => newId()).sort(byId);
  const copiedMembers = members
    .sort((a, b) => byId(a.id, b.id))
    .map((member, index) => ({
      ...member,
      id: memberIds[index]!,
      sectionId: sectionIds.get(member.sectionId)!,
      childSectionId:
        member.childSectionId === null
          ? null
          : (sectionIds.get(member.childSectionId) ?? member.childSectionId),
    }));
  for (const batch of batches(owned))
    await tx.insert(sections).values(
      batch.map((section) => ({
        ...section,
        id: sectionIds.get(section.id)!,
        ownerMenuId: copy.id,
        internalName: section.role === "menu_root" ? null : section.internalName,
      })),
    );
  for (const batch of batches(copiedMembers)) await tx.insert(sectionMembers).values(batch);
  const rootId = owned.find((section) => section.role === "menu_root")?.id;
  const topLevel = new Set(
    members.filter((member) => member.sectionId === rootId).map((member) => member.childSectionId),
  );
  const remap = (ids: string[]) =>
    ids
      .filter((id) => id === sourceMenuId || topLevel.has(id))
      .map((id) => (id === sourceMenuId ? copy.id : (sectionIds.get(id) ?? id)));
  const {
    sections: printSections,
    excludedSections,
    pageBreakSections,
    sidePanelSections,
    ...print
  } = details.customerPrintPreferences;
  await tx
    .update(menus)
    .set({
      homeOrder: details.homeOrder,
      onlinePhotos: details.onlinePhotos,
      customerPrintPreferences: {
        ...print,
        sections: remap(printSections),
        ...(excludedSections && { excludedSections: remap(excludedSections) }),
        ...(pageBreakSections && { pageBreakSections: remap(pageBreakSections) }),
        ...(sidePanelSections && { sidePanelSections: remap(sidePanelSections) }),
      },
      customerMenuStyleId: details.customerMenuStyleId,
    })
    .where(eq(menus.id, copy.id));
  for (const batch of batches(items))
    await tx
      .insert(menuItems)
      .values(batch.map((item) => ({ ...item, id: itemIds.get(item.id)!, menuId: copy.id })));
  await dropMenuPricesOfProductsWithVariants(tx, copy.id);
  await copyMenuItemChoices(tx, itemIds, details.kind === "set_menu");
  if (details.kind === "set_menu") await copySetMenuLines(tx, sourceMenuId, copy.id);
  return copy;
}
