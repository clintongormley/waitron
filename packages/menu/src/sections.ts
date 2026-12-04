import { assertMenuWritable } from "./delete.js";
import { columnsFromOverrides } from "./include-folder.js";
import { and, eq, inArray, sql } from "drizzle-orm";
import { menus, sectionMembers, sections, type Transaction } from "@waitron/db";
import {
  AppError,
  contentLanguageCode,
  FALLBACK_LOCALE,
  isCalendarColour,
  type CalendarColour,
} from "@waitron/shared";
import { batches } from "./batches.js";
import { allTopLevelProducts } from "./categories.js";
import { readContentLanguages } from "./content-languages.js";
import {
  mergeOptionalTranslations,
  validateOptionalTranslations,
} from "./optional-translations.js";
import {
  loadSectionGraph,
  sectionPathName,
  menusContaining,
  wouldCreateCycle,
  type SectionGraph,
} from "./section-graph.js";
import {
  appendProductMembers,
  checkRef,
  deleteMember,
  heldMember,
  insertMember,
  membersOf,
  moveMemberTo,
  nameOf,
  productsAbsentFromList,
  refColumns,
  refKey,
  renumber,
  requirePosition,
} from "./section-members.js";
import { onStructureChanged } from "./section-structure.js";
import { refuseIneligibleSetMenuProducts } from "./set-menus.js";
import type {
  SectionDetails,
  MemberRef,
  SectionInput,
  SectionMember,
  SetMenuLine,
} from "@waitron/shared";
import "./errors.js";

/*
 * Each member write reads the whole graph once and checks it in JavaScript before writing. No other
 * writer can change the graph between a read and the write that depends on it: `withTransaction`
 * (`packages/db/src/tenancy.ts`) runs its body inside the venue file's write queue, which admits
 * one write transaction at a time. Receipt: the opposing-containment case in
 * `sections.db.test.ts`, run through `racePair`.
 */

export type SectionPatch = Partial<SectionInput>;

export const SECTION_NAME = sql<string>`coalesce(${sections.internalName}, ${menus.name})`;

const details = {
  id: sections.id,
  internalName: SECTION_NAME,
  names: sections.names,
  image: sections.image,
  color: sections.color,
};

const internalNameOf = (value: unknown): string => nameOf(value, "internalName");

function namesOf(value: unknown): Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new AppError("menu_section.invalid", { field: "names" });
  for (const language of Object.keys(value)) contentLanguageCode(language);
  return validateOptionalTranslations(value);
}

/** Does the media library hold this file? */
export async function mediaImageExists(tx: Transaction, filename: string): Promise<boolean> {
  // The media module owns the reference. The row cannot be deleted between this read and the
  // write that depends on it: one write transaction runs on the venue file at a time, so there is
  // no concurrent deleter to hold the reference against.
  const image = await tx.execute(sql`select 1 from media_images where filename = ${filename}`);
  return image.rows.length > 0;
}

export function sectionColorOf(value: unknown): CalendarColour | null {
  if (value === null || isCalendarColour(value)) return value;
  throw new AppError("menu_section.invalid", { field: "color" });
}

export async function sectionImageOf(tx: Transaction, value: unknown): Promise<string | null> {
  if (value === null) return null;
  if (typeof value !== "string" || !(await mediaImageExists(tx, value)))
    throw new AppError("menu_section.invalid", { field: "image" });
  return value;
}

/** Any list but a Device Home Page: that may only hold what its menu reaches, which no check here
 * establishes. */
function requireWritableList(graph: SectionGraph, sectionId: string): void {
  const role = graph.role(sectionId);
  if (role === undefined) throw new AppError("menu_section.not_found", { sectionId });
  if (role === "home_layout") throw new AppError("menu_section.wrong_role", { sectionId, role });
  const menuId = graph.ownerMenu(sectionId)!;
  if (graph.menu(menuId)?.active === false) throw new AppError("menu.deleted", { menuId });
}

export function writableMember(
  graph: SectionGraph,
  sectionId: string,
  memberId: string,
): SectionMember {
  requireWritableList(graph, sectionId);
  return heldMember(graph.children(sectionId), sectionId, memberId);
}

