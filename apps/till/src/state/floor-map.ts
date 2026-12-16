import type { FloorMapCopy, FloorMapTable } from "@waitron/ui";
import type { TableParty, TableState } from "../api/floor-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { describeTable, mapLook } from "./floor-look.js";
import { canTakeOff, FLOOR_JOIN_SEPARATOR, onTodaysPlan } from "./floor-today.js";

let mapCopy: { locale: string; copy: FloorMapCopy } = {
  locale: "",
  copy: { label: "", allergy: "", pan: "" },
};

export function floorMapCopy(): FloorMapCopy {
  const locale = currentLocale();
  if (mapCopy.locale !== locale)
    mapCopy = {
      locale,
      copy: {
        label: t("floor.map_label"),
        allergy: t("floor.allergy"),
        unsent: (name) => t("shell.table_unsent").replace("{table}", () => name),
        pan: t("floor.map_pan"),
        joinSeparator: FLOOR_JOIN_SEPARATOR,
      },
    };
  return mapCopy.copy;
}

type Look = Pick<
  FloorMapTable,
  | "fill"
  | "outline"
  | "pulse"
  | "cue"
  | "job"
  | "description"
  | "allergy"
  | "unsent"
  | "canUseDragBin"
>;

function lookOf(members: readonly TableState[], now: number): Look {
  const { fill, outline, pulse, cue, job, description, kinds, top } = mapLook(members, now);
  const unsent = kinds.includes("not-sent");
  return {
    fill,
    outline,
    pulse,
    cue: top === "not-sent" ? null : cue,
    job: top === "not-sent" ? null : job,
    description: unsent
      ? describeTable(
          kinds.filter((kind) => kind !== "not-sent"),
          members,
          now,
        )
      : description,
    ...(unsent ? { unsent: true } : {}),
    ...(members.some((member) => member.hasAllergy) ? { allergy: true } : {}),
    ...(canTakeOff(members) ? { canUseDragBin: true } : {}),
  };
}

/** The group whose look a table is drawn with: its linked party's, else its merge's, else its own. */
export function drawnGroupKey(table: TableState, linkId: string | null): string {
  if (linkId !== null) return `link:${linkId}`;
  return table.today?.joinId == null ? `table:${table.id}` : `join:${table.today.joinId}`;
}

/**
 * Every member of a merge, and every table of a party drawn as two or more groups, carries the same
 * look, as `wt-floor-map` requires; the party's tables also carry its id as `linkId`.
 */
export function mapTables(zoneTables: readonly TableState[], now: number): FloorMapTable[] {
  const drawn = zoneTables.filter(onTodaysPlan);
  const groupsOfParty = new Map<string, Set<string>>();
  for (const table of drawn) {
    if (table.party === null) continue;
    const groups = groupsOfParty.get(table.party.id);
    const key = drawnGroupKey(table, null);
    if (groups) groups.add(key);
    else groupsOfParty.set(table.party.id, new Set([key]));
  }
  const linkOf = (table: TableState): string | null =>
    table.party !== null && groupsOfParty.get(table.party.id)!.size > 1 ? table.party.id : null;
  const lookKey = (table: TableState): string => drawnGroupKey(table, linkOf(table));
  const together = new Map<string, TableState[]>();
  for (const table of drawn) {
    const members = together.get(lookKey(table));
    if (members) members.push(table);
    else together.set(lookKey(table), [table]);
  }
  const looks = new Map<string, Look>();
  for (const [key, members] of together) looks.set(key, lookOf(members, now));
  return drawn.map((table) => {
    const today = table.today!;
    return {
      id: table.id,
      label: table.label,
      shortName: table.shortName,
      placement: today.placement!,
      ...looks.get(lookKey(table))!,
      joinId: today.joinId,
      fixed: today.fixed,
      linkId: linkOf(table),
      ...(today.name == null ? {} : { name: today.name }),
      ...(today.joinName == null ? {} : { groupName: today.joinName }),
    };
  });
}

const mustStayReachable = (table: TableState): boolean =>
  table.state !== "free" || table.condition !== "free";

/** The tables on today's plan, plus every table that must stay reachable, in the order given. */
export function listedTables(zoneTables: readonly TableState[]): TableState[] {
  return zoneTables.filter(
    (table) => table.today === null || onTodaysPlan(table) || mustStayReachable(table),
  );
}

/** Today's seats, or the merge's seats for one of its members. */
export function seatsFor(table: TableState): number | null {
  if (table.today === null) return null;
  return table.today.joinSeats ?? table.today.seats;
}

export function seatingCapacity(
  tables: readonly TableState[],
  tableId: string,
  withTableIds: readonly string[] = [],
): number | null {
  const groups = new Set<string>();
  let total = 0;
  for (const id of [tableId, ...withTableIds]) {
    const table = tables.find((row) => row.id === id);
    if (table === undefined) return null;
    const count = seatsFor(table);
    if (count === null) return null;
    const group = drawnGroupKey(table, null);
    if (groups.has(group)) continue;
    groups.add(group);
    total += count;
  }
  return total;
}

export function totalSeats(counts: readonly (number | null)[]): number | null {
  if (counts.length === 0 || counts.some((count) => count === null)) return null;
  return Math.max(
    1,
    Math.min(
      999,
      counts.reduce<number>((sum, count) => sum + count!, 0),
    ),
  );
}

export function floorPartySummary(party: TableParty | null): string {
  if (party === null) return "";
  return [
    ...(party.guestCount === null ? [] : [`${t("floor.guests")}: ${party.guestCount}`]),
    ...(party.billCount > 1 ? [`${t("floor.bills")}: ${party.billCount}`] : []),
  ].join(" · ");
}
