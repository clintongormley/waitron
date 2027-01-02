import { parentJoin, parentProducts } from "@waitron/menu";
import { productActive } from "./stored-order-lines.js";
import { eq, inArray } from "drizzle-orm";
import {
  menus,
  menuVersions,
  products,
  roles,
  parties,
  statementChunks,
  workingOrders,
  floorZones,
  kitchenStations,
  persons,
  type ActivityEntry,
  type Transaction,
} from "@waitron/db";
import { partyTablesName, staffPresentationName } from "@waitron/shared";
import { readPartyTables } from "./orders-list.js";

export async function activityNames(tx: Transaction, entries: readonly ActivityEntry[]) {
  const productIds = new Set<string>();
  const versions = new Set<string>();
  const orderIds = new Set<string>();
  const answers = new Set<string>();
  const stations = new Set<string>();
  const zones = new Set<string>();
  const approvers = new Set<string>();
  for (const entry of entries) {
    if (entry.subjectKind === "working_order") orderIds.add(entry.subjectId);
    if (
      entry.kind === "discount.given" ||
      entry.kind === "discount.removed" ||
      entry.kind === "discount.written_as_it_stood"
    ) {
      if (entry.data.approvedBy) approvers.add(entry.data.approvedBy);
    }
    if (entry.kind === "order.custom_item_added" && entry.data.authorizedBy)
      approvers.add(entry.data.authorizedBy);
    if (entry.kind === "product.takeaway_vat_corrected" || entry.kind === "product.price_changed")
      productIds.add(entry.subjectId);
    if (entry.kind === "menu_edition.rescheduled") versions.add(entry.subjectId);
    if (entry.kind === "party.allergy_answered") answers.add(entry.subjectId);
    if (entry.kind === "zone.closed_action_confirmed") zones.add(entry.subjectId);
    if (entry.kind === "station.closed_for_day" || entry.kind === "station.reopened") {
      stations.add(entry.subjectId);
      if (entry.data.sendsTo) stations.add(entry.data.sendsTo);
      if (entry.data.authorizedBy !== entry.personId) approvers.add(entry.data.authorizedBy);
    }
  }

  async function names(
    table: typeof floorZones | typeof kitchenStations | typeof persons,
    ids: Set<string>,
  ) {
    const result = new Map<string, string>();
    const name = "displayName" in table ? table.displayName : table.name;
    for (const batch of statementChunks(table, [...ids])) {
      const rows = await tx
        .select({ id: table.id, name })
        .from(table)
        .where(inArray(table.id, batch));
      for (const row of rows) result.set(row.id, row.name);
    }
    return result;
  }

  const productNames = new Map<string, { name: string; active: boolean }>();
  for (const ids of statementChunks(products, [...productIds])) {
    const rows = await tx
      .select({
        id: products.id,
        name: products.name,
        parent: parentProducts.name,
        active: productActive,
      })
      .from(products)
      .leftJoin(parentProducts, parentJoin)
      .where(inArray(products.id, ids));
    for (const row of rows) {
      productNames.set(row.id, {
        name: staffPresentationName({
          name: row.parent ?? row.name,
          variantName: row.parent === null ? null : row.name,
        }),
        active: Boolean(row.active),
      });
    }
  }
  const editions = new Map<string, string>();
  for (const ids of statementChunks(menuVersions, [...versions])) {
    const rows = await tx
      .select({ id: menuVersions.id, name: menus.name })
      .from(menuVersions)
      .innerJoin(menus, eq(menus.id, menuVersions.menuId))
      .where(inArray(menuVersions.id, ids));
    for (const row of rows) editions.set(row.id, row.name);
  }
  const tables = new Map<string, string>();
  const orders = new Map<string, number>();
  for (const ids of statementChunks(parties, [...answers])) {
    const seated = await tx
      .select({ id: parties.id, labels: parties.tableNames })
      .from(parties)
      .where(inArray(parties.id, ids));
    const live = await readPartyTables(
      tx,
      seated.filter((row) => !row.labels).map((row) => row.id),
    );
    for (const { id, labels } of seated) {
      tables.set(id, partyTablesName(labels ?? live.get(id) ?? []));
      answers.delete(id);
    }
  }
  for (const ids of statementChunks(workingOrders, [...orderIds, ...answers])) {
    const rows = await tx
      .select({ id: workingOrders.id, number: workingOrders.orderNumber })
      .from(workingOrders)
      .where(inArray(workingOrders.id, ids));
    for (const row of rows) orders.set(row.id, row.number);
  }
  const accessRoles = entries.some(
    (entry) =>
      entry.subjectKind === "access_role" ||
      entry.kind === "access_role.member_added" ||
      entry.kind === "access_role.member_removed",
  )
    ? await tx.select({ id: roles.id, name: roles.name, builtInKey: roles.builtInKey }).from(roles)
    : [];
  return {
    editions,
    products: productNames,
    accessRoles,
    tables,
    orders,
    stations: await names(kitchenStations, stations),
    zones: await names(floorZones, zones),
    approvers: await names(persons, approvers),
  };
}