async function checkListRef(
  tx: Transaction,
  graph: SectionGraph,
  sectionId: string,
  ref: MemberRef,
  replacing?: SectionMember,
) {
  if (ref?.kind !== "product") requireListAcceptsSections(graph, sectionId);
  if (ref?.kind === "section") {
    const role = graph.role(ref.sectionId);
    if (role === undefined)
      throw new AppError("menu_section.not_found", { sectionId: ref.sectionId });
    if (role !== "menu_root")
      throw new AppError("menu_section.wrong_role", { sectionId: ref.sectionId, role });
  }
  // An Inactive product is on no menu, so no list may take one.
  const stored = await checkRef(tx, graph, sectionId, ref, replacing, { active: true });
  if (ref.kind === "section" && wouldCreateCycle(graph, sectionId, ref.sectionId))
    throw new AppError("menu_section.member_cycle", {
      sectionId,
      childSectionId: ref.sectionId,
    });
  const menuId = graph.ownerMenu(sectionId)!;
  if (
    ref.kind === "product" &&
    graph.menu(menuId)?.kind === "set_menu" &&
    !(replacing?.ref.kind === "product" && replacing.ref.productId === ref.productId)
  )
    await refuseIneligibleSetMenuProducts(tx, menuId, [ref.productId]);
  return stored;
}

function requireListAcceptsSections(graph: SectionGraph, sectionId: string): void {
  const menuId = graph.ownerMenu(sectionId)!;
  if (graph.menu(menuId)?.kind === "set_menu")
    throw new AppError("set_menu.dishes_only", { menuId });
}

/** Any list by id; Home omits missing members. Use readMenuHome for its complete shortcuts. */
export async function readSection(tx: Transaction, id: string): Promise<SectionDetails> {
  const [row] = await tx
    .select(details)
    .from(sections)
    .innerJoin(menus, eq(menus.id, sections.ownerMenuId))
    .where(eq(sections.id, id));
  if (!row) throw new AppError("menu_section.not_found", { sectionId: id });
  return { ...row, members: await membersOf(tx, id) };
}

/** A list's members; Home omits missing members. Use readMenuHome for its complete shortcuts. */
export async function listMembers(tx: Transaction, sectionId: string): Promise<SectionMember[]> {
  const [row] = await tx
    .select({ id: sections.id })
    .from(sections)
    .where(eq(sections.id, sectionId));
  if (!row) throw new AppError("menu_section.not_found", { sectionId });
  return membersOf(tx, sectionId);
}

export async function createSectionIn(
  tx: Transaction,
  listId: string,
  input: SectionInput,
  position?: number,
  fallbackLanguage: string = FALLBACK_LOCALE,
): Promise<SectionDetails> {
  void fallbackLanguage;
  const graph = await loadSectionGraph(tx);
  requireWritableList(graph, listId);
  requireListAcceptsSections(graph, listId);
  requirePosition(position);
  const internalName = internalNameOf(input.internalName);
  const names = input.names === undefined ? {} : namesOf(input.names);
  const color = input.color === undefined ? null : sectionColorOf(input.color);
  const image = input.image === undefined ? null : await sectionImageOf(tx, input.image);
  const [created] = await tx
    .insert(sections)
    .values({
      internalName,
      names,
      image,
      color,
      role: "section",
      ownerMenuId: graph.ownerMenu(listId)!,
    })
    .returning({ id: sections.id });
  const ref = { kind: "section", sectionId: created!.id } as const;
  await insertMember(tx, listId, graph.children(listId), ref, ref, position);
  await onStructureChanged(tx, menusContaining(graph, listId), graph);
  return readSection(tx, created!.id);
}

export async function updateSection(
  tx: Transaction,
  id: string,
  patch: SectionPatch,
  fallbackLanguage: string = FALLBACK_LOCALE,
): Promise<SectionDetails> {
  const [row] = await tx
    .select({ role: sections.role, names: sections.names, ownerMenuId: sections.ownerMenuId })
    .from(sections)
    .where(eq(sections.id, id));
  if (!row) throw new AppError("menu_section.not_found", { sectionId: id });
  if (row.role !== "section")
    throw new AppError("menu_section.wrong_role", { sectionId: id, role: row.role });
  await assertMenuWritable(tx, row.ownerMenuId);
  const values = await sectionPatchValues(tx, patch, fallbackLanguage, row.names);
  if (Object.keys(values).length > 0)
    await tx.update(sections).set(values).where(eq(sections.id, id));
  return readSection(tx, id);
}

