import { and, eq, gte, lt, desc, inArray, isNull } from "drizzle-orm";
import { holds, type PersonAuthority } from "@waitron/identity";
import { isEnabled } from "@waitron/module";
import { readModuleConfig } from "./module-config.js";
import { listOrders, orderScope } from "./orders-list.js";
import {
  drawerOpens,
  persons,
  staffRoles,
  readVenueClock,
  readActivityInRange,
  type Transaction,
} from "@waitron/db";
import {
  businessDayAt,
  businessDayBounds,
  foldForSearch,
  textSearch,
  type SupportedLocale,
} from "@waitron/shared";
import { activityNames } from "./activity-log-names.js";
import { activityText } from "./activity-log-text.js";
import { activityWords } from "./i18n/activity-log.js";

export async function listActivity(
  tx: Transaction,
  authority: PersonAuthority,
  query: {
    dates: "today" | { from: string; to: string } | null;
    locale: SupportedLocale;
    page: number;
    group: string | null;
    who: string | null;
    search: string;
  },
) {
  const now = Date.now();
  let start = now - 30 * 86400000;
  let end = now + 1;
  const logged = await readActivityInRange(tx, new Date(start), new Date(end));
  const openings = await tx
    .select({
      id: drawerOpens.id,
      at: drawerOpens.openedAt,
      personId: drawerOpens.personId,
      personName: persons.displayName,
      reason: drawerOpens.reason,
    })
    .from(drawerOpens)
    .innerJoin(persons, eq(persons.id, drawerOpens.personId))
    .where(
      and(
        gte(drawerOpens.openedAt, new Date(start)),
        lt(drawerOpens.openedAt, new Date(end)),
        inArray(drawerOpens.reason, ["manual", "calibration"]),
      ),
    )
    .orderBy(desc(drawerOpens.id));
  const entries = [
    ...logged,
    ...openings.map((row) => ({
      ...row,
      kind: "drawer" as const,
      subjectKind: "drawer" as const,
      subjectId: row.id,
    })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  const clock = await readVenueClock(tx);
  if (query.dates) {
    const today = businessDayAt(clock, new Date(now));
    const { from, to } = query.dates === "today" ? { from: today, to: today } : query.dates;
    start = Math.max(start, Date.parse(businessDayBounds(clock, from).startAt));
    end = Math.min(end, Date.parse(businessDayBounds(clock, to).endAt));
  }
  const names = await activityNames(tx, logged);
  const words = activityWords[query.locale];
  const search = textSearch(query.search);
  const people = new Map<string, string>();
  const rows = [];
  for (const entry of entries) {
    const text =
      entry.kind === "drawer"
        ? {
            group: "orders",
            sentence: words.drawer,
            detail: entry.reason === "manual" ? words.manual : words.printerTest,
          }
        : activityText(entry, query.locale, clock.timeZone, names);
    if (!text) continue;
    const guest = entry.kind === "party.allergy_answered" && entry.data.customer;
    const unknown = entry.kind === "discount.written_as_it_stood";
    const actor = unknown ? null : guest ? "guest" : (entry.personId ?? "box");
    const who = unknown ? "" : guest ? words.guest : (entry.personName ?? words.box);
    if (actor !== null) people.set(actor, who);
    if (entry.at.getTime() < start || entry.at.getTime() >= end) continue;
    if (query.who !== null && actor !== query.who) continue;
    if (query.group !== null && query.group !== text.group) continue;
    const { sentence, detail } = text;
    if (search && search.rank([who, sentence, detail ?? ""].map(foldForSearch)) === undefined)
      continue;
    rows.push({ entry, who, sentence, detail });
  }
  const pageNumber = Math.min(query.page, Math.max(0, Math.ceil(rows.length / 50) - 1));
  const offset = pageNumber * 50;
  const page = rows.slice(offset, offset + 50);
  const orderIds = new Set<string>();
  const roleIds = new Set<string>();
  for (const { entry } of page) {
    if (names.orders.has(entry.subjectId)) orderIds.add(entry.subjectId);
    if (entry.subjectKind === "job_role") roleIds.add(entry.subjectId);
  }
  const visibleOrders = new Set<string>();
  if (orderIds.size) {
    const orders = await listOrders(tx, {
      status: "all",
      dates: "any",
      credited: false,
      ids: [...orderIds],
      limit: orderIds.size,
      scope: orderScope(authority, clock),
      displayOrderTotal: true,
    });
    for (const order of orders.rows) visibleOrders.add(order.id);
  }
  const visibleRoles = new Set<string>();
  if (
    roleIds.size &&
    holds(authority, "schedule.manage") &&
    isEnabled(await readModuleConfig(tx), "staffing")
  ) {
    const roles = await tx
      .select({ id: staffRoles.id })
      .from(staffRoles)
      .where(and(inArray(staffRoles.id, [...roleIds]), isNull(staffRoles.hiddenAt)));
    for (const role of roles) visibleRoles.add(role.id);
  }

  function target(entry: (typeof entries)[number]) {
    if (entry.kind === "drawer") return undefined;
    const id = entry.subjectId;
    if (visibleOrders.has(id)) return { kind: "working_order", id };
    if (
      (entry.kind === "product.takeaway_vat_corrected" ||
        (entry.kind === "product.price_changed" &&
          entry.data.menuId === undefined &&
          entry.data.extraId === undefined)) &&
      holds(authority, "menu.manage") &&
      names.products.get(id)?.active
    )
      return { kind: "product", id };
    if (entry.subjectKind === "access_role" && names.accessRoles.some((role) => role.id === id))
      return { kind: "access_role", id };
    if (entry.subjectKind === "job_role" && visibleRoles.has(id)) return { kind: "job_role", id };
    if (
      entry.subjectPersonName !== null &&
      holds(authority, "person.manage") &&
      (entry.kind === "person.email_changed" ||
        entry.kind.endsWith(".member_added") ||
        entry.kind.endsWith(".member_removed"))
    )
      return { kind: "person", id };
    return undefined;
  }
  return {
    people: Array.from(people, ([id, name]) => ({ id, name })),
    total: rows.length,
    page: pageNumber,
    rows: page.map(({ entry, ...row }) => ({
      id: entry.id,
      at: entry.at,
      ...row,
      target: target(entry),
    })),
  };
}