export async function deleteSection(tx: Transaction, id: string): Promise<void> {
  await deleteSections(tx, [id]);
}

/** Deletes each named owned section and every owned section below it, refusing the whole call
 * before any write when one id is unknown or not an owned section. */
export async function deleteSections(tx: Transaction, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const graph = await loadSectionGraph(tx);
  const named = [...new Set(ids)];
  for (const id of named) {
    const role = graph.role(id);
    if (role === undefined) throw new AppError("menu_section.not_found", { sectionId: id });
    if (role !== "section") throw new AppError("menu_section.wrong_role", { sectionId: id, role });
    requireWritableList(graph, id);
  }
  const deleted = new Set<string>();
  const collect = (current: string): void => {
    if (deleted.has(current)) return;
    deleted.add(current);
    for (const { ref } of graph.children(current))
      if (ref.kind === "section" && graph.role(ref.sectionId) === "section") collect(ref.sectionId);
  };
  for (const id of named) collect(id);
  for (const target of deleted)
    for (const parent of graph.parents(target))
      if (graph.role(parent) === "home_layout") await keepMissingTile(tx, graph, parent, target);
  for (const batch of batches([...deleted]))
    await tx.delete(sections).where(inArray(sections.id, batch));
  const lists = new Set<string>();
  for (const id of named)
    for (const parent of graph.parents(id))
      if (graph.role(parent) !== "home_layout" && !deleted.has(parent)) lists.add(parent);
  for (const list of lists)
    await renumber(
      tx,
      graph
        .children(list)
        .filter((member) => !(member.ref.kind === "section" && deleted.has(member.ref.sectionId))),
    );
  await writeStructureChange(tx, graph, named);
}

export async function keepMissingTile(
  tx: Transaction,
  graph: SectionGraph,
  parent: string,
  target: string,
): Promise<void> {
  await tx
    .update(sectionMembers)
    .set({ childSectionId: null, missingName: sectionPathName(graph, target) })
    .where(and(eq(sectionMembers.sectionId, parent), eq(sectionMembers.childSectionId, target)));
}

export async function detachMenuSections(tx: Transaction, menuId: string): Promise<void> {
  const owned = await tx
    .select({ id: sections.id })
    .from(sections)
    .where(eq(sections.ownerMenuId, menuId));
  const graph = await loadSectionGraph(tx);
  const placements: MemberAt[] = [];
  for (const { id } of owned) {
    for (const parent of graph.parents(id)) {
      const owner = graph.ownerMenu(parent);
      if (owner === null || owner === menuId || !graph.menu(owner)?.active) continue;
      if (graph.role(parent) === "home_layout") {
        await keepMissingTile(tx, graph, parent, id);
      } else {
        const member = graph
          .children(parent)
          .find(({ ref }) =>
            ref.kind === "section"
              ? ref.sectionId === id
              : ref.kind === "set_menu" && graph.role(id) === "menu_root" && ref.menuId === menuId,
          );
        if (member !== undefined) placements.push({ listId: parent, memberId: member.id });
      }
    }
  }
  if (placements.length > 0) await removeMembers(tx, placements);
  await tx.update(sections).set({ image: null }).where(eq(sections.ownerMenuId, menuId));
  for (const ids of batches(owned.map(({ id }) => id)))
    await tx
      .update(sectionMembers)
      .set({ folderImage: null })
      .where(inArray(sectionMembers.sectionId, ids));
}

/** Appends the member, or puts it at `position` and renumbers the list. */
export async function addMember(
  tx: Transaction,
  sectionId: string,
  ref: MemberRef,
  position?: number,
): Promise<SectionMember> {
  const graph = await loadSectionGraph(tx);
  requireWritableList(graph, sectionId);
  requirePosition(position);
  const stored = await checkListRef(tx, graph, sectionId, ref);
  const added = await insertMember(tx, sectionId, graph.children(sectionId), ref, stored, position);
  await onStructureChanged(tx, menusContaining(graph, sectionId), graph);
  return added;
}

/** Appends each product the list does not already hold, in the order given. */
export async function addProducts(
  tx: Transaction,
  sectionId: string,
  productIds: string[],
): Promise<{ added: number; addedLines?: SetMenuLine[] }> {
  const graph = await loadSectionGraph(tx);
  requireWritableList(graph, sectionId);
  if (!Array.isArray(productIds) || !(await allTopLevelProducts(tx, productIds, { active: true })))
    throw new AppError("menu_section.membership_invalid", {});
  const owner = graph.ownerMenu(sectionId)!;
  const setMenu = graph.menu(owner)?.kind === "set_menu";
  const members = graph.children(sectionId);
  if (setMenu)
    await refuseIneligibleSetMenuProducts(tx, owner, productsAbsentFromList(members, productIds));
  const added = await appendProductMembers(tx, sectionId, members, productIds);
  const lines = await onStructureChanged(tx, menusContaining(graph, sectionId), graph);
  return setMenu
    ? { added: added.length, addedLines: lines.get(owner) ?? [] }
    : { added: added.length };
}

export async function removeMember(
  tx: Transaction,
  sectionId: string,
  memberId: string,
): Promise<void> {
  const graph = await loadSectionGraph(tx);
  requireWritableList(graph, sectionId);
  const member = heldMember(graph.children(sectionId), sectionId, memberId);
  refuseOwnedMember(graph, member);
  await deleteMember(tx, sectionId, graph.children(sectionId), memberId);
  await onStructureChanged(tx, menusContaining(graph, sectionId), graph);
}

/** Moves the member to index `to` (past the end means last) and renumbers the whole list. */
export async function moveMember(
  tx: Transaction,
  sectionId: string,
  memberId: string,
  to: number,
): Promise<SectionMember[]> {
  const graph = await loadSectionGraph(tx);
  requireWritableList(graph, sectionId);
  const moved = await moveMemberTo(tx, sectionId, graph.children(sectionId), memberId, to);
  await onStructureChanged(tx, menusContaining(graph, sectionId), graph);
  return moved;
}

/** A member named by the list holding it. */
export interface MemberAt {
  listId: string;
  memberId: string;
}

/** Each named member as its list holds it, refusing an empty or repeated naming. */
function heldMembers(
  graph: SectionGraph,
  members: readonly MemberAt[],
): { listId: string; member: SectionMember }[] {
  if (!Array.isArray(members) || members.length === 0)
    throw new AppError("menu_section.invalid", { field: "members" });
  const named = new Set<string>();
  return members.map(({ listId, memberId }) => {
    if (named.has(memberId)) throw new AppError("menu_section.invalid", { field: "members" });
    named.add(memberId);
    requireWritableList(graph, listId);
    return { listId, member: heldMember(graph.children(listId), listId, memberId) };
  });
}

async function writeStructureChange(
  tx: Transaction,
  graph: SectionGraph,
  lists: Iterable<string>,
): Promise<void> {
  const menus = new Set<string>();
  for (const list of lists) for (const menu of menusContaining(graph, list)) menus.add(menu);
  await onStructureChanged(tx, [...menus].sort(), graph);
}

/**
 * Moves members of this menu's lists into one of its lists, keeping each member row (and so an
 * include's folder setting), placed in the order given at `position` of the destination counted
 * without them (past the end means last). Every source list is renumbered without them.
 */
export async function moveMembersInto(
  tx: Transaction,
  toListId: string,
  members: readonly MemberAt[],
  position?: number,
): Promise<SectionMember[]> {
  const graph = await loadSectionGraph(tx);
  requireWritableList(graph, toListId);
  requirePosition(position);
  const moving = heldMembers(graph, members);
  const menu = graph.ownerMenu(toListId);
  if (moving.some(({ listId }) => graph.ownerMenu(listId) !== menu))
    throw new AppError("menu_section.invalid", { field: "listId" });
  const movedIds = new Set(moving.map(({ member }) => member.id));
  const staying = graph.children(toListId).filter((member) => !movedIds.has(member.id));
  // Checked against the final list, so no update below passes through a duplicate either.
  const held = new Set(staying.map((member) => refKey(member.ref)));
  for (const { member } of moving) {
    if (member.ref.kind === "section" && wouldCreateCycle(graph, toListId, member.ref.sectionId))
      throw new AppError("menu_section.member_cycle", {
        sectionId: toListId,
        childSectionId: member.ref.sectionId,
      });
    const key = refKey(member.ref);
    if (held.has(key)) throw new AppError("menu_section.member_duplicate", { sectionId: toListId });
    held.add(key);
  }
  const ordered = [...staying];
  ordered.splice(
    Math.min(position ?? staying.length, staying.length),
    0,
    ...moving.map(({ member }) => member),
  );
  const arriving = moving.filter(({ listId }) => listId !== toListId);
  for (const batch of batches(arriving.map(({ member }) => member.id)))
    await tx
      .update(sectionMembers)
      .set({ sectionId: toListId })
      .where(inArray(sectionMembers.id, batch));
  await renumber(tx, ordered);
  const sources = new Set(arriving.map(({ listId }) => listId));
  for (const listId of sources)
    await renumber(
      tx,
      graph.children(listId).filter((member) => !movedIds.has(member.id)),
    );
  await writeStructureChange(tx, graph, [toListId, ...sources]);
  return ordered.map((member, at) => ({ ...member, position: at }));
}

/** Removes members from their lists; naming an owned section refuses the whole request. */
export async function removeMembers(tx: Transaction, members: readonly MemberAt[]): Promise<void> {
  const graph = await loadSectionGraph(tx);
  const removing = heldMembers(graph, members);
  for (const { member } of removing) refuseOwnedMember(graph, member);
  const removedIds = new Set(removing.map(({ member }) => member.id));
  for (const batch of batches([...removedIds]))
    await tx.delete(sectionMembers).where(inArray(sectionMembers.id, batch));
  const lists = new Set(removing.map(({ listId }) => listId));
  for (const listId of lists)
    await renumber(
      tx,
      graph.children(listId).filter((member) => !removedIds.has(member.id)),
    );
  await writeStructureChange(tx, graph, lists);
}

/**
 * Swaps what a member holds, keeping its place, so a menu never passes through a state holding
 * neither the old ref nor the new one. The hook is told once, after the swap.
 */
export async function replaceMember(
  tx: Transaction,
  sectionId: string,
  memberId: string,
  ref: MemberRef,
): Promise<SectionMember> {
  const graph = await loadSectionGraph(tx);
  const current = writableMember(graph, sectionId, memberId);
  refuseOwnedMember(graph, current);
  const stored = await checkListRef(tx, graph, sectionId, ref, current);
  const sameInclude =
    ref.kind === "section" &&
    current.ref.kind === "section" &&
    ref.sectionId === current.ref.sectionId;
  await tx
    .update(sectionMembers)
    .set(
      sameInclude
        ? refColumns(stored)
        : { ...refColumns(stored), showAsFolder: true, ...columnsFromOverrides({}) },
    )
    .where(eq(sectionMembers.id, memberId));
  // A replace changes what the list holds, never which menus reach the list.
  await onStructureChanged(tx, menusContaining(graph, sectionId), graph);
  return { ...current, ref };
}

function refuseOwnedMember(graph: SectionGraph, member: SectionMember): void {
  if (member.ref.kind === "section" && graph.role(member.ref.sectionId) === "section")
    throw new AppError("menu_section.wrong_role", {
      sectionId: member.ref.sectionId,
      role: "section",
    });
}

export async function sectionPatchValues(
  tx: Transaction,
  patch: SectionPatch,
  fallbackLanguage: string = FALLBACK_LOCALE,
  storedNames?: Readonly<Record<string, string>>,
): Promise<SectionPatch> {
  const values: SectionPatch = {};
  if (patch.internalName !== undefined) values.internalName = internalNameOf(patch.internalName);
  if (patch.names !== undefined) {
    const names = namesOf(patch.names);
    values.names =
      storedNames === undefined
        ? names
        : (mergeOptionalTranslations(
            storedNames,
            patch.names,
            await readContentLanguages(tx, fallbackLanguage),
          ) ?? {});
  }
  if (patch.color !== undefined) values.color = sectionColorOf(patch.color);
  if (patch.image !== undefined) values.image = await sectionImageOf(tx, patch.image);
  return values;
}
